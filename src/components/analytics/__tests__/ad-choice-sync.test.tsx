/**
 * @vitest-environment jsdom
 *
 * `AdChoiceSync` (phase 66.8, CAMP-04): a browser that refuses ad measurement
 * turns the account's saved yes into a no. The consent test runs for real over
 * jsdom's storage; the user, the auth client and the logger are stubbed.
 */

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdChoiceSync } from "#components/analytics/ad-choice-sync";

const mocks = vi.hoisted(() => ({
	getCachedUser: vi.fn(),
	updateUser: vi.fn(),
	warn: vi.fn(),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: mocks.getCachedUser,
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { updateUser: mocks.updateUser } }),
}));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ warn: mocks.warn }),
}));

const settle = () =>
	act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

async function mount() {
	const view = render(<AdChoiceSync />);
	await settle();
	return view;
}

beforeEach(() => {
	window.localStorage.clear();
	mocks.getCachedUser
		.mockReset()
		.mockResolvedValue({ id: "u1", user_metadata: { ad_measurement: true } });
	mocks.updateUser.mockReset().mockResolvedValue({ error: null });
	mocks.warn.mockReset();
});

afterEach(() => {
	Reflect.deleteProperty(navigator, "globalPrivacyControl");
});

describe("AdChoiceSync", () => {
	it("saves a no to the account when Your Privacy Choices is off", async () => {
		window.localStorage.setItem("tf-ad-consent", "denied");
		await mount();
		expect(mocks.updateUser.mock.calls).toEqual([
			[{ data: { ad_measurement: false } }],
		]);
	});

	it("saves a no under Global Privacy Control", async () => {
		Object.defineProperty(navigator, "globalPrivacyControl", {
			value: true,
			configurable: true,
		});
		await mount();
		expect(mocks.updateUser).toHaveBeenCalledTimes(1);
	});

	it("changes nothing while the browser allows it", async () => {
		await mount();
		expect(mocks.updateUser).not.toHaveBeenCalled();
	});

	it.each([false, undefined])(
		"changes nothing for an account whose saved choice is %s",
		async (saved) => {
			window.localStorage.setItem("tf-ad-consent", "denied");
			mocks.getCachedUser.mockResolvedValue({
				id: "u1",
				user_metadata: { ad_measurement: saved },
			});
			await mount();
			expect(mocks.updateUser).not.toHaveBeenCalled();
		},
	);

	it("follows a choice made in another tab, until it unmounts", async () => {
		const { unmount } = await mount();
		window.localStorage.setItem("tf-ad-consent", "denied");
		window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
		await settle();
		expect(mocks.updateUser).not.toHaveBeenCalled();
		window.dispatchEvent(new StorageEvent("storage", { key: "tf-ad-consent" }));
		await settle();
		expect(mocks.updateUser).toHaveBeenCalledTimes(1);
		unmount();
		window.dispatchEvent(new StorageEvent("storage", { key: "tf-ad-consent" }));
		await settle();
		expect(mocks.updateUser).toHaveBeenCalledTimes(1);
	});

	it("logs a refused save by status only", async () => {
		window.localStorage.setItem("tf-ad-consent", "denied");
		mocks.updateUser.mockResolvedValue({ error: { status: 500 } });
		await mount();
		expect(mocks.warn).toHaveBeenCalledWith("Ad measurement choice not saved", {
			action: "save_ad_refusal",
			metadata: { status: 500 },
		});
	});
});
