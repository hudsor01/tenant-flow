// The PDF service prints A4 and offers no page-size setting. Owners are in the
// US, so each A4 page's box is changed to US Letter around the same center:
// the sides gain a little margin, and the top and bottom lose about a third of
// an inch each from margins of three quarters. Nothing is scaled.

import { PDFDocument } from "pdf-lib";

const LETTER = { width: 612, height: 792 };
const A4 = { width: 595.28, height: 841.89 };

export async function toLetterPages(pdf: ArrayBuffer): Promise<Uint8Array> {
	const document = await PDFDocument.load(pdf);
	for (const page of document.getPages()) {
		const { x, y, width, height } = page.getMediaBox();
		const isA4 =
			Math.abs(width - A4.width) < 1 && Math.abs(height - A4.height) < 1;
		if (!isA4) continue;
		const box = [
			x + (width - LETTER.width) / 2,
			y + (height - LETTER.height) / 2,
			LETTER.width,
			LETTER.height,
		] as const;
		page.setMediaBox(...box);
		page.setCropBox(...box);
	}
	return await document.save();
}
