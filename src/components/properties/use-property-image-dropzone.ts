"use client";

import { useDropzone } from "react-dropzone";
import { toast } from "sonner";
import { formatSizeLimit } from "#lib/format-bytes";
import { PROPERTY_IMAGE_LIMITS } from "./property-image-limits";
import type { FileWithStatus } from "./sections/property-images-create-section";

const MAX_SIZE_LABEL = formatSizeLimit(PROPERTY_IMAGE_LIMITS.maxFileSizeBytes);

interface UsePropertyImageDropzoneParams {
	setFilesWithStatus: (
		updater: (prev: FileWithStatus[]) => FileWithStatus[],
	) => void;
}

export function usePropertyImageDropzone({
	setFilesWithStatus,
}: UsePropertyImageDropzoneParams) {
	return useDropzone({
		accept: {
			"image/jpeg": [".jpg", ".jpeg"],
			"image/png": [".png"],
			"image/webp": [".webp"],
			"image/gif": [".gif"],
		},
		maxSize: PROPERTY_IMAGE_LIMITS.maxFileSizeBytes,
		maxFiles: PROPERTY_IMAGE_LIMITS.maxFiles,
		onDrop: (acceptedFiles) => {
			const newFiles: FileWithStatus[] = acceptedFiles.map((file) => ({
				file,
				status: "pending" as const,
				objectUrl: URL.createObjectURL(file),
			}));
			setFilesWithStatus((prev) =>
				[...prev, ...newFiles].slice(0, PROPERTY_IMAGE_LIMITS.maxFiles),
			);
		},
		onDropRejected: (fileRejections) => {
			for (const { file, errors } of fileRejections) {
				for (const error of errors) {
					if (error.code === "file-too-large") {
						toast.error(`"${file.name}" is too large (max ${MAX_SIZE_LABEL})`);
					} else if (error.code === "file-invalid-type") {
						toast.error(
							`"${file.name}" is not supported. Use JPEG, PNG, WebP, or GIF.`,
						);
					} else if (error.code === "too-many-files") {
						toast.error(
							`Add up to ${PROPERTY_IMAGE_LIMITS.maxFiles} images at a time`,
						);
					} else {
						toast.error(`"${file.name}" could not be added`);
					}
				}
			}
		},
	});
}
