/**
 * When the setup wizard opens: only for a status that was read and says setup
 * has not started. An unknown status (the saved cache still restoring, a
 * failed read) flashed "Getting Started" at owners who had finished (LEFT-08).
 */
import {
	IsRestoringProvider,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	single: vi.fn(),
	user: vi.fn(),
	capture: vi.fn(),
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: () => ({
			select: () => ({ eq: () => ({ single: mocks.single }) }),
		}),
	}),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: mocks.user,
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: (error: unknown) => {
		mocks.capture(error);
		throw error;
	},
}));

import { useOnboarding } from "../use-onboarding";

/** Every `showWizard` the hook returned, in render order. */
function renderOnboarding({ restoring = false } = {}) {
	const client = new QueryClient();
	const shown: boolean[] = [];
	const view = renderHook(
		() => {
			const value = useOnboarding();
			shown.push(value.showWizard);
			return value;
		},
		{
			wrapper: ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={client}>
					<IsRestoringProvider value={restoring}>
						{children}
					</IsRestoringProvider>
				</QueryClientProvider>
			),
		},
	);
	return { ...view, client, shown };
}

const settled = (client: QueryClient) =>
	waitFor(() =>
		expect(client.getQueryState(["onboarding", "status"])?.status).not.toBe(
			"pending",
		),
	);

beforeEach(() => {
	mocks.user.mockReset().mockResolvedValue({ id: "owner-1" });
	mocks.single.mockReset();
	mocks.capture.mockReset();
});

describe("useOnboarding", () => {
	it.each([null, "not_started"])(
		"opens the wizard for a new owner (%s)",
		async (status) => {
			mocks.single.mockResolvedValue({
				data: { onboarding_status: status },
				error: null,
			});
			const { result } = renderOnboarding();
			await waitFor(() => expect(result.current.showWizard).toBe(true));
		},
	);

	it.each(["completed", "skipped", "started"])(
		"never opens it, on any render, once setup is %s",
		async (status) => {
			mocks.single.mockResolvedValue({
				data: { onboarding_status: status },
				error: null,
			});
			const { client, shown } = renderOnboarding();
			await settled(client);
			expect(shown).not.toContain(true);
		},
	);

	it("stays closed while the saved cache is restored", () => {
		const { result } = renderOnboarding({ restoring: true });
		// The state that flashed: nothing read yet, and not "loading".
		expect(result.current.isLoading).toBe(false);
		expect(mocks.single).not.toHaveBeenCalled();
		expect(result.current.showWizard).toBe(false);
	});

	it("stays closed when the status cannot be read", async () => {
		mocks.single.mockResolvedValue({ data: null, error: { code: "500" } });
		const failed = renderOnboarding();
		await settled(failed.client);
		expect(mocks.capture).toHaveBeenCalledTimes(1);
		expect(failed.shown).not.toContain(true);

		mocks.user.mockResolvedValue(null);
		const signedOut = renderOnboarding();
		await settled(signedOut.client);
		expect(signedOut.shown).not.toContain(true);
	});
});
