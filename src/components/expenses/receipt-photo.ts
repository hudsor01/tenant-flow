/**
 * A phone photo of a receipt, made small enough to upload. A phone's camera
 * takes photos past the 10 MB limit, and a receipt reads as well at a
 * fraction of that.
 */
import { ACCEPTED_MIME_TYPES } from "#components/documents/documents-section-helpers";
import { formatLocalYmd } from "#lib/formatters/date";

/** The longest side kept, in pixels: a letter-size page at about 200 dpi. */
const MAX_SIDE = 2200;
const JPEG_QUALITY = 0.85;

/**
 * The photo as a JPEG named for the day it was taken (a phone names every one
 * "image.jpg"). A photo this browser can't redraw keeps its own bytes and
 * type, and the form then checks those as it checks any file.
 */
export async function prepareReceiptPhoto(photo: File): Promise<File> {
	const name = `Receipt photo ${formatLocalYmd(new Date())}`;
	const small = await shrink(photo).catch(() => null);
	if (
		small !== null &&
		(small.size < photo.size || !ACCEPTED_MIME_TYPES.includes(photo.type))
	) {
		return new File([small], `${name}.jpg`, { type: "image/jpeg" });
	}
	const extension = photo.name.split(".").pop() ?? "jpg";
	return new File([photo], `${name}.${extension}`, { type: photo.type });
}

async function shrink(photo: File): Promise<Blob | null> {
	const image = await createImageBitmap(photo);
	try {
		const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.round(image.width * scale);
		canvas.height = Math.round(image.height * scale);
		const context = canvas.getContext("2d");
		if (context === null) return null;
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		return await new Promise((resolve) => {
			canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
		});
	} finally {
		image.close();
	}
}
