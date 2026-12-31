/**
 * A lease's timeline events (FIX-02).
 *
 * On the QA account the timeline showed only "Lease Created": activation needed
 * both signatures, renewal had no source, the ledger was never read, and
 * termination was dated by updated_at, which nothing maintains. The timeline
 * now reads the lease's signature columns, its lifecycle activity rows (with
 * per-event fallbacks for leases older than the trigger) and its ledger
 * entries, newest first in the owner's local frame.
 */
import { describe, expect, it } from "vitest";
import type {
	LeaseLifecycleActivity,
	LeaseLifecycleTitle,
} from "#hooks/api/query-keys/lease-history-mapper";
import type { LedgerEntryRow } from "#hooks/api/query-keys/rent-ledger-keys";
import {
	generateTimelineEvents,
	type LeaseTimelineSource,
} from "../lease-detail-utils";

/** A local wall-clock time as ISO, so assertions hold in any time zone. */
function local(y: number, m: number, d: number, h = 12): string {
	return new Date(y, m - 1, d, h).toISOString();
}

const LEASE: LeaseTimelineSource = {
	created_at: local(2026, 1, 5, 9),
	sent_for_signature_at: null,
	owner_signed_at: null,
	tenant_signed_at: null,
	lease_status: "draft",
	end_date: "2026-12-31",
	ledger_start_date: null,
};

function lease(overrides: Partial<LeaseTimelineSource>): LeaseTimelineSource {
	return { ...LEASE, ...overrides };
}

function row(
	id: string,
	title: LeaseLifecycleTitle,
	created_at: string,
): LeaseLifecycleActivity {
	return { id, title, created_at };
}

function entry(
	id: string,
	overrides: Partial<LedgerEntryRow> & Pick<LedgerEntryRow, "kind" | "type">,
): LedgerEntryRow {
	return {
		id,
		amount: 1500,
		entryDate: "2026-03-01",
		dueDate: null,
		lateAfter: null,
		reversesId: null,
		chargeId: null,
		receiptsSum: 0,
		description: null,
		method: null,
		createdAt: null,
		...overrides,
	};
}

const SIGNED = {
	sent_for_signature_at: local(2026, 1, 6),
	owner_signed_at: local(2026, 1, 7),
	tenant_signed_at: local(2026, 1, 8),
};

const titles = (
	l: LeaseTimelineSource,
	...rest: [LedgerEntryRow[]?, LeaseLifecycleActivity[]?]
) => generateTimelineEvents(l, ...rest).events.map((event) => event.title);

describe("generateTimelineEvents", () => {
	it("shows only the creation for a lease with only a created_at", () => {
		const { events, ledgerCapped } = generateTimelineEvents(LEASE);
		expect(events).toEqual([
			{
				id: "created",
				type: "created",
				title: "Lease Created",
				description: "Lease record created",
				timestamp: LEASE.created_at,
			},
		]);
		expect(ledgerCapped).toBe(false);
	});

	it("invents no activation for a lease set active by hand", () => {
		const handSet = lease({
			lease_status: "active",
			ledger_start_date: "2026-02-01",
		});
		const result = titles(handSet, [
			entry("r1", { kind: "receipt", type: "receipt" }),
		]);
		expect(result).toEqual([
			"Payment Received",
			"Rent Tracking Started",
			"Lease Created",
		]);
	});

	it("says a start still to come starts, not that it started", () => {
		expect(titles(lease({ ledger_start_date: "2999-01-01" }), [])).toContain(
			"Rent Tracking Starts",
		);
	});

	it("reads signatures only from the signature columns, never the status", () => {
		const pending = lease({ lease_status: "pending_signature" });
		expect(titles(pending)).toEqual(["Lease Created"]);
	});

	it("falls back to the later signature for an active lease with no activation row", () => {
		const { events } = generateTimelineEvents(
			lease({ ...SIGNED, lease_status: "active" }),
		);
		const activated = events.filter((e) => e.type === "activated");
		expect(activated).toEqual([
			{
				id: "activated",
				type: "activated",
				title: "Lease Activated",
				description: "Lease became active after both parties signed",
				timestamp: SIGNED.tenant_signed_at,
			},
		]);
		expect(events.map((e) => e.title)).toEqual([
			"Lease Activated",
			"Tenant Signed",
			"Owner Signed",
			"Sent for Signature",
			"Lease Created",
		]);
	});

	it("keeps the activation of a signed lease whatever its status now, but invents none unsigned", () => {
		for (const status of ["terminated", "expired", "ended", "draft"] as const) {
			const { events } = generateTimelineEvents(
				lease({ ...SIGNED, lease_status: status, end_date: "2026-10-01" }),
			);
			expect(events.find((e) => e.type === "activated")?.timestamp).toBe(
				SIGNED.tenant_signed_at,
			);
		}
		for (const status of ["draft", "pending_signature"] as const) {
			const { events } = generateTimelineEvents(
				lease({ lease_status: status }),
			);
			expect(events.some((e) => e.type === "activated")).toBe(false);
		}
	});

	it("puts an activation row above the signature recorded with it", () => {
		const { events } = generateTimelineEvents(
			lease({ ...SIGNED, lease_status: "active" }),
			[],
			[row("a1", "Lease activated", SIGNED.tenant_signed_at)],
		);
		expect(events.slice(0, 2).map((e) => e.id)).toEqual([
			"activity-a1",
			"tenant_signed",
		]);
	});

	it("puts a same-day reversal above the receipt it reverses", () => {
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
			[
				entry("pay", { kind: "receipt", type: "receipt" }),
				entry("pay-rev", {
					kind: "receipt",
					type: "receipt",
					amount: -1500,
					reversesId: "pay",
				}),
			],
		);
		expect(events.slice(0, 2).map((e) => e.id)).toEqual([
			"ledger-pay-rev",
			"ledger-pay",
		]);
	});

	it("lets the signing's own activation row win over the signature fallback", () => {
		// Written in the signing transaction: at the second signature's time.
		const at = SIGNED.tenant_signed_at;
		const { events } = generateTimelineEvents(
			lease({ ...SIGNED, lease_status: "active" }),
			[],
			[row("a1", "Lease activated", at)],
		);
		const activated = events.filter((e) => e.type === "activated");
		expect(activated).toEqual([
			{
				id: "activity-a1",
				type: "activated",
				title: "Lease Activated",
				description: "Lease became active",
				timestamp: at,
			},
		]);
	});

	it("keeps the signing's activation beside a later reactivation row", () => {
		const reactivated = local(2026, 3, 2);
		const { events } = generateTimelineEvents(
			lease({ ...SIGNED, lease_status: "active" }),
			[],
			[row("a1", "Lease activated", reactivated)],
		);
		expect(
			events
				.filter((e) => e.type === "activated")
				.map((e) => [e.id, e.timestamp]),
		).toEqual([
			["activity-a1", reactivated],
			["activated", SIGNED.tenant_signed_at],
		]);
	});

	it("dates a terminated lease with no row at its end date", () => {
		const { events } = generateTimelineEvents(
			lease({ lease_status: "terminated", end_date: "2026-06-15" }),
		);
		expect(events[0]).toEqual({
			id: "terminated",
			type: "terminated",
			title: "Lease Terminated",
			description: "Lease was terminated early",
			timestamp: "2026-06-15",
		});
	});

	it("lets a termination row win over the end-date fallback", () => {
		const at = local(2026, 6, 14, 16);
		const { events } = generateTimelineEvents(
			lease({ lease_status: "terminated", end_date: "2026-06-14" }),
			[],
			[row("t1", "Lease terminated", at)],
		);
		const terminated = events.filter((e) => e.type === "terminated");
		expect(terminated).toHaveLength(1);
		expect(terminated[0]?.timestamp).toBe(at);
	});

	it("falls back for expired and ended leases, and a row wins over each", () => {
		for (const status of ["expired", "ended"] as const) {
			const fallback = generateTimelineEvents(
				lease({ lease_status: status, end_date: "2026-12-31" }),
			).events.filter((e) => e.type === status);
			expect(fallback.map((e) => [e.id, e.timestamp])).toEqual([
				[status, "2026-12-31"],
			]);

			const title = status === "expired" ? "Lease expired" : "Lease ended";
			const at = local(2027, 1, 1, 1);
			const recorded = generateTimelineEvents(
				lease({ lease_status: status, end_date: "2026-12-31" }),
				[],
				[row("x1", title, at)],
			).events.filter((e) => e.type === status);
			expect(recorded.map((e) => [e.id, e.timestamp])).toEqual([
				["activity-x1", at],
			]);
		}
	});

	it("keeps a stale expiry row as history beside the renewal that followed it", () => {
		const result = titles(
			lease({ lease_status: "active" }),
			[],
			[
				row("r2", "Lease renewed", local(2027, 1, 3)),
				row("e1", "Lease expired", local(2027, 1, 1, 1)),
			],
		);
		expect(result).toEqual(["Lease Renewed", "Lease Expired", "Lease Created"]);
	});

	it("maps each lifecycle row title to its catalogue event", () => {
		const cases: [LeaseLifecycleTitle, string, string, string][] = [
			["Lease renewed", "renewed", "Lease Renewed", "Lease term extended"],
			[
				"Lease terminated",
				"terminated",
				"Lease Terminated",
				"Lease was terminated early",
			],
			[
				"Lease expired",
				"expired",
				"Lease Expired",
				"Lease lapsed at the end of its term",
			],
			["Lease ended", "ended", "Lease Ended", "Lease reached its end date"],
			[
				"Lease activated",
				"activated",
				"Lease Activated",
				"Lease became active",
			],
			[
				"Signature request cancelled",
				"signature_cancelled",
				"Signature Request Cancelled",
				"Lease returned to draft and its signatures were cleared",
			],
			[
				"Lease end date changed",
				"end_date_changed",
				"End Date Changed",
				"Lease end date was edited",
			],
			[
				"Lease status changed",
				"status_changed",
				"Status Changed",
				"Lease status was edited",
			],
		];
		for (const [title, type, eventTitle, description] of cases) {
			const at = local(2026, 4, 1);
			const { events } = generateTimelineEvents(
				LEASE,
				[],
				[row("r", title, at)],
			);
			expect(events[0]).toEqual({
				id: "activity-r",
				type,
				title: eventTitle,
				description,
				timestamp: at,
			});
		}
	});

	it("shows ledger events but never a monthly rent charge, and folds the opening balance", () => {
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
			[
				entry("open", {
					kind: "charge",
					type: "opening",
					amount: 1200,
					entryDate: "2026-02-01",
				}),
				entry("rent", {
					kind: "charge",
					type: "rent",
					entryDate: "2026-03-01",
				}),
				entry("pay", {
					kind: "receipt",
					type: "receipt",
					method: "check",
					entryDate: "2026-03-02",
				}),
				entry("pay-rev", {
					kind: "receipt",
					type: "receipt",
					amount: -1500,
					reversesId: "pay",
					entryDate: "2026-03-03",
				}),
				entry("fee", {
					kind: "charge",
					type: "late_fee",
					amount: 50,
					entryDate: "2026-03-06",
				}),
				entry("fee-rev", {
					kind: "charge",
					type: "late_fee",
					amount: -50,
					reversesId: "fee",
					entryDate: "2026-03-07",
				}),
				entry("credit", {
					kind: "charge",
					type: "credit",
					amount: -100,
					entryDate: "2026-03-08",
				}),
				entry("other", {
					kind: "charge",
					type: "manual_charge",
					amount: 75.5,
					entryDate: "2026-03-09",
				}),
				entry("cash", {
					kind: "receipt",
					type: "receipt",
					amount: 200,
					method: null,
					entryDate: "2026-03-10",
				}),
			],
		);
		expect(events.map((e) => [e.id, e.type, e.title, e.description])).toEqual([
			["ledger-cash", "payment_received", "Payment Received", "$200.00"],
			["ledger-other", "manual_charge", "Other Charge Added", "$75.50"],
			["ledger-credit", "credit", "Credit Applied", "$100.00"],
			[
				"ledger-fee-rev",
				"charge_reversed",
				"Charge Reversed",
				"Late fee of $50.00 reversed",
			],
			["ledger-fee", "late_fee", "Late Fee Charged", "$50.00"],
			[
				"ledger-pay-rev",
				"payment_reversed",
				"Payment Reversed",
				"$1,500.00 receipt reversed",
			],
			[
				"ledger-pay",
				"payment_received",
				"Payment Received",
				"$1,500.00 by check",
			],
			[
				"ledger-started",
				"ledger_started",
				"Rent Tracking Started",
				"Opening balance $1,200.00",
			],
			["created", "created", "Lease Created", "Lease record created"],
		]);
	});

	it("reads a negative opening balance as a credit, never as money owed", () => {
		const opening = (amount: number) =>
			generateTimelineEvents(lease({ ledger_start_date: "2026-02-01" }), [
				entry("open", {
					kind: "charge",
					type: "opening",
					amount,
					entryDate: "2026-02-01",
				}),
			]).events.find((e) => e.id === "ledger-started")?.description;
		expect(opening(-200)).toBe("Opening credit $200.00");
		expect(opening(0)).toBe("Rent charges are tracked from this date");
		expect(opening(350.25)).toBe("Opening balance $350.25");
	});

	it("leaves out an opening balance that a later entry reversed", () => {
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
			[
				entry("open", {
					kind: "charge",
					type: "opening",
					amount: 500,
					entryDate: "2026-02-01",
				}),
				entry("open-rev", {
					kind: "charge",
					type: "opening",
					amount: -500,
					reversesId: "open",
					entryDate: "2026-02-02",
				}),
			],
		);
		expect(events.find((e) => e.id === "ledger-started")?.description).toBe(
			"Rent charges are tracked from this date",
		);
	});

	it("dates a reversal by when it was written, not by the reversed charge's date", () => {
		const reversedAt = local(2026, 9, 14, 19);
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
			[
				entry("fee", {
					kind: "charge",
					type: "late_fee",
					amount: 50,
					entryDate: "2026-03-06",
				}),
				entry("fee-rev", {
					kind: "charge",
					type: "late_fee",
					amount: -50,
					reversesId: "fee",
					// reverse_charge copies the charge's period_start.
					entryDate: "2026-03-06",
					createdAt: reversedAt,
				}),
				entry("pay", {
					kind: "receipt",
					type: "receipt",
					entryDate: "2026-09-01",
				}),
				entry("pay-rev", {
					kind: "receipt",
					type: "receipt",
					amount: -1500,
					reversesId: "pay",
					entryDate: "2026-09-15",
					createdAt: reversedAt,
				}),
			],
		);
		const at = (id: string) => events.find((e) => e.id === id)?.timestamp;
		expect(at("ledger-fee-rev")).toBe(reversedAt);
		expect(at("ledger-pay-rev")).toBe(reversedAt);
		// Not a reversal: still its own date.
		expect(at("ledger-fee")).toBe("2026-03-06");
		// Both reversals lead, above the September receipt; the March fee
		// stays in March.
		expect(events.map((e) => e.id).slice(0, 3)).toEqual([
			"ledger-pay-rev",
			"ledger-fee-rev",
			"ledger-pay",
		]);
	});

	it("keeps a reversal at its entry date when its createdAt does not parse", () => {
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
			[
				entry("pay", {
					kind: "receipt",
					type: "receipt",
					entryDate: "2026-09-01",
				}),
				entry("pay-rev", {
					kind: "receipt",
					type: "receipt",
					amount: -1500,
					reversesId: "pay",
					entryDate: "2026-09-15",
					createdAt: "not a time",
				}),
			],
		);
		expect(events.find((e) => e.id === "ledger-pay-rev")?.timestamp).toBe(
			"2026-09-15",
		);
	});

	it("describes tracking with no opening balance as tracked from its date", () => {
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
		);
		expect(events[0]).toEqual({
			id: "ledger-started",
			type: "ledger_started",
			title: "Rent Tracking Started",
			description: "Rent charges are tracked from this date",
			timestamp: "2026-02-01",
		});
	});

	it("shows no ledger events for an untracked lease, even when entries are passed", () => {
		const { events, ledgerCapped } = generateTimelineEvents(LEASE, [
			entry("pay", { kind: "receipt", type: "receipt" }),
			entry("fee", { kind: "charge", type: "late_fee" }),
		]);
		expect(events.map((e) => e.title)).toEqual(["Lease Created"]);
		expect(ledgerCapped).toBe(false);
	});

	it("keeps the 20 newest ledger events and flags the cap when more exist", () => {
		const receipts = (count: number) =>
			Array.from({ length: count }, (_, i) =>
				entry(`r${i + 1}`, {
					kind: "receipt",
					type: "receipt",
					entryDate: `2026-03-${String(i + 1).padStart(2, "0")}`,
				}),
			);
		const tracked = lease({ ledger_start_date: "2026-02-01" });

		const capped = generateTimelineEvents(tracked, receipts(25));
		const ledgerIds = capped.events
			.filter((e) => e.type === "payment_received")
			.map((e) => e.id);
		expect(ledgerIds).toHaveLength(20);
		expect(ledgerIds[0]).toBe("ledger-r25");
		expect(ledgerIds.at(-1)).toBe("ledger-r6");
		expect(capped.ledgerCapped).toBe(true);
		// Lease events are never capped.
		expect(capped.events.map((e) => e.type)).toContain("ledger_started");
		expect(capped.events.map((e) => e.type)).toContain("created");

		const exact = generateTimelineEvents(tracked, receipts(20));
		expect(
			exact.events.filter((e) => e.type === "payment_received"),
		).toHaveLength(20);
		expect(exact.ledgerCapped).toBe(false);
	});

	it("orders a lifecycle row before a receipt on the same local day", () => {
		const { events } = generateTimelineEvents(
			lease({ ledger_start_date: "2026-02-01" }),
			[
				entry("pay", {
					kind: "receipt",
					type: "receipt",
					entryDate: "2026-04-01",
				}),
			],
			[row("s1", "Lease status changed", local(2026, 4, 1, 0))],
		);
		expect(events.slice(0, 2).map((e) => e.id)).toEqual([
			"activity-s1",
			"ledger-pay",
		]);
	});

	it("sorts a date-only end date at its local midnight", () => {
		const { events } = generateTimelineEvents(
			lease({ lease_status: "expired", end_date: "2026-06-15" }),
			[],
			[
				row("before", "Lease end date changed", local(2026, 6, 14, 23)),
				row("after", "Lease status changed", local(2026, 6, 15, 1)),
			],
		);
		expect(events.slice(0, 3).map((e) => e.id)).toEqual([
			"activity-after",
			"expired",
			"activity-before",
		]);
	});

	it("drops an event whose timestamp does not parse", () => {
		const result = generateTimelineEvents(
			lease({
				sent_for_signature_at: "not a date",
				ledger_start_date: "2026-02-01",
			}),
			[
				entry("bad", {
					kind: "receipt",
					type: "receipt",
					entryDate: "2026-02-30x",
				}),
			],
			[row("bad-row", "Lease renewed", "garbage")],
		);
		expect(result.events.map((e) => e.id)).toEqual([
			"ledger-started",
			"created",
		]);
	});

	it("drops the activation fallback when a signature time does not parse", () => {
		const result = titles(
			lease({
				owner_signed_at: "garbage",
				tenant_signed_at: local(2026, 1, 8),
				lease_status: "active",
			}),
		);
		expect(result).toEqual(["Tenant Signed", "Lease Created"]);
	});
});
