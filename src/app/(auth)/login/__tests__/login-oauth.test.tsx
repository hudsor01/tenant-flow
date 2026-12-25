import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginOAuth } from "../login-oauth";

const { signInWithOAuth } = vi.hoisted(() => ({ signInWithOAuth: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { signInWithOAuth } }),
}));

/** The page the callback is told to open after a Google sign-in from `path`. */
async function nextFrom(path: string): Promise<string | null> {
	window.history.replaceState(null, "", path);
	render(<LoginOAuth />);
	await userEvent.click(screen.getByRole("button", { name: /google/i }));
	await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledTimes(1));
	const callback = new URL(
		signInWithOAuth.mock.calls[0]?.[0].options.redirectTo,
	);
	expect(callback.pathname).toBe("/auth/callback");
	expect([...callback.searchParams.keys()]).toEqual(["next"]);
	return callback.searchParams.get("next");
}

describe("LoginOAuth", () => {
	beforeEach(() => {
		signInWithOAuth.mockReset().mockResolvedValue({ error: null });
	});
	afterEach(() => {
		window.history.replaceState(null, "", "/");
	});

	it("keeps the page the owner was heading to, with its query", async () => {
		const page = "/leases/abc?tab=ledger&month=2026-12";
		expect(await nextFrom(`/login?redirect=${encodeURIComponent(page)}`)).toBe(
			page,
		);
	});

	it("goes to the dashboard when there is no page to keep", async () => {
		expect(await nextFrom("/login")).toBe("/dashboard");
	});

	it.each([
		"https://example.com/x",
		"//example.com/x",
		"/\\example.com/x",
		".example.com/x",
	])("does not pass on %s", async (redirect) => {
		expect(
			await nextFrom(`/login?redirect=${encodeURIComponent(redirect)}`),
		).toBe("/dashboard");
	});
});
