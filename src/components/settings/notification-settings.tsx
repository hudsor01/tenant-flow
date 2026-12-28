"use client";

import { Mail } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#components/ui/field";
import { Skeleton } from "#components/ui/skeleton";
import { Switch } from "#components/ui/switch";
import {
	useOwnerNotificationSettings,
	useUpdateOwnerNotificationSettingsMutation,
} from "#hooks/api/use-owner-notification-settings";

// D-14 / UI-24: late-rent EMAIL is the only thing this switch mutes; the
// in-app alert is always created, and the email is a paid-plan feature.
const LATE_RENT_DESCRIPTION =
	"Email when rent passes its grace period unpaid (Growth and Max plans). The in-app alert always appears.";

const KEY_DATES_DESCRIPTION =
	"Email before a property's key date is due (Growth and Max plans). The in-app reminder always appears.";

const MONTHLY_SUMMARY_DESCRIPTION =
	"An email at the start of each month with last month's rent, occupancy, leases ending soon and open maintenance.";

export function NotificationSettings() {
	const { data: settings, isLoading } = useOwnerNotificationSettings();
	const updateSettings = useUpdateOwnerNotificationSettingsMutation();

	// One save at a time. While one runs, every switch is aria-disabled, not
	// disabled, so the switch the owner just toggled keeps keyboard focus
	// (66.5 review cycle 5), and each handler ignores a toggle until it ends.
	const saving = updateSettings.isPending;

	const handleEmailToggle = (value: boolean) => {
		if (saving) return;
		updateSettings.mutate({ email: value });
	};

	// FORMFIX-07 / HONEST-01/02: "Enable All" reflects/controls the honest
	// preference surface only — the Email channel plus the six categories. Text-message and browser delivery
	// channels have no infrastructure, and in-app records are always created
	// (D-05), so none of those are togglable here. Read ON only when email and
	// all six categories are ON, and write only email + categories in a
	// single mutate on toggle.
	const allChannelsEnabled =
		(settings?.email ?? true) &&
		(settings?.categories?.maintenance ?? true) &&
		(settings?.categories?.leases ?? true) &&
		(settings?.categories?.rentLate ?? true) &&
		(settings?.categories?.keyDates ?? true) &&
		(settings?.categories?.monthlySummary ?? true) &&
		(settings?.categories?.general ?? true);

	const handleEnableAllToggle = (value: boolean) => {
		if (saving) return;
		updateSettings.mutate({
			email: value,
			categories: {
				maintenance: value,
				leases: value,
				rentLate: value,
				keyDates: value,
				monthlySummary: value,
				general: value,
			},
		});
	};

	const handleCategoryToggle = (
		category:
			| "maintenance"
			| "leases"
			| "rentLate"
			| "keyDates"
			| "monthlySummary"
			| "general",
		value: boolean,
	) => {
		if (saving) return;
		updateSettings.mutate({
			categories: { [category]: value },
		});
	};

	if (isLoading) {
		return (
			<div className="space-y-6">
				<Skeleton className="h-6 w-48 mb-2" />
				<Skeleton className="h-24 rounded-lg" />
				<Skeleton className="h-64 rounded-lg" />
			</div>
		);
	}

	return (
		<div className="space-y-6">
			<BlurFade delay={0.1}>
				<div>
					<h2 className="text-lg font-semibold">Notification Settings</h2>
					<p className="text-sm text-muted-foreground">
						Choose how you want to be notified
					</p>
				</div>
			</BlurFade>

			{/* Quick Toggle */}
			<BlurFade delay={0.15}>
				<section className="rounded-lg border bg-card p-6">
					<Field orientation="horizontal">
						<FieldContent>
							<FieldLabel htmlFor="notify-enable-all">
								Enable All Notifications
							</FieldLabel>
							<FieldDescription className="text-xs">
								Turn on email and all notification categories
							</FieldDescription>
						</FieldContent>
						<Switch
							id="notify-enable-all"
							checked={allChannelsEnabled}
							onCheckedChange={handleEnableAllToggle}
							aria-disabled={saving || undefined}
						/>
					</Field>
				</section>
			</BlurFade>

			{/* Channel Toggles */}
			<BlurFade delay={0.2}>
				<section className="rounded-lg border bg-card p-6">
					<FieldSet>
						<FieldLegend
							variant="label"
							className="mb-4 text-muted-foreground uppercase tracking-wider"
						>
							Notification Channels
						</FieldLegend>
						<FieldGroup className="gap-4">
							<Field orientation="horizontal">
								<Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
								<FieldContent>
									<FieldLabel htmlFor="notify-email">
										Email Notifications
									</FieldLabel>
									<FieldDescription className="text-xs">
										Receive updates via email
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-email"
									checked={settings?.email ?? true}
									onCheckedChange={handleEmailToggle}
									aria-disabled={saving || undefined}
								/>
							</Field>
						</FieldGroup>
					</FieldSet>
				</section>
			</BlurFade>

			{/* Category Preferences */}
			<BlurFade delay={0.25}>
				<section className="rounded-lg border bg-card p-6">
					<FieldSet>
						<FieldLegend
							variant="label"
							className="mb-4 text-muted-foreground uppercase tracking-wider"
						>
							Notification Categories
						</FieldLegend>
						<FieldGroup className="gap-4">
							<Field orientation="horizontal" className="py-2">
								<FieldContent>
									<FieldLabel htmlFor="notify-maintenance">
										Maintenance Requests
									</FieldLabel>
									<FieldDescription className="text-xs">
										New maintenance requests and status changes
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-maintenance"
									checked={settings?.categories?.maintenance ?? true}
									onCheckedChange={(value) =>
										handleCategoryToggle("maintenance", value)
									}
									aria-disabled={saving || undefined}
								/>
							</Field>

							<Field orientation="horizontal" className="py-2">
								<FieldContent>
									<FieldLabel htmlFor="notify-leases">Lease Updates</FieldLabel>
									<FieldDescription className="text-xs">
										Lease expirations, renewals, and signatures
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-leases"
									checked={settings?.categories?.leases ?? true}
									onCheckedChange={(value) =>
										handleCategoryToggle("leases", value)
									}
									aria-disabled={saving || undefined}
								/>
							</Field>

							<Field orientation="horizontal" className="py-2">
								<FieldContent>
									<FieldLabel htmlFor="notify-rent-late">Late Rent</FieldLabel>
									<FieldDescription className="text-xs">
										{LATE_RENT_DESCRIPTION}
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-rent-late"
									checked={settings?.categories?.rentLate ?? true}
									onCheckedChange={(value) =>
										handleCategoryToggle("rentLate", value)
									}
									aria-disabled={saving || undefined}
								/>
							</Field>

							<Field orientation="horizontal" className="py-2">
								<FieldContent>
									<FieldLabel htmlFor="notify-key-dates">Key Dates</FieldLabel>
									<FieldDescription className="text-xs">
										{KEY_DATES_DESCRIPTION}
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-key-dates"
									checked={settings?.categories?.keyDates ?? true}
									onCheckedChange={(value) =>
										handleCategoryToggle("keyDates", value)
									}
									aria-disabled={saving || undefined}
								/>
							</Field>

							<Field orientation="horizontal" className="py-2">
								<FieldContent>
									<FieldLabel htmlFor="notify-monthly-summary">
										Monthly Summary
									</FieldLabel>
									<FieldDescription className="text-xs">
										{MONTHLY_SUMMARY_DESCRIPTION}
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-monthly-summary"
									checked={settings?.categories?.monthlySummary ?? true}
									onCheckedChange={(value) =>
										handleCategoryToggle("monthlySummary", value)
									}
									aria-disabled={saving || undefined}
								/>
							</Field>

							<Field orientation="horizontal" className="py-2">
								<FieldContent>
									<FieldLabel htmlFor="notify-general">
										General Notifications
									</FieldLabel>
									<FieldDescription className="text-xs">
										System updates and announcements
									</FieldDescription>
								</FieldContent>
								<Switch
									id="notify-general"
									checked={settings?.categories?.general ?? true}
									onCheckedChange={(value) =>
										handleCategoryToggle("general", value)
									}
									aria-disabled={saving || undefined}
								/>
							</Field>
						</FieldGroup>
					</FieldSet>
				</section>
			</BlurFade>
		</div>
	);
}
