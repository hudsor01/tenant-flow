/**
 * @vitest-environment jsdom
 *
 * The notice about Meta's pixel (LEGAL-02), with the pixel beside it as the
 * root layout mounts them.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock } = vi.hoisted(() => ({ usePathnameMock: vi.fn() }));

vi.mock("next/navigation", () => ({
	usePathname: () => usePathnameMock(),
}));

import { AdNotice } from "#components/analytics/ad-notice";
import { MetaPixel } from "#components/analytics/meta-pixel";

const REGION = { name: "Ad measurement notice" };
const pageViews = () =>
	(window.fbq?.queue ?? []).filter(
		(call) => call[0] === "track" && call[1] === "PageView",
	).length;

function open(path: string) {
	window.history.replaceState(null, "", path);
	usePathnameMock.mockReturnValue(path);
	return render(
		<>
			<MetaPixel />
			<AdNotice />
		</>,
	);
}

describe("AdNotice", () => {
	beforeEach(() => {
		vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1221071196013437");
		delete window.fbq;
		delete window._fbq;
		window.localStorage.clear();
	});
	afterEach(() => {
		document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
		vi.unstubAllEnvs();
	});

	it("tells a US visitor, with the opt-out, while the pixel runs", async () => {
		const page = open("/pricing");
		expect(screen.getByRole("region", REGION)).toHaveTextContent(
			"Meta's pixel uses cookies here to measure our ads.",
		);
		expect(
			screen.getByRole("button", { name: "Your Privacy Choices" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
		expect(pageViews()).toBe(1);

		await userEvent.click(screen.getByRole("button", { name: "OK" }));
		expect(screen.queryByRole("region", REGION)).toBeNull();
		page.unmount();
		open("/pricing");
		expect(screen.queryByRole("region", REGION)).toBeNull();
	});

	it("asks in Europe: no pixel before the answer, and one PageView on a yes", async () => {
		document.cookie = "tf-ad-region=opt-in; Path=/";
		open("/pricing");
		expect(window.fbq).toBeUndefined();
		// A yes also covers our own record, so the question names it.
		expect(screen.getByRole("region", REGION)).toHaveTextContent(
			"your browser keeps the ad or link that brought you and an ID for your visit",
		);

		await userEvent.click(screen.getByRole("button", { name: "Accept" }));
		expect(pageViews()).toBe(1);
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("granted");
		expect(screen.queryByRole("region", REGION)).toBeNull();
	});

	it("keeps the pixel off after a no", async () => {
		document.cookie = "tf-ad-region=opt-in; Path=/";
		open("/pricing");
		await userEvent.click(screen.getByRole("button", { name: "Decline" }));
		expect(window.fbq).toBeUndefined();
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("denied");
		expect(screen.queryByRole("region", REGION)).toBeNull();
	});

	it("shows nothing where the pixel does not run", () => {
		const login = open("/login");
		expect(screen.queryByRole("region", REGION)).toBeNull();
		login.unmount();
		const app = open("/dashboard");
		expect(screen.queryByRole("region", REGION)).toBeNull();
		app.unmount();
		vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "");
		open("/pricing");
		expect(screen.queryByRole("region", REGION)).toBeNull();
	});
});
