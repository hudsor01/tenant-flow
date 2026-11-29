"use client";

import { CreditCard, Edit, Loader2, Mail, Phone, User } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import { Input } from "#components/ui/input";
import { Label } from "#components/ui/label";
import { Skeleton } from "#components/ui/skeleton";
import { getSubscriptionStatusVariant } from "#lib/billing/subscription-status-display";
import { cn } from "#lib/utils";

interface ProfileData {
	email: string;
	phone?: string | null;
	full_name: string;
	is_admin: boolean;
}

interface FormData {
	first_name: string;
	last_name: string;
	phone: string;
}

/**
 * An admin bypasses the subscription gate (proxy step 7), so their plan status
 * says what governs their access rather than a lapsed trial's label.
 */
const ADMIN_STATUS_VARIANT = {
	label: "Admin",
	className: "bg-primary/10 text-primary-text",
} as const;

interface PersonalInfoSectionProps {
	profile: ProfileData;
	/**
	 * `users.subscription_status` (the status Billing shows), `null` for none,
	 * `undefined` while it loads. users.status, which this read before, is
	 * `active` for every account until anonymization, so the profile said
	 * "Active" while Billing said "Trial Expired" (QA 2026-11-28 B-01).
	 */
	subscriptionStatus: string | null | undefined;
	isEditing: boolean;
	isPending: boolean;
	formData: FormData;
	onEditClick: () => void;
	onCancelEdit: () => void;
	onSaveProfile: () => void;
	onFormChange: (data: Partial<FormData>) => void;
}

export function PersonalInfoSection({
	profile,
	subscriptionStatus,
	isEditing,
	isPending,
	formData,
	onEditClick,
	onCancelEdit,
	onSaveProfile,
	onFormChange,
}: PersonalInfoSectionProps) {
	const planVariant = profile.is_admin
		? ADMIN_STATUS_VARIANT
		: getSubscriptionStatusVariant(subscriptionStatus);
	const planStatusLoading =
		!profile.is_admin && subscriptionStatus === undefined;

	return (
		<BlurFade delay={0.3}>
			<section className="rounded-lg border bg-card p-6">
				<div className="mb-4 flex items-center justify-between">
					<h3 className="text-lg font-semibold">Personal Information</h3>
					{!isEditing && (
						<button
							type="button"
							onClick={onEditClick}
							className="flex items-center gap-1 text-sm font-medium text-primary-text hover:underline"
						>
							<Edit className="h-4 w-4" />
							Edit
						</button>
					)}
				</div>

				{isEditing ? (
					<div className="space-y-4">
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div className="space-y-2">
								<Label htmlFor="first_name">First Name</Label>
								<Input
									id="first_name"
									value={formData.first_name}
									onChange={(e) => onFormChange({ first_name: e.target.value })}
									disabled={isPending}
								/>
							</div>
							<div className="space-y-2">
								<Label htmlFor="last_name">Last Name</Label>
								<Input
									id="last_name"
									value={formData.last_name}
									onChange={(e) => onFormChange({ last_name: e.target.value })}
									disabled={isPending}
								/>
							</div>
						</div>

						<div className="space-y-2">
							<Label htmlFor="email">Email Address</Label>
							<div className="flex items-center gap-2">
								<Mail className="h-4 w-4 text-muted-foreground" />
								<Input
									id="email"
									type="email"
									value={profile.email}
									disabled
									className="bg-muted"
								/>
							</div>
							<p className="text-xs text-muted-foreground">
								Email cannot be changed. Contact support if needed.
							</p>
						</div>

						<div className="space-y-2">
							<Label htmlFor="phone">Phone Number</Label>
							<div className="flex items-center gap-2">
								<Phone className="h-4 w-4 text-muted-foreground" />
								<Input
									id="phone"
									type="tel"
									placeholder="(555) 123-4567"
									value={formData.phone}
									onChange={(e) => onFormChange({ phone: e.target.value })}
									disabled={isPending}
								/>
							</div>
						</div>

						<div className="flex gap-3 pt-4">
							<Button onClick={onSaveProfile} disabled={isPending}>
								{isPending ? (
									<>
										<Loader2 className="h-4 w-4 mr-2 animate-spin" />
										Saving...
									</>
								) : (
									"Save Changes"
								)}
							</Button>
							<Button
								variant="outline"
								onClick={onCancelEdit}
								disabled={isPending}
							>
								Cancel
							</Button>
						</div>
					</div>
				) : (
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<BlurFade delay={0.35}>
							<div className="space-y-1">
								<label className="text-xs font-medium text-muted-foreground">
									Full Name
								</label>
								<div className="flex items-center gap-2">
									<User className="h-4 w-4 text-muted-foreground" />
									<p className="mb-0 text-sm font-medium">
										{profile.full_name}
									</p>
								</div>
							</div>
						</BlurFade>

						<BlurFade delay={0.4}>
							<div className="space-y-1">
								<label className="text-xs font-medium text-muted-foreground">
									Email Address
								</label>
								<div className="flex items-center gap-2">
									<Mail className="h-4 w-4 text-muted-foreground" />
									<p className="mb-0 text-sm font-medium">{profile.email}</p>
								</div>
							</div>
						</BlurFade>

						<BlurFade delay={0.45}>
							<div className="space-y-1">
								<label className="text-xs font-medium text-muted-foreground">
									Phone Number
								</label>
								<div className="flex items-center gap-2">
									<Phone className="h-4 w-4 text-muted-foreground" />
									<p className="mb-0 text-sm font-medium">
										{profile.phone || "Not set"}
									</p>
								</div>
							</div>
						</BlurFade>

						<BlurFade delay={0.5}>
							<div className="space-y-1">
								<label className="text-xs font-medium text-muted-foreground">
									Plan Status
								</label>
								<div className="flex items-center gap-2">
									<CreditCard
										className="h-4 w-4 text-muted-foreground"
										aria-hidden="true"
									/>
									{planStatusLoading ? (
										<Skeleton className="h-5 w-20 rounded-full" />
									) : (
										<p
											className={cn(
												"mb-0 rounded-full px-2 py-0.5 text-sm font-medium",
												planVariant.className,
											)}
										>
											{planVariant.label}
										</p>
									)}
								</div>
							</div>
						</BlurFade>
					</div>
				)}
			</section>
		</BlurFade>
	);
}
