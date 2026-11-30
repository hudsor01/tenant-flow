"use client";

import { useMutation } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { type SubmitEvent, useId, useRef } from "react";
import { toast } from "sonner";
import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { track } from "#lib/analytics/track";
import { handleMutationError } from "#lib/mutation-error-handler";
import { cn } from "#lib/utils";

interface NewsletterSignupProps {
	className?: string;
	/** Where the form sits, for the funnel's `newsletter_subscribed` event. */
	location: string;
}

export function NewsletterSignup({
	className,
	location,
}: NewsletterSignupProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	const emailId = useId();

	const mutation = useMutation({
		mutationFn: async (email: string) => {
			// Loaded on submit, so the page ships no supabase-js (SEO audit S1).
			const { createClient } = await import("#lib/supabase/client");
			const supabase = createClient();
			const { error } = await supabase.functions.invoke(
				"newsletter-subscribe",
				{
					body: { email },
				},
			);
			if (error) throw error;
		},
		onSuccess: () => {
			track({ name: "newsletter_subscribed", props: { location } });
			toast.success("You're on the list.");
			if (inputRef.current) {
				inputRef.current.value = "";
			}
		},
		onError: (err) =>
			handleMutationError(
				err,
				"Newsletter subscribe",
				"Could not subscribe. Please try again.",
			),
	});

	function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
		e.preventDefault();
		const email = inputRef.current?.value?.trim();
		if (email) {
			mutation.mutate(email);
		}
	}

	return (
		<div
			className={cn(
				"flex flex-col gap-3 rounded-lg border border-border bg-muted/10 p-6",
				className,
			)}
		>
			<div className="flex items-center gap-2">
				<Mail className="h-5 w-5 shrink-0 text-primary" />
				<h3 className="text-sm font-semibold">Landlord tips in your inbox</h3>
			</div>
			<p className="mb-0 text-sm text-muted-foreground">
				Monthly tips on leases, maintenance, and tax season — written for
				independent landlords.
			</p>
			{/* The email field shrinks, the button never does: at 320-336 the
			    button shrank under its label and Subscribe ran 9.28px over the
			    field (66.2-39 fix round 4, Part 8e). */}
			<form onSubmit={handleSubmit} aria-label="Newsletter signup">
				<Field orientation="horizontal" className="gap-2">
					<FieldLabel htmlFor={emailId} className="sr-only">
						Email address
					</FieldLabel>
					<Input
						id={emailId}
						ref={inputRef}
						type="email"
						placeholder="your@email.com"
						required
						className="min-w-0 flex-1"
					/>
					<Button
						type="submit"
						disabled={mutation.isPending}
						className="shrink-0"
					>
						{mutation.isPending ? "Subscribing..." : "Subscribe"}
					</Button>
				</Field>
			</form>
		</div>
	);
}
