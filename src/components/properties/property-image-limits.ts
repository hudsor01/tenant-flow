/**
 * The property image upload limits, shared by the create form's dropzone
 * (`use-property-image-dropzone`, `property-images-create-section`) and the
 * edit page's (`property-image-dropzone`), so the two can never state or
 * enforce different limits (L-15).
 */
export const PROPERTY_IMAGE_LIMITS = {
	/** Images per upload batch. */
	maxFiles: 10,
	/** Bytes per image: 10 MB. */
	maxFileSizeBytes: 10 * 1024 * 1024,
} as const;
