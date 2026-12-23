/**
 * Owner Profile Page
 *
 * Allows property owners to:
 * - View and update their profile information
 * - Upload/remove avatar
 * - Change password
 * - View account statistics (properties, units)
 */

"use client";

import { type ChangeEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { ChangePasswordDialog } from "#components/auth/change-password-dialog";
import { PersonalInfoSection } from "#components/profiles/owner/personal-info-section";
import { ProfileCard } from "#components/profiles/owner/profile-card";
// Components
import { ProfileSkeleton } from "#components/profiles/owner/profile-skeleton";
import { QuickLinksSection } from "#components/profiles/owner/quick-links-section";
import { SecuritySection } from "#components/profiles/owner/security-section";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import { useSignOutMutation } from "#hooks/api/use-auth-mutations";
import { useSubscriptionStatus } from "#hooks/api/use-billing";
import { useProfile } from "#hooks/api/use-profile";
import {
	useRemoveAvatarMutation,
	useUploadAvatarMutation,
} from "#hooks/api/use-profile-avatar-mutations";
import {
	useUpdatePhoneMutation,
	useUpdateProfileMutation,
} from "#hooks/api/use-profile-mutations";
import { phoneInputValue } from "#lib/formatters/phone";

export default function OwnerProfilePage() {
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [isEditing, setIsEditing] = useState(false);
	const [showChangePasswordDialog, setShowChangePasswordDialog] =
		useState(false);
	const [formData, setFormData] = useState({
		first_name: "",
		last_name: "",
		phone: "",
	});

	// Queries
	const { data: profile, isLoading, error } = useProfile();
	const subscription = useSubscriptionStatus({
		enabled: profile !== undefined && !profile.is_admin,
	});

	// Mutations
	const updateProfile = useUpdateProfileMutation();
	const uploadAvatar = useUploadAvatarMutation();
	const removeAvatar = useRemoveAvatarMutation();
	const updatePhone = useUpdatePhoneMutation();
	const signOut = useSignOutMutation();

	// Initialize form data when profile loads
	useState(() => {
		if (profile) {
			setFormData({
				first_name: profile.first_name || "",
				last_name: profile.last_name || "",
				phone: phoneInputValue(profile.phone),
			});
		}
	});

	const handleEditClick = () => {
		if (profile) {
			setFormData({
				first_name: profile.first_name || "",
				last_name: profile.last_name || "",
				phone: phoneInputValue(profile.phone),
			});
		}
		setIsEditing(true);
	};

	const handleCancelEdit = () => {
		if (profile) {
			setFormData({
				first_name: profile.first_name || "",
				last_name: profile.last_name || "",
				phone: phoneInputValue(profile.phone),
			});
		}
		setIsEditing(false);
	};

	const handleSaveProfile = async () => {
		if (!profile) return;

		// Validate phone format if provided
		if (formData.phone && formData.phone.trim()) {
			const phoneRegex = /^\+?[\d\s\-()]+$/;
			const digitsOnly = formData.phone.replace(/\D/g, "");
			if (!phoneRegex.test(formData.phone) || digitsOnly.length < 10) {
				toast.error("Please enter a valid phone number (at least 10 digits)");
				return;
			}
		}

		try {
			await updateProfile.mutateAsync({
				first_name: formData.first_name,
				last_name: formData.last_name,
				email: profile.email,
				phone: formData.phone || null,
			});
			setIsEditing(false);
		} catch {
			// Error handled by mutation
		}
	};

	const handleAvatarClick = () => {
		fileInputRef.current?.click();
	};

	const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;

		// Validate file type
		const allowedTypes = ["image/jpeg", "image/png", "image/gif", "image/webp"];
		if (!allowedTypes.includes(file.type)) {
			toast.error("Please select an image file (JPEG, PNG, GIF, or WebP)");
			return;
		}

		// Validate file size (5MB max)
		if (file.size > 5 * 1024 * 1024) {
			toast.error("Image must be less than 5MB");
			return;
		}

		try {
			await uploadAvatar.mutateAsync(file);
		} catch {
			// Error handled by mutation
		}

		// Reset input
		if (fileInputRef.current) {
			fileInputRef.current.value = "";
		}
	};

	const handleRemoveAvatar = async () => {
		try {
			await removeAvatar.mutateAsync();
		} catch {
			// Error handled by mutation
		}
	};

	// useSignOutMutation lands on /login after a success or an incomplete
	// sign-out, and toasts a failure; a failed first request keeps the
	// session, so the owner stays here and can try again.
	const handleSignOut = () => {
		signOut.mutate();
	};

	if (isLoading) {
		return <ProfileSkeleton />;
	}

	if (error || !profile) {
		return (
			<div className="p-6 lg:p-8">
				<div className="rounded-lg border border-destructive/50 bg-destructive/10 p-6 text-center">
					<p className="text-destructive-text">Failed to load profile</p>
					<Button
						variant="outline"
						size="sm"
						className="mt-4"
						onClick={() => window.location.reload()}
					>
						Try Again
					</Button>
				</div>
			</div>
		);
	}

	const isPending =
		updateProfile.isPending ||
		uploadAvatar.isPending ||
		removeAvatar.isPending ||
		updatePhone.isPending;

	return (
		<div className="space-y-6">
			{/* Header */}
			<BlurFade delay={0.1}>
				<div>
					<h1 className="typography-h1">Profile</h1>
					<p className="text-muted-foreground">
						View and manage your account information
					</p>
				</div>
			</BlurFade>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
				{/* Profile Card */}
				<ProfileCard
					profile={profile}
					isPending={isPending}
					fileInputRef={fileInputRef}
					onAvatarClick={handleAvatarClick}
					onAvatarChange={handleAvatarChange}
					onRemoveAvatar={handleRemoveAvatar}
					onSignOut={handleSignOut}
					isUploadingAvatar={uploadAvatar.isPending}
					isRemovingAvatar={removeAvatar.isPending}
					isSigningOut={signOut.isPending}
				/>

				{/* Main Content */}
				<div className="space-y-6 lg:col-span-2">
					<PersonalInfoSection
						profile={{
							email: profile.email,
							phone: profile.phone,
							full_name: profile.full_name,
							is_admin: profile.is_admin,
						}}
						subscriptionStatus={
							subscription.isPending
								? undefined
								: (subscription.data?.subscriptionStatus ?? null)
						}
						isEditing={isEditing}
						isPending={isPending}
						formData={formData}
						onEditClick={handleEditClick}
						onCancelEdit={handleCancelEdit}
						onSaveProfile={handleSaveProfile}
						onFormChange={(data) =>
							setFormData((prev) => ({ ...prev, ...data }))
						}
					/>

					<SecuritySection
						onChangePassword={() => setShowChangePasswordDialog(true)}
					/>

					<QuickLinksSection />
				</div>
			</div>

			{/* Password Change Dialog */}
			<ChangePasswordDialog
				open={showChangePasswordDialog}
				onOpenChange={setShowChangePasswordDialog}
			/>
		</div>
	);
}
