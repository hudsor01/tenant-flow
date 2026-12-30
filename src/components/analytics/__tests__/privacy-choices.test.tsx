/**
 * @vitest-environment jsdom
 *
 * Your Privacy Choices (pre-campaign fix list P0-1): the footer and Privacy
 * Policy control that turns advertising measurement with Meta off or back
 * on. Its dialog is imported on the first click, so no public page ships
 * Radix Dialog and Switch for a visitor who never opens it.
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dialogModuleLoaded, toastError } = vi.hoisted(() => ({
	dialogModuleLoaded: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock(
	"#components/analytics/privacy-choices-dialog",
	async (importOriginal) => {
		dialogModuleLoaded();
		return importOriginal();
	},
);

vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { PrivacyChoicesButton } from "#components/analytics/privacy-choices-button";
import { sendMetaPageView } from "#lib/analytics/meta-pixel";

function setGpc(on: boolean) {
	Object.defineProperty(navigator, "globalPrivacyControl", {
		value: on,
		configurable: true,
	});
}

async function openChoices() {
	await userEvent.click(
		screen.getByRole("button", { name: "Your Privacy Choices" }),
	);
	return screen.findByRole("switch", {
		name: "Share with Meta for ad measurement",
	});
}

describe("Your Privacy Choices", () => {
	beforeEach(() => {
		vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1221071196013437");
		window.localStorage.clear();
		delete window.fbq;
		delete window._fbq;
		toastError.mockReset();
	});

	afterEach(() => {
		Reflect.deleteProperty(navigator, "globalPrivacyControl");
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it("imports the dialog only when the visitor opens it", async () => {
		// The file's mock factory runs once, on the dialog's first import, and
		// an earlier test may have made it; resetModules keeps a factory's
		// module cached, so the factory is registered again here. A fresh
		// button then imports a fresh dialog, whatever ran before.
		vi.resetModules();
		vi.doMock(
			"#components/analytics/privacy-choices-dialog",
			async (importOriginal) => {
				dialogModuleLoaded();
				return importOriginal();
			},
		);
		const { PrivacyChoicesButton: FreshButton } = await import(
			"#components/analytics/privacy-choices-button"
		);
		render(<FreshButton />);
		// An import started while the page renders or mounts would otherwise
		// still be pending here, and the click would join it.
		await vi.dynamicImportSettled();
		expect(dialogModuleLoaded).not.toHaveBeenCalled();
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		await openChoices();
		expect(dialogModuleLoaded).toHaveBeenCalledTimes(1);
		expect(
			screen.getByRole("dialog", { name: "Your Privacy Choices" }),
		).toBeInTheDocument();
	});

	it("says so, naming the control as its label does, when the dialog cannot load", async () => {
		vi.resetModules();
		vi.doMock("#components/analytics/privacy-choices-dialog", () => {
			throw new Error("the dialog's chunk did not load");
		});
		try {
			const { PrivacyChoicesButton: FreshButton } = await import(
				"#components/analytics/privacy-choices-button"
			);
			render(<FreshButton />);
			await userEvent.click(
				screen.getByRole("button", { name: "Your Privacy Choices" }),
			);
			await waitFor(() =>
				expect(toastError).toHaveBeenCalledWith(
					"Your Privacy Choices could not be opened",
					{ description: "Check your connection and try again." },
				),
			);
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		} finally {
			vi.doUnmock("#components/analytics/privacy-choices-dialog");
			vi.resetModules();
		}
	});

	it("turned off: keeps the choice, revokes the pixel's consent; back on grants it", async () => {
		sendMetaPageView();
		render(<PrivacyChoicesButton />);
		const toggle = await openChoices();
		expect(toggle).toBeChecked();

		await userEvent.click(toggle);
		expect(toggle).not.toBeChecked();
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("denied");
		expect(window.fbq?.queue).toContainEqual(["consent", "revoke"]);

		await userEvent.click(toggle);
		expect(toggle).toBeChecked();
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("granted");
		expect(window.fbq?.queue.at(-1)).toEqual(["consent", "grant"]);
	});

	it("names the campaign record and visit ID for a visitor in Europe", async () => {
		document.cookie = "tf-ad-region=opt-in; Path=/";
		try {
			render(<PrivacyChoicesButton />);
			await userEvent.click(
				screen.getByRole("button", { name: "Your Privacy Choices" }),
			);
			expect(
				await screen.findByRole("switch", { name: "Allow ad measurement" }),
			).not.toBeChecked();
			expect(screen.getByRole("dialog")).toHaveTextContent(
				"which your browser keeps only if you allow it",
			);
		} finally {
			document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
		}
	});

	it("shows the stored choice when it opens", async () => {
		window.localStorage.setItem("tf-ad-consent", "denied");
		render(<PrivacyChoicesButton />);
		expect(await openChoices()).not.toBeChecked();
	});

	it("shows the choice as it is now when reopened, after the page's other control changed it", async () => {
		// /privacy has two controls: one in Section 8 and one in the footer.
		render(
			<>
				<PrivacyChoicesButton />
				<PrivacyChoicesButton />
			</>,
		);
		const [footer, inline] = screen.getAllByRole("button", {
			name: "Your Privacy Choices",
		});
		const toggle = () =>
			screen.findByRole("switch", {
				name: "Share with Meta for ad measurement",
			});
		const close = async () => {
			await userEvent.keyboard("{Escape}");
			await waitFor(() =>
				expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
			);
		};
		if (!footer || !inline) throw new Error("expected two controls");

		await userEvent.click(footer);
		expect(await toggle()).toBeChecked();
		await close();

		await userEvent.click(inline);
		await userEvent.click(await toggle());
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("denied");
		await close();

		await userEvent.click(footer);
		expect(await toggle()).not.toBeChecked();
	});

	it("is off and cannot be turned on under Global Privacy Control", async () => {
		setGpc(true);
		render(<PrivacyChoicesButton />);
		const toggle = await openChoices();
		expect(toggle).not.toBeChecked();
		expect(toggle).toBeDisabled();
		expect(
			screen.getByText(
				"Off: your browser sends a Global Privacy Control signal, which we honor.",
			),
		).toBeInTheDocument();
	});

	it("says so when the browser refuses to keep the choice", async () => {
		render(<PrivacyChoicesButton />);
		const toggle = await openChoices();
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		await userEvent.click(toggle);
		await waitFor(() =>
			expect(toastError).toHaveBeenCalledWith(
				"Your choice could not be saved",
				expect.objectContaining({
					description: expect.stringContaining("blocks site storage"),
				}),
			),
		);
	});
});
