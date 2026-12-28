/**
 * The monthly summary email: what it says for a full, a quiet and an untracked
 * month, and the parts of its SQL and function that keep it to one email a
 * month for owners who want it.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	type OwnerDigest,
	ownerDigestCopy,
	readOwnerDigest,
} from "../_shared/owner-digest";

const DIGEST: OwnerDigest = {
	today: "2027-01-01",
	units: 6,
	occupied: 5,
	tracked_leases: 4,
	untracked_leases: 1,
	rent_due: 7450,
	rent_received: 6200.5,
	still_owed: 1249.5,
	leases_ending: 1,
	open_maintenance: 3,
	urgent_maintenance: 1,
	next_leases: [{ property: "Duplex", unit: "B", end_date: "2027-01-31" }],
};

const copy = (over: Partial<OwnerDigest> = {}, name: string | null = "Sam") =>
	ownerDigestCopy({ ...DIGEST, ...over }, "2026-12-01", name);
const section = (index: number, over: Partial<OwnerDigest> = {}) => {
	const found = copy(over).sections[index];
	if (!found) throw new Error(`no section ${index}`);
	return found;
};
const values = (index: number, over: Partial<OwnerDigest> = {}) =>
	section(index, over).rows.map((row) => `${row.label}: ${row.value}`);

describe("what the email says", () => {
	it("names the month and the day in plain dates, in any timezone", () => {
		expect(copy().subject).toBe("Your rentals in December 2026");
		expect(copy().greeting).toBe(
			"Hi Sam, here is last month's rent and where your rentals stand on January 1.",
		);
		expect(copy({}, " ").greeting).toMatch(/^Hi there,/);
	});

	it("gives each figure its own row", () => {
		expect(values(0)).toEqual([
			"Due: $7,450.00",
			"Received: $6,200.50",
			"Still owed, with earlier months: $1,249.50",
		]);
		expect(values(1)).toEqual(["Occupied: 5 of 6 units"]);
		expect(values(2)).toEqual(["Duplex, unit B: Jan 31"]);
		expect(values(3)).toEqual(["Open requests: 3", "Marked urgent: 1"]);
	});

	it("leaves out what is zero, and never calls a credit money owed", () => {
		expect(values(0, { still_owed: 0 })).toHaveLength(2);
		expect(values(0, { still_owed: -50 })).toHaveLength(2);
		expect(values(3, { urgent_maintenance: 0 })).toHaveLength(1);
	});

	it("says rent wasn't tracked instead of showing zero dollars", () => {
		const untracked = { tracked_leases: 0, rent_due: 0, rent_received: 0 };
		expect(values(0, untracked)).toEqual([]);
		expect(section(0, untracked).note).toMatch(/weren't tracking rent/);
		expect(copy(untracked).preheader).not.toContain("$");
	});

	it("says how many leases the rent figures leave out", () => {
		expect(section(0).note).toMatch(/^1 lease isn't counted .* on it\.$/);
		expect(section(0, { untracked_leases: 2 }).note).toMatch(
			/^2 leases aren't counted .* on them\.$/,
		);
		expect(section(0, { untracked_leases: 0 }).note).toBeNull();
	});

	it("counts the leases past the ones it lists", () => {
		expect(section(2, { leases_ending: 7 }).note).toBe("And 6 more.");
		expect(section(2).note).toBeNull();
		expect(section(2, { leases_ending: 0, next_leases: [] }).note).toBe("None.");
	});

	it("links only to pages that exist", () => {
		for (const over of [{}, { tracked_leases: 0 }]) {
			for (const { link } of copy(over).sections) {
				const route = link.path.split("?")[0];
				expect(existsSync(`src/app/(owner)${route}/page.tsx`), route).toBe(true);
			}
		}
		expect(section(0).link.path).toBe("/rent-roll?month=2026-12");
	});

	it("uses no em dash", () => {
		expect(JSON.stringify([copy(), copy({ tracked_leases: 0 })])).not.toMatch(
			/[\u2013\u2014]/,
		);
	});
});

describe("reading the figures", () => {
	it("takes the RPC's answer as it is", () => {
		expect(readOwnerDigest(JSON.parse(JSON.stringify(DIGEST)))).toEqual(DIGEST);
	});

	it.each([
		["a missing figure", { ...DIGEST, rent_due: undefined }],
		["a figure that is text", { ...DIGEST, units: "6" }],
		["no list of leases", { ...DIGEST, next_leases: null }],
		["a bad date", { ...DIGEST, today: "soon" }],
		["nothing", null],
	])("refuses %s, so it never prints as zero", (_name, raw) => {
		expect(() => readOwnerDigest(raw)).toThrow(/owner_digest/);
	});
});

describe("one email a month, for owners who want it", () => {
	const file = readdirSync("supabase/migrations").find((name) =>
		name.endsWith("_owner_digest.sql"),
	);
	const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
	const fn = readFileSync("supabase/functions/send-owner-digest/index.ts", "utf8");

	it("claims one row per owner and month and sends with that row's key", () => {
		expect(sql).toContain("unique (owner_user_id, month)");
		expect(fn).toContain("idempotencyKey: `owner-digest-${claim.id}`");
	});

	it("starts switched off, and only the service role can call it", () => {
		expect(sql).toContain("('owner_digest.enabled', 'false')");
		for (const signature of [
			"claim_owner_digests\\(integer, uuid\\)",
			"owner_digest\\(uuid, date\\)",
			"invoke_send_owner_digest\\(\\)",
		]) {
			expect(sql).toMatch(
				new RegExp(
					`revoke all on function public\\.${signature}\\s+from public, anon, authenticated;`,
				),
			);
		}
	});

	it("lists leases over the days its heading names", () => {
		expect(sql).toContain("between current_date and current_date + 60");
		expect(section(2).title).toBe("Leases ending in the next 60 days");
	});

	it("asks the owner's own switch, which the email names", () => {
		expect(sql).toContain("add column monthly_summary boolean not null default true");
		expect(fn).toMatch(/ownerEmailSuppression\([^)]*"monthly_summary",\s*\)/);
		const settings = readFileSync(
			"src/components/settings/notification-settings.tsx",
			"utf8",
		);
		expect(fn).toContain("turn off Monthly Summary in");
		expect(settings).toMatch(/>\s*Monthly Summary\s*</);
	});
});
