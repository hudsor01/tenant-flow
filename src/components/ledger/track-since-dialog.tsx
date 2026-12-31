"use client";

/**
 * Track-since onboarding dialog (LEDGER-04, D-04).
 *
 * The ledger starts where the owner says it starts. No history is rebuilt and
 * nothing is imported: `start_lease_ledger` writes `leases.ledger_start_date`
 * and one `type='opening'` line carrying the balance owed on that date, in a
 * single transaction.
 *
 * RENT FROM THE START DATE (QA 2026-11-29 F38; fix list P1-2): a month's rent
 * is due on its payment-day date, and `start_lease_ledger` charges every
 * month whose date is on or after both the start date and the lease start,
 * in the same transaction; the nightly run adds each month after that. Rent
 * due before the start date is never charged, so the opening balance is what
 * the tenant owes on that date, including rent already due and not yet
 * received.
 *
 * THE TWO QUESTIONS (`#lib/ledger/tracking-start`, which mirrors the SQL):
 * - P1-10: when the start month's rent fell due before the start date and
 *   the balance is above 0, the owner must say whether the balance includes
 *   that rent. Yes records it as that month's rent charge and the opening
 *   line carries the rest, so the Rent Roll shows the month charged. Yes is
 *   refused when the balance is below the rent.
 * - P1-2: when the lease starts after its start month's payment-day date,
 *   that month is never charged. If tracking starts in that month, a
 *   prorated amount (rent x days left / days in the month) is offered,
 *   editable, and can be switched off; otherwise the note says the month is
 *   not added.
 * An answer goes to the mutation only while its question is on screen.
 *
 * MONEY (D-00): dollars. The opening balance is a `numeric(10,2)` dollar figure
 * and 0 is a legitimate answer (the tenant is current).
 *
 * Toasts: `useStartTrackingMutation` fires the single "Rent tracking started"
 * toast; this form must not toast again.
 */

import { format } from "date-fns";
import { CalendarPlus, Info, Loader2 } from "lucide-react";
import { z } from "zod";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { useStartTrackingMutation } from "#hooks/api/use-rent-ledger";
import { formatCount } from "#lib/formatters/count";
import { formatDate, parseLocalYmd } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	balanceCoversRent,
	isAllowedFirstMonthRent,
	type LedgerLeaseTerms,
	proratedFirstMonth,
	trackingMonthRent,
	unchargedFirstMonthStart,
} from "#lib/ledger/tracking-start";
import { formatCurrency } from "#lib/utils/currency";
import {
	LedgerDateField,
	ledgerDateSchema,
	toLedgerDateString,
} from "./ledger-date-field";

const logger = createLogger({ component: "TrackSinceDialog" });

/** Widest value a `numeric(10,2)` column holds: 8 integer digits + 2 decimals. */
const MAX_LEDGER_AMOUNT = 99_999_999.99;

const MONTH_RENT_ANSWERS = ["", "yes", "no"] as const;
type MonthRentAnswer = (typeof MONTH_RENT_ANSWERS)[number];

/** "December" for a `YYYY-MM-DD` day. */
function monthName(ymd: string): string {
	const date = parseLocalYmd(ymd);
	return date ? format(date, "MMMM") : "this month";
}

/** "Dec 18" for a `YYYY-MM-DD` day. */
function shortDay(ymd: string): string {
	const date = parseLocalYmd(ymd);
	return date ? format(date, "MMM d") : ymd;
}

/**
 * The form's schema for one lease. The two questions are checked only while
 * they apply to the chosen start date and balance, by the same rules that
 * decide whether they are shown.
 */
function makeTrackSinceFormSchema(
	lease: LedgerLeaseTerms,
	startsLater: string | null,
) {
	return z
		.object({
			startDate: ledgerDateSchema("Choose a start date for the ledger."),
			openingBalance: z
				.number({ error: "Enter the balance owed on the start date." })
				.min(-MAX_LEDGER_AMOUNT, "That balance is too large to record.")
				.max(MAX_LEDGER_AMOUNT, "That balance is too large to record."),
			includesMonthRent: z.enum(MONTH_RENT_ANSWERS),
			addFirstMonthRent: z.boolean(),
			firstMonthRent: z.number().nullable(),
		})
		.superRefine((value, ctx) => {
			if (startsLater && value.startDate >= startsLater) {
				ctx.addIssue({
					code: "custom",
					path: ["startDate"],
					message: `Choose a day before ${formatDate(startsLater)}.`,
				});
			}
			const monthRent = trackingMonthRent(lease, value.startDate);
			if (monthRent && value.openingBalance > 0) {
				const month = monthName(monthRent.monthStart);
				if (value.includesMonthRent === "") {
					ctx.addIssue({
						code: "custom",
						path: ["includesMonthRent"],
						message: `Choose whether this balance includes ${month} rent.`,
					});
				} else if (
					value.includesMonthRent === "yes" &&
					!balanceCoversRent(value.openingBalance, monthRent.rentAmount)
				) {
					ctx.addIssue({
						code: "custom",
						path: ["includesMonthRent"],
						message: `This balance is less than ${month} rent (${formatCurrency(monthRent.rentAmount)}). Choose No, then add the unpaid part with Add line.`,
					});
				}
			}

			if (
				proratedFirstMonth(lease, value.startDate) &&
				value.addFirstMonthRent &&
				(value.firstMonthRent === null ||
					!isAllowedFirstMonthRent(value.firstMonthRent, lease.rent_amount))
			) {
				ctx.addIssue({
					code: "custom",
					path: ["firstMonthRent"],
					message: `Enter an amount above $0 and no more than the monthly rent (${formatCurrency(lease.rent_amount)}), or switch this off.`,
				});
			}
		});
}

function makeDefaultValues(lease: LedgerLeaseTerms) {
	return {
		startDate: toLedgerDateString(new Date()),
		openingBalance: null as number | null,
		includesMonthRent: "" as MonthRentAnswer,
		addFirstMonthRent: true,
		// The suggestion depends on the lease alone (its start day and rent), so
		// it is ready whichever start date makes the field appear.
		firstMonthRent:
			proratedFirstMonth(lease, lease.start_date)?.suggestedAmount ?? null,
	};
}

interface TrackSinceDialogProps {
	leaseId: string;
	/** The lease's terms: what decides the two questions. */
	lease: LedgerLeaseTerms;
	/** The start already chosen, still to come: this one must be earlier. */
	startsLater?: string | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function TrackSinceDialog({
	leaseId,
	lease,
	startsLater = null,
	open,
	onOpenChange,
}: TrackSinceDialogProps) {
	const startTracking = useStartTrackingMutation(leaseId);
	const trackSinceFormSchema = makeTrackSinceFormSchema(lease, startsLater);

	const form = useAppForm({
		defaultValues: makeDefaultValues(lease),
		// onChange only — see the note in record-receipt-dialog: a Select sets
		// its value without a blur, and registering the same schema twice renders
		// each message twice.
		validators: { onChange: trackSinceFormSchema },
		onSubmit: async ({ value, formApi }) => {
			const parsed = trackSinceFormSchema.safeParse(value);
			if (!parsed.success) return;
			const {
				startDate,
				openingBalance,
				includesMonthRent,
				addFirstMonthRent,
				firstMonthRent,
			} = parsed.data;
			// An answer counts only while its question applies to these values.
			const includesRent =
				trackingMonthRent(lease, startDate) !== null &&
				openingBalance > 0 &&
				includesMonthRent === "yes";
			const prorated =
				proratedFirstMonth(lease, startDate) !== null &&
				addFirstMonthRent &&
				firstMonthRent !== null;
			try {
				await startTracking.mutateAsync({
					leaseId,
					startDate,
					openingBalance,
					...(includesRent ? { balanceIncludesMonthRent: true } : {}),
					...(prorated ? { firstMonthRent } : {}),
				});
				formApi.reset(makeDefaultValues(lease));
				onOpenChange(false);
			} catch (error) {
				// The mutation's onError owns the single failure toast; only log here.
				logger.error("Start rent tracking failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) form.reset(makeDefaultValues(lease));
		onOpenChange(nextOpen);
	};

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent>
				<form
					onSubmit={(event) => {
						event.preventDefault();
						event.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<DialogHeader>
						<DialogTitle>
							{startsLater
								? "Start tracking earlier"
								: "Start tracking rent for this lease"}
						</DialogTitle>
						<DialogDescription className="mb-0">
							Pick the date to start the ledger from and what the tenant owes on
							that date. History before this date isn&apos;t rebuilt.
							{startsLater
								? ` This replaces the start on ${formatDate(startsLater)} and its opening balance.`
								: ""}
						</DialogDescription>
					</DialogHeader>
					<DialogBody>
						<div className="mt-4 space-y-4">
							<form.AppField name="startDate">
								{() => (
									<LedgerDateField label="Start tracking from" autoFocus />
								)}
							</form.AppField>
							<form.AppField name="openingBalance">
								{(field) => (
									<field.NumberField
										label="Balance owed as of this date"
										description="Include rent already due that hasn't been paid. Enter 0 if the tenant is current."
										step="0.01"
										inputMode="decimal"
									/>
								)}
							</form.AppField>
							<form.Subscribe
								selector={(state) => ({
									startDate: state.values.startDate,
									openingBalance: state.values.openingBalance,
									addFirstMonthRent: state.values.addFirstMonthRent,
								})}
							>
								{({ startDate, openingBalance, addFirstMonthRent }) => {
									const monthRent = trackingMonthRent(lease, startDate);
									const prorated = proratedFirstMonth(lease, startDate);
									const unchargedMonth = unchargedFirstMonthStart(
										lease,
										startDate,
									);
									const leaseStart = shortDay(lease.start_date);
									return (
										<>
											{monthRent &&
											openingBalance !== null &&
											openingBalance > 0 ? (
												<form.AppField name="includesMonthRent">
													{(field) => (
														<field.SelectField
															label={`Does this balance include ${monthName(monthRent.monthStart)} rent (${formatCurrency(monthRent.rentAmount)})?`}
															options={[
																{
																	value: "yes",
																	label: `Yes, it includes ${monthName(monthRent.monthStart)} rent`,
																},
																{ value: "no", label: "No" },
															]}
															placeholder="Choose Yes or No"
															description={`${monthName(monthRent.monthStart)} rent was due ${shortDay(monthRent.dueDate)}, before this date, so it isn't added automatically. Yes records it as ${monthName(monthRent.monthStart)}'s rent charge and keeps the rest as the opening balance.`}
														/>
													)}
												</form.AppField>
											) : null}
											{prorated ? (
												<div className="flex flex-col gap-4 rounded-md border p-3">
													<form.AppField name="addFirstMonthRent">
														{(field) => (
															<field.SwitchField
																label={`Add prorated rent for ${monthName(prorated.monthStart)}`}
															/>
														)}
													</form.AppField>
													{addFirstMonthRent ? (
														<form.AppField name="firstMonthRent">
															{(field) => (
																<field.NumberField
																	label={`Prorated ${monthName(prorated.monthStart)} rent`}
																	description={`${leaseStart} to ${shortDay(prorated.monthEnd)} is ${formatCount(prorated.daysCharged, "day")} of the month's ${prorated.daysInMonth}, at ${formatCurrency(lease.rent_amount)} a month. Change the amount if your lease sets a different one. It is due ${leaseStart}.`}
																	step="0.01"
																	min="0"
																	inputMode="decimal"
																/>
															)}
														</form.AppField>
													) : (
														<p className="mb-0 text-sm text-muted-foreground">
															{monthName(prorated.monthStart)} rent is left off
															the ledger. You can add it later with Add line.
														</p>
													)}
												</div>
											) : null}
											<div className="flex gap-2 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
												<Info
													aria-hidden="true"
													className="mt-0.5 size-4 shrink-0"
												/>
												<p className="mb-0">
													Rent due on or after this date is added to the ledger
													automatically.
													{unchargedMonth
														? ` This lease starts ${leaseStart}, after ${monthName(unchargedMonth)} rent is due, so a full month's rent isn't added for ${monthName(unchargedMonth)}.`
														: ""}
													{unchargedMonth && !prorated
														? " Add what the tenant owes for it with Add line."
														: ""}
												</p>
											</div>
										</>
									);
								}}
							</form.Subscribe>
						</div>
					</DialogBody>
					<DialogFooter className="mt-4">
						<form.Subscribe selector={(state) => state.isSubmitting}>
							{(isSubmitting) => (
								<>
									<Button
										type="button"
										variant="outline"
										onClick={() => handleOpenChange(false)}
										disabled={isSubmitting}
									>
										Cancel
									</Button>
									<Button type="submit" disabled={isSubmitting}>
										{isSubmitting ? (
											<Loader2
												aria-hidden="true"
												className="size-4 animate-spin"
											/>
										) : (
											<CalendarPlus aria-hidden="true" className="size-4" />
										)}
										{isSubmitting ? "Starting..." : "Start tracking rent"}
									</Button>
								</>
							)}
						</form.Subscribe>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
