/** Photographing a receipt (phase 77 RECEIPT-01): the camera button and the photo it hands over. */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareReceiptPhoto } from "../receipt-photo";
import { ReceiptPhotoButton } from "../receipt-photo-button";

const photo = (size: number, type = "image/jpeg", name = "image.jpg") =>
	new File([new Uint8Array(size)], name, { type });

/** A browser that decodes a photo of these sides and redraws it as `bytes`. */
function browserThatRedraws(width: number, height: number, bytes: number) {
	const close = vi.fn();
	vi.stubGlobal(
		"createImageBitmap",
		vi.fn(async () => ({ width, height, close })),
	);
	const drawImage = vi.fn();
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => ({ drawImage }) as never,
	);
	vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
		(callback) => callback(new Blob([new Uint8Array(bytes)])),
	);
	return { drawImage, close };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 4, 9) });
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("prepareReceiptPhoto", () => {
	it("shrinks a large photo to a JPEG named for the day, keeping its shape", async () => {
		const { drawImage, close } = browserThatRedraws(6000, 8000, 400);
		const file = await prepareReceiptPhoto(photo(12_000));
		expect(file).toMatchObject({
			name: "Receipt photo 2026-12-04.jpg",
			type: "image/jpeg",
			size: 400,
		});
		expect(drawImage.mock.calls[0]?.slice(1)).toEqual([0, 0, 1650, 2200]);
		expect(close).toHaveBeenCalledOnce();
	});

	it("never enlarges a small photo, and keeps its bytes when redrawing saves none", async () => {
		const { drawImage } = browserThatRedraws(600, 800, 900);
		const file = await prepareReceiptPhoto(photo(500, "image/png", "a.png"));
		expect(drawImage.mock.calls[0]?.slice(1)).toEqual([0, 0, 600, 800]);
		expect(file).toMatchObject({
			name: "Receipt photo 2026-12-04.png",
			type: "image/png",
			size: 500,
		});
	});

	it("turns a type the upload refuses into a JPEG, even a larger one", async () => {
		browserThatRedraws(600, 800, 900);
		expect(
			await prepareReceiptPhoto(photo(500, "image/heic", "a.heic")),
		).toMatchObject({ type: "image/jpeg", size: 900 });
	});

	it("keeps a photo the browser can't read, for the form to check", async () => {
		vi.stubGlobal(
			"createImageBitmap",
			vi.fn(async () => {
				throw new Error("undecodable");
			}),
		);
		expect(await prepareReceiptPhoto(photo(500))).toMatchObject({ size: 500 });
	});
});

describe("ReceiptPhotoButton", () => {
	it("opens the back camera for one photo, and hands it over", async () => {
		browserThatRedraws(600, 800, 400);
		const onPhoto = vi.fn();
		render(
			<ReceiptPhotoButton onPhoto={onPhoto}>
				Photograph a receipt
			</ReceiptPhotoButton>,
		);
		const input = screen.getByLabelText("Photograph a receipt", {
			selector: "input",
		});
		expect(input).toHaveAttribute("capture", "environment");
		expect(input).not.toHaveAttribute("multiple");
		await userEvent.upload(input, photo(500));
		await waitFor(() => expect(onPhoto).toHaveBeenCalledOnce());
		expect(onPhoto.mock.calls[0]?.[0]).toMatchObject({
			name: "Receipt photo 2026-12-04.jpg",
		});
	});

	it("hands over nothing when the camera is cancelled", async () => {
		const onPhoto = vi.fn();
		render(
			<ReceiptPhotoButton onPhoto={onPhoto}>Take a photo</ReceiptPhotoButton>,
		);
		const input = screen.getByLabelText("Take a photo", { selector: "input" });
		input.dispatchEvent(new Event("change", { bubbles: true }));
		await Promise.resolve();
		expect(onPhoto).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: "Take a photo" })).toBeEnabled();
	});
});
