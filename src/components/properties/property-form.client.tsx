"use client";

import { useSelector } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { useSupabaseUser } from "#hooks/api/use-auth";
import {
	useCreatePropertyMutation,
	useUpdatePropertyMutation,
} from "#hooks/api/use-property-mutations";
import { useBackOr } from "#hooks/use-back-or";
import { useCurrentUser } from "#hooks/use-current-user";
import { useUnsavedChangesWarning } from "#hooks/use-unsaved-changes";
import { toPropertyType } from "#lib/constants/status-types";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";
import { cn } from "#lib/utils";
import type { Property, PropertyType } from "#types/core";
import { AcquisitionDetailsSection } from "./property-form-fields";
import {
	propertyEditSchema,
	propertyFormOptions,
} from "./property-form-options";
import { uploadPropertyImages } from "./property-form-upload";
import { PropertyAddressSection } from "./sections/property-address-section";
import { PropertyFormActions } from "./sections/property-form-actions";
import {
	type FileWithStatus,
	PropertyImagesCreateSection,
} from "./sections/property-images-create-section";
import { PropertyImagesEditSection } from "./sections/property-images-edit-section";
import { PropertyInfoSection } from "./sections/property-info-section";
import { usePropertyImageDropzone } from "./use-property-image-dropzone";

interface PropertyFormProps {
	mode: "create" | "edit";
	property?: Property;
	/**
	 * Replaces the default after a save: create opens the new property (where
	 * its units are added), edit goes back, or to the property when the page
	 * was opened by its URL and there is nothing to go back to. The create
	 * modal passes one that closes it.
	 */
	onSuccess?: () => void;
	className?: string;
}

export function PropertyForm({
	mode,
	property,
	onSuccess,
	className,
}: PropertyFormProps) {
	const [uploadingImages, setUploadingImages] = useState(false);
	const [filesWithStatus, setFilesWithStatus] = useState<FileWithStatus[]>([]);
	const isMountedRef = useRef(true);

	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
		};
	}, []);

	const { data: user } = useSupabaseUser();
	const { isLoading: isAuthLoading } = useCurrentUser();
	const router = useRouter();
	const goBack = useBackOr(
		property ? `/properties/${property.id}` : "/properties",
	);
	const queryClient = useQueryClient();
	const logger = createLogger({ component: "PropertyForm" });
	const supabase = createClient();

	const createPropertyMutation = useCreatePropertyMutation();
	const updatePropertyMutation = useUpdatePropertyMutation();

	const mutation =
		mode === "create" ? createPropertyMutation : updatePropertyMutation;

	const { getRootProps, getInputProps, isDragActive } =
		usePropertyImageDropzone({
			setFilesWithStatus,
		});

	useEffect(() => {
		if (mode === "edit" && property) {
			queryClient.setQueryData(
				propertyQueries.detail(property.id).queryKey,
				property,
			);
		}
	}, [mode, property, queryClient]);

	const filesWithStatusRef = useRef<FileWithStatus[]>([]);
	filesWithStatusRef.current = filesWithStatus;
	useEffect(() => {
		return () => {
			for (const { objectUrl } of filesWithStatusRef.current) {
				URL.revokeObjectURL(objectUrl);
			}
		};
	}, []);

	const form = useAppForm({
		...propertyFormOptions,
		...(property
			? { validators: { onChange: propertyEditSchema(property) } }
			: {}),
		defaultValues: {
			name: property?.name ?? "",
			// The stored type as the form's own value (any case, the multi_family
			// alias), so the select shows the type the property page names. A
			// value outside the set selects nothing (the select's placeholder, and
			// the schema asks for a type), never another type preselected.
			property_type: (property
				? (toPropertyType(property.property_type) ?? "")
				: "SINGLE_FAMILY") as PropertyType,
			address_line1: property?.address_line1 ?? "",
			address_line2: property?.address_line2 ?? "",
			city: property?.city ?? "",
			state: property?.state ?? "",
			postal_code: property?.postal_code ?? "",
			acquisition_cost: (property?.acquisition_cost !== null &&
			property?.acquisition_cost !== undefined
				? Number(property.acquisition_cost)
				: null) as number | null,
			acquisition_date: property?.acquisition_date ?? "",
		},
		onSubmit: async ({ value }) => {
			// FORMFIX-08: no form-level error toast — the mutation's onError
			// (createMutationCallbacks) surfaces the single error toast. Swallow the
			// rejection here (log only, matching lease-form/add-tenant-form): form-core
			// RE-THROWS anything onSubmit throws, and the DOM handler calls
			// form.handleSubmit() un-awaited, so a re-thrown mutation rejection would
			// escape as an unhandled promise rejection (second Sentry capture via the
			// global handler + a dev error overlay on an already-handled failure).
			try {
				if (mode === "create") {
					await handleCreateSubmit(value);
				} else {
					await handleEditSubmit(value);
				}
				onSuccess?.();
			} catch (error) {
				logger.error(`Property ${mode} failed`, {
					error: error instanceof Error ? error.message : String(error),
					stack: error instanceof Error ? error.stack : undefined,
				});
			}
		},
	});

	// FORMFIX-01: read dirty REACTIVELY from the form store so the beforeunload
	// guard re-arms as the user edits (a `form.state.isDirty` snapshot is read
	// once at mount and never updates).
	const isDirty = useSelector(form.store, (s) => s.isDirty);
	useUnsavedChangesWarning(isDirty);

	async function handleCreateSubmit(
		value: typeof form.state.values,
	): Promise<void> {
		if (!user?.id) {
			toast.error("You must be logged in to create a property");
			logger.error("User not authenticated", { action: "formSubmission" });
			return;
		}
		const createData = {
			name: value.name,
			address_line1: value.address_line1,
			city: value.city,
			state: value.state,
			postal_code: value.postal_code,
			country: "US" as const,
			property_type: value.property_type,
			status: "active" as const,
			...(value.address_line2 ? { address_line2: value.address_line2 } : {}),
			...(value.acquisition_cost !== null
				? { acquisition_cost: value.acquisition_cost }
				: {}),
			...(value.acquisition_date
				? { acquisition_date: value.acquisition_date }
				: {}),
		};
		logger.info("Creating property", {
			action: "formSubmission",
			data: createData,
		});

		const newProperty = await createPropertyMutation.mutateAsync(createData);

		// FORMFIX-08: the create mutation's createMutationCallbacks fires the single
		// success toast; no form-level duplicate. Image upload still runs on the
		// image branch (its own toasts are unaffected).
		if (filesWithStatus.length > 0) {
			await uploadPropertyImages({
				propertyId: newProperty.id,
				files: filesWithStatus,
				supabase,
				queryClient,
				isMountedRef,
				setUploadingImages,
				setFilesWithStatus,
			});
		}

		form.reset();
		// QA 2026-11-29 F4: a success screen repeated the toast and led back to
		// the list. The new property's page is the next step: its units.
		if (!onSuccess) {
			router.push(`/properties/${newProperty.id}`);
		}
	}

	async function handleEditSubmit(
		value: typeof form.state.values,
	): Promise<void> {
		if (!property?.id) {
			toast.error("Property ID is missing");
			return;
		}
		// The whole payload goes on every save, so a form loaded before another
		// edit still saves what the owner sees, and the update hook counts the
		// sent name and address as changes (propertyUpdateInvalidation). A
		// cleared Address line 2 is null, never "", so it clears the column.
		const updateData = {
			name: value.name,
			address_line1: value.address_line1,
			address_line2: value.address_line2 ? value.address_line2 : null,
			city: value.city,
			state: value.state,
			postal_code: value.postal_code,
			country: "US" as const,
			property_type: value.property_type,
			acquisition_cost: value.acquisition_cost,
			acquisition_date: value.acquisition_date ? value.acquisition_date : null,
		};
		logger.info("Updating property", {
			action: "formSubmission",
			property_id: property.id,
			data: updateData,
		});

		await updatePropertyMutation.mutateAsync({
			id: property.id,
			data: updateData,
		});
		// FORMFIX-08: the update mutation's createMutationCallbacks fires the single
		// success toast; no form-level duplicate.

		// The saved values are the form's new defaults (UX-6): the form is clean
		// before it navigates, so the unsaved-changes warning is off, and it
		// arms again on the next edit.
		form.reset(value);
		if (!onSuccess) {
			goBack();
		}
	}

	function handleRemoveFile(index: number): void {
		setFilesWithStatus((prev) => {
			const removed = prev[index];
			if (removed) URL.revokeObjectURL(removed.objectUrl);
			return prev.filter((_, i) => i !== index);
		});
	}

	return (
		<div className={cn("mx-auto max-w-2xl space-y-6", className)}>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					form.handleSubmit();
				}}
				className="space-y-6"
			>
				<div className="space-y-4 border rounded-lg p-6">
					<PropertyInfoSection form={form} />
					<PropertyAddressSection form={form} />
				</div>

				<AcquisitionDetailsSection form={form} />

				{mode === "edit" && property?.id && (
					<PropertyImagesEditSection propertyId={property.id} />
				)}

				{mode === "create" && (
					<PropertyImagesCreateSection
						getRootProps={getRootProps}
						getInputProps={getInputProps}
						isDragActive={isDragActive}
						uploadingImages={uploadingImages}
						filesWithStatus={filesWithStatus}
						onRemoveFile={handleRemoveFile}
					/>
				)}

				<PropertyFormActions
					mode={mode}
					isPending={mutation.isPending}
					uploadingImages={uploadingImages}
					isAuthLoading={isAuthLoading}
					onCancel={goBack}
				/>
			</form>
		</div>
	);
}
