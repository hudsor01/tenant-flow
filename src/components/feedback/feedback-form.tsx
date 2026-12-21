"use client";

/**
 * The owner feedback form (pre-campaign fix list P0-5): three optional
 * answers and an optional 1-5 rating, sent through the send-feedback Edge
 * Function, which saves them and emails the support inbox.
 *
 * - Nothing is required on its own, but an empty form is not sent: the send
 *   is blocked with one inline message until an answer or a rating is there.
 * - The rating is a single-choice group (the ToggleGroup primitive: radios by
 *   role, arrow keys move between them). Pressing the chosen number again
 *   clears it, so the rating stays optional after a slip.
 * - A sent form is replaced by a thank-you. A failed send keeps every answer
 *   and shows the one sanitized toast (`useSendFeedbackMutation`); this form
 *   toasts nothing itself.
 */

import { useSelector } from "@tanstack/react-form";
import { CircleCheck, Loader2, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "#components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group";
import { useSendFeedbackMutation } from "#hooks/api/use-feedback";
import { useUnsavedChangesWarning } from "#hooks/use-unsaved-changes";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	FEEDBACK_ANSWER_MAX,
	FEEDBACK_EMPTY_MESSAGE,
	FEEDBACK_RATINGS,
	feedbackFormSchema,
	feedbackSubmissionSchema,
} from "#lib/validation/feedback";

const logger = createLogger({ component: "FeedbackForm" });

const RATING_LABEL_ID = "feedback-rating-label";

function makeDefaultValues() {
	return {
		liked: "",
		disliked: "",
		wanted: "",
		rating: null as number | null,
	};
}

/** The accessible name of a rating: its number, and what the two ends mean. */
function ratingName(value: number): string {
	if (value === 1) return "1, Not likely";
	if (value === 5) return "5, Very likely";
	return String(value);
}

function FeedbackSent() {
	const headingRef = useRef<HTMLHeadingElement>(null);
	// The form, and the button that held focus, are gone: focus moves to the
	// thank-you so a keyboard or screen reader user lands on the outcome.
	useEffect(() => {
		headingRef.current?.focus();
	}, []);
	return (
		<div className="flex flex-col items-start gap-4">
			<CircleCheck aria-hidden="true" className="size-8 text-success" />
			<div>
				<h2
					ref={headingRef}
					tabIndex={-1}
					className="typography-h3 outline-none"
				>
					Thanks for your feedback
				</h2>
				<p className="mb-0 mt-1 text-sm text-muted-foreground">
					Your answers were sent to the TenantFlow team.
				</p>
			</div>
			<Button asChild variant="outline">
				<Link href="/dashboard">Back to dashboard</Link>
			</Button>
		</div>
	);
}

export function FeedbackForm() {
	const sendFeedback = useSendFeedbackMutation();
	const [sent, setSent] = useState(false);
	const [triedEmpty, setTriedEmpty] = useState(false);

	const form = useAppForm({
		defaultValues: makeDefaultValues(),
		// onChange only: a form-level onBlur validator leaves a stale canSubmit
		// that swallows the click.
		validators: { onChange: feedbackFormSchema },
		onSubmit: async ({ value }) => {
			const parsed = feedbackSubmissionSchema.safeParse(value);
			if (!parsed.success) {
				// The caps are the form validator's; what is left is an empty form.
				setTriedEmpty(true);
				return;
			}
			try {
				await sendFeedback.mutateAsync(parsed.data);
				setSent(true);
			} catch (error) {
				// The mutation's onError owns the single failure toast; only log.
				logger.error("Send feedback failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const isDirty = useSelector(form.store, (state) => state.isDirty);
	const isEmpty = useSelector(
		form.store,
		(state) => !feedbackSubmissionSchema.safeParse(state.values).success,
	);
	useUnsavedChangesWarning(isDirty && !sent);

	if (sent) return <FeedbackSent />;

	// Shown from the first blocked send until something is answered.
	const showEmptyError = triedEmpty && isEmpty;

	return (
		<form
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
			className="space-y-6"
		>
			<form.AppField name="liked">
				{(field) => (
					<field.TextareaField
						label="What do you like?"
						maxLength={FEEDBACK_ANSWER_MAX}
						rows={3}
						autoFocus
					/>
				)}
			</form.AppField>
			<form.AppField name="disliked">
				{(field) => (
					<field.TextareaField
						label="What don't you like?"
						maxLength={FEEDBACK_ANSWER_MAX}
						rows={3}
					/>
				)}
			</form.AppField>
			<form.AppField name="wanted">
				{(field) => (
					<field.TextareaField
						label="What would you change or add?"
						maxLength={FEEDBACK_ANSWER_MAX}
						rows={3}
					/>
				)}
			</form.AppField>

			<form.AppField name="rating">
				{(field) => (
					<div className="space-y-3">
						<p
							id={RATING_LABEL_ID}
							className="text-sm font-medium text-foreground"
						>
							How likely are you to keep using TenantFlow?{" "}
							<span className="font-normal text-muted-foreground">
								(optional)
							</span>
						</p>
						<div className="w-full max-w-72 space-y-1.5">
							<ToggleGroup
								type="single"
								variant="outline"
								className="w-full"
								aria-labelledby={RATING_LABEL_ID}
								value={
									field.state.value === null ? "" : String(field.state.value)
								}
								onValueChange={(next) => {
									const picked = FEEDBACK_RATINGS.find(
										(rating) => String(rating) === next,
									);
									field.handleChange(picked ?? null);
								}}
							>
								{FEEDBACK_RATINGS.map((rating) => (
									<ToggleGroupItem
										key={rating}
										value={String(rating)}
										aria-label={ratingName(rating)}
										className="px-0 text-sm"
									>
										{rating}
									</ToggleGroupItem>
								))}
							</ToggleGroup>
							<div
								aria-hidden="true"
								className="flex justify-between text-xs text-muted-foreground"
							>
								<span>Not likely</span>
								<span>Very likely</span>
							</div>
						</div>
					</div>
				)}
			</form.AppField>

			{showEmptyError ? (
				<p role="alert" className="text-sm text-destructive-text">
					{FEEDBACK_EMPTY_MESSAGE}
				</p>
			) : null}

			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<Button type="submit" disabled={isSubmitting}>
						{isSubmitting ? (
							<Loader2 aria-hidden="true" className="size-4 animate-spin" />
						) : (
							<Send aria-hidden="true" className="size-4" />
						)}
						{isSubmitting ? "Sending..." : "Send feedback"}
					</Button>
				)}
			</form.Subscribe>
		</form>
	);
}
