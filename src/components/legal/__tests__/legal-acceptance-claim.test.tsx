/**
 * @vitest-environment jsdom
 *
 * A Google sign-up's accepted versions, claimed on its first page load
 * (LEGAL-01).
 */

import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, getCachedUser } = vi.hoisted(() => ({
	rpc: vi.fn(),
	getCachedUser: vi.fn(),
}));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("#lib/supabase/get-cached-user", () => ({ getCachedUser }));

import { LegalAcceptanceClaim } from "#components/legal/legal-acceptance-claim";
import { PRIVACY_VERSION, TERMS_VERSION } from "#lib/legal/versions";

const HOUR = 3_600_000;
const user = (id: string, ageMs: number) => ({
	id,
	created_at: new Date(Date.now() - ageMs).toISOString(),
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("LegalAcceptanceClaim", () => {
	beforeEach(() => {
		window.localStorage.clear();
		rpc.mockReset().mockResolvedValue({ data: true, error: null });
	});

	it("claims a new account's versions once per browser", async () => {
		getCachedUser.mockResolvedValue(user("a", HOUR));
		render(<LegalAcceptanceClaim />).unmount();
		await waitFor(() =>
			expect(rpc).toHaveBeenCalledWith("claim_legal_acceptance", {
				p_terms: TERMS_VERSION,
				p_privacy: PRIVACY_VERSION,
			}),
		);
		await settle();
		render(<LegalAcceptanceClaim />);
		await settle();
		expect(rpc).toHaveBeenCalledTimes(1);
	});

	it("asks again after a failure", async () => {
		getCachedUser.mockResolvedValue(user("a", HOUR));
		rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST000" } });
		render(<LegalAcceptanceClaim />).unmount();
		await settle();
		render(<LegalAcceptanceClaim />);
		await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
	});

	it("asks nothing for an older account or without one", async () => {
		getCachedUser.mockResolvedValue(user("a", 25 * HOUR));
		render(<LegalAcceptanceClaim />).unmount();
		getCachedUser.mockResolvedValue(null);
		render(<LegalAcceptanceClaim />);
		await settle();
		expect(rpc).not.toHaveBeenCalled();
	});
});
