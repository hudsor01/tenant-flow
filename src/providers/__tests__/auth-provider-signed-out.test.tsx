/**
 * @vitest-environment jsdom
 * What a sign-out does to every tab. A dashboard left open in another tab
 * stayed on screen and asked for its data with no session (2026-12-23), and
 * the rows it had loaded stayed in the cache for the next account.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mutationKeys } from "#hooks/api/mutation-keys";

const { listeners } = vi.hoisted(() => ({
	listeners: [] as ((event: string, session: unknown) => void)[],
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			onAuthStateChange: (
				listener: (event: string, session: unknown) => void,
			) => {
				listeners.push(listener);
				return { data: { subscription: { unsubscribe: vi.fn() } } };
			},
			getUser: async () => ({ data: { user: null }, error: null }),
		},
	}),
}));

import { AuthStoreProvider } from "../auth-provider";

const ROWS = ["properties", "list", {}];
const reload = vi.fn();

function openTab(pathname: string) {
	vi.stubGlobal("location", { ...window.location, pathname, reload });
	const client = new QueryClient();
	client.setQueryData(ROWS, [{ id: "p1" }]);
	render(
		<QueryClientProvider client={client}>
			<AuthStoreProvider>page</AuthStoreProvider>
		</QueryClientProvider>,
	);
	return client;
}

const send = (event: string, session: unknown = null) =>
	act(async () => {
		for (const listener of listeners) listener(event, session);
	});

beforeEach(() => {
	listeners.length = 0;
	reload.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("a sign-out", () => {
	it("empties the cache and reloads an owner page open in another tab", async () => {
		const client = openTab("/dashboard");
		await send("SIGNED_OUT");
		expect(client.getQueryData(ROWS)).toBeUndefined();
		expect(reload).toHaveBeenCalledTimes(1);
		// A page that renders again before it is left asks for nothing.
		expect(client.getDefaultOptions().queries?.enabled).toBe(false);
	});

	it.each([
		["sign out", mutationKeys.auth.logout],
		["sign out this device", mutationKeys.sessions.revoke],
	])(
		"leaves the landing to the tab whose %s sent it",
		async (_name, mutationKey) => {
			const client = openTab("/dashboard");
			void client
				.getMutationCache()
				.build(client, { mutationKey, mutationFn: () => new Promise(() => {}) })
				.execute(undefined);
			await send("SIGNED_OUT");
			expect(client.getQueryData(ROWS)).toBeUndefined();
			expect(reload).not.toHaveBeenCalled();
		},
	);

	it("does not reload a public page", async () => {
		const client = openTab("/login");
		await send("SIGNED_OUT");
		expect(reload).not.toHaveBeenCalled();
		// The page stays, so its queries keep running.
		expect(client.getDefaultOptions().queries?.enabled).toBeUndefined();
	});
});

it("keeps the page and its data on a token refresh", async () => {
	const client = openTab("/dashboard");
	await send("TOKEN_REFRESHED", { user: { id: "u1" } });
	expect(client.getQueryData(ROWS)).toEqual([{ id: "p1" }]);
	expect(reload).not.toHaveBeenCalled();
});
