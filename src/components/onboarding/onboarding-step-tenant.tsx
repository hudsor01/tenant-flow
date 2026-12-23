"use client";

import { UserPlus } from "lucide-react";
import { useRef } from "react";
import { z } from "zod";
import {
	LedgerDateField,
	receivedDateSchema,
} from "#components/ledger/ledger-date-field";
import { ReceiptMethodField } from "#components/ledger/receipt-method-field";
import {
	monthRentDueDate,
	type OnboardingTenancyInput,
	type OnboardingTenancyResult,
} from "#hooks/api/query-keys/onboarding-mutation-options";
import { useRecordTenancyMutation } from "#hooks/api/use-onboarding-mutations";
import { useLocalToday } from "#hooks/use-local-today";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { optionalEmailSchema } from "#lib/validation/tenants";
import { unitFormFieldSchemas } from "#lib/validation/units";
import type { OnboardingUnit } from "./onboarding-step-unit";
import { OnboardingStepActions, OnboardingStepHeader } from "./step-parts";

const logger = createLogger({ component: "OnboardingStepTenant" });

const PAYMENT_DAY_OPTIONS = Array.from({ length: 31 }, (_, index) => {
	const day = String(index + 1);
	return { value: day, label: `Day ${day}` };
});

const PAID_OPTIONS = [
	{ value: "no", label: "Not yet" },
	{ value: "yes", label: "Yes" },
];

const startDateSchema = receivedDateSchema("Choose the day the lease started.");
const receivedSchema = receivedDateSchema("Choose the day you received it.");
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** The step's schema: the payment's day and label count only when it is paid. */
function tenancySchema(today: string) {
	return z
		.object({
			firstName: z.string().trim().min(1, "First name is required").max(100),
			lastName: z.string().trim().min(1, "Last name is required").max(100),
			email: optionalEmailSchema,
			startDate: startDateSchema,
			rent: unitFormFieldSchemas.rent_amount,
			paymentDay: z.string(),
			paid: z.string(),
			receivedDate: z.string(),
			method: z.string().max(40),
		})
		.superRefine((value, ctx) => {
			if (!asksAboutPayment(value.startDate, value.paymentDay, today)) return;
			if (value.paid !== "yes") return;
			const received = receivedSchema.safeParse(value.receivedDate);
			if (!received.success) {
				ctx.addIssue({
					code: "custom",
					path: ["receivedDate"],
					message: received.error.issues[0]?.message ?? "Choose a date.",
				});
			}
			if (value.method.trim() === "") {
				ctx.addIssue({
					code: "custom",
					path: ["method"],
					message:
						"Add a label for how this was received (cash, check, Zelle).",
				});
			}
		});
}

/** Whether this month has a rent charge the owner may already have received. */
function asksAboutPayment(
	startDate: string,
	paymentDay: string,
	today: string,
): boolean {
	return (
		DATE_SHAPE.test(startDate) &&
		startDate <= today &&
		monthRentDueDate(startDate, Number(paymentDay), today) !== null
	);
}

interface OnboardingStepTenantProps {
	unit: OnboardingUnit;
	onNext: (result: OnboardingTenancyResult) => void;
	onSkip: () => void;
}

/**
 * Tenant step: who lives in the unit now, and since when. It saves the
 * tenant, an active month-to-month lease, and starts the rent ledger this
 * month, so the owner's rent roll has a real line on it when setup ends. A
 * tenant who has not moved in yet belongs in the lease form, which drafts the
 * lease and can send it for signature.
 */
export function OnboardingStepTenant({
	unit,
	onNext,
	onSkip,
}: OnboardingStepTenantProps) {
	const today = useLocalToday();
	const recordTenancy = useRecordTenancyMutation();
	const progress = useRef<OnboardingTenancyInput["progress"]>({});
	const month = new Date().toLocaleDateString("en-US", { month: "long" });
	const schema = tenancySchema(today);

	const form = useAppForm({
		defaultValues: {
			firstName: "",
			lastName: "",
			email: "",
			startDate: "",
			rent: String(unit.rentAmount),
			paymentDay: "1",
			paid: "no",
			receivedDate: today,
			method: "",
		},
		validators: { onChange: schema },
		onSubmit: async ({ value }) => {
			const paid =
				value.paid === "yes" &&
				asksAboutPayment(value.startDate, value.paymentDay, today);
			try {
				const result = await recordTenancy.mutateAsync({
					unitId: unit.id,
					tenant: {
						firstName: value.firstName.trim(),
						lastName: value.lastName.trim(),
						email: value.email.trim() || null,
					},
					startDate: value.startDate,
					rentAmount: Number(value.rent),
					paymentDay: Number(value.paymentDay),
					today,
					payment: paid
						? { receivedDate: value.receivedDate, method: value.method.trim() }
						: null,
					progress: progress.current,
				});
				onNext(result);
			} catch (error) {
				// The mutation's onError owns the toast.
				logger.error("Setup could not add the tenant and lease", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	return (
		<div className="flex flex-col gap-4">
			<OnboardingStepHeader
				icon={UserPlus}
				title="Who lives there now?"
				description="Vacant, or not moved in yet? Skip this step."
			/>
			<form
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
				className="flex flex-col gap-3"
			>
				<div className="grid grid-cols-2 gap-3">
					<form.AppField name="firstName">
						{(field) => <field.TextField label="First name" className="h-11" />}
					</form.AppField>
					<form.AppField name="lastName">
						{(field) => <field.TextField label="Last name" className="h-11" />}
					</form.AppField>
				</div>
				<form.AppField name="email">
					{(field) => (
						<field.TextField
							label="Email (optional)"
							type="email"
							className="h-11"
						/>
					)}
				</form.AppField>
				<form.AppField name="startDate">
					{() => <LedgerDateField label="Lease start date" className="h-11" />}
				</form.AppField>
				<div className="grid grid-cols-2 gap-3">
					<form.AppField name="rent">
						{(field) => (
							<field.TextField
								label="Monthly rent ($)"
								inputMode="numeric"
								className="h-11"
							/>
						)}
					</form.AppField>
					<form.AppField name="paymentDay">
						{(field) => (
							<field.SelectField
								label="Rent due on"
								options={PAYMENT_DAY_OPTIONS}
							/>
						)}
					</form.AppField>
				</div>
				<form.Subscribe
					selector={({ values }) =>
						asksAboutPayment(values.startDate, values.paymentDay, today)
							? values.paid
							: null
					}
				>
					{(paid) =>
						paid === null ? null : (
							<>
								<form.AppField name="paid">
									{(field) => (
										<field.SelectField
											label={`Have you received ${month}'s rent?`}
											options={PAID_OPTIONS}
										/>
									)}
								</form.AppField>
								{paid === "yes" ? (
									<>
										<form.AppField name="receivedDate">
											{() => (
												<LedgerDateField
													label="Date received"
													className="h-11"
												/>
											)}
										</form.AppField>
										<form.AppField name="method">
											{() => <ReceiptMethodField />}
										</form.AppField>
									</>
								) : null}
							</>
						)
					}
				</form.Subscribe>
				<p className="mb-0 text-sm text-muted-foreground">
					Saved as a month-to-month lease. Add an end date, deposit or late fee
					on the lease page.
				</p>
				<OnboardingStepActions
					label="Save tenant and lease"
					isPending={recordTenancy.isPending}
					onSkip={onSkip}
				/>
			</form>
		</div>
	);
}
