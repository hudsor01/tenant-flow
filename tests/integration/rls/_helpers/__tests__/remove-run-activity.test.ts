/** What the teardown deletes from production, proved without touching it. */

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { removeRunActivity } from "../remove-run-activity";

const OWNER = "00000000-0000-4000-8000-000000000001";
const SINCE = new Date("2026-12-30T12:00:00Z");

/** A real client over a stub network: `left` is what a count finds after. */
function stub(left: number, status = 200) {
	const requests: { method: string; url: URL }[] = [];
	const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const method = init?.method ?? "GET";
		requests.push({ method, url: new URL(String(input)) });
		if (method === "DELETE" && status !== 200) {
			return new Response(JSON.stringify({ message: "refused" }), { status });
		}
		return new Response(null, {
			status: method === "DELETE" ? 204 : 200,
			headers: { "content-range": `*/${left}` },
		});
	});
	const client = createClient("http://stub.test", "key", {
		global: { fetch },
		auth: { persistSession: false, storageKey: crypto.randomUUID() },
	});
	return { client, requests };
}

describe("removeRunActivity", () => {
	it("deletes only this owner's rows from this run", async () => {
		const { client, requests } = stub(0);
		await removeRunActivity(client, OWNER, SINCE);
		expect(requests.map(({ method }) => method)).toEqual(["DELETE", "HEAD"]);
		for (const { url } of requests) {
			expect(url.pathname).toBe("/rest/v1/activity");
			expect(url.searchParams.get("user_id")).toBe(`eq.${OWNER}`);
			expect(url.searchParams.get("created_at")).toBe(
				"gte.2026-12-30T12:00:00.000Z",
			);
		}
	});

	it("fails when rows are left, or the delete is refused", async () => {
		await expect(
			removeRunActivity(stub(3).client, OWNER, SINCE),
		).rejects.toMatchObject({
			message: "removeRunActivity: 3 activity rows were left",
		});
		await expect(
			removeRunActivity(stub(0, 403).client, OWNER, SINCE),
		).rejects.toMatchObject({ message: "removeRunActivity: refused" });
	});
});
