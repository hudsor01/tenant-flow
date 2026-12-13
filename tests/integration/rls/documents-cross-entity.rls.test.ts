/**
 * Cross-entity storage RLS tests for v2.4 Phase 59 + v2.5 Phase 62.
 *
 * v2.3 shipped the document vault for property-scoped uploads only.
 * Phase 59 extended the `tenant-documents` bucket RLS to cover `lease`,
 * `tenant`, and `maintenance_request`. Phase 62 added the fifth branch:
 * `inspection`. Phase 66.4 (D-18, migration `_expense_receipts`) added the
 * sixth: `expense`, so a receipt lives at `expense/<expense id>/<name>` and
 * its `documents` row has entity_type `expense`, document_type `receipt`.
 * These tests pin the ownership invariant across every branch — ownerA
 * uploads a document tied to each of their entities; ownerB cannot SELECT,
 * UPDATE, or DELETE any of them.
 *
 * The tests exercise the REAL storage RLS against prod Supabase under
 * dual-client auth — this is the integration-test coverage the
 * cycle-4 audit confirmed is non-negotiable for SECURITY DEFINER + RLS
 * surfaces.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

const BUCKET = "tenant-documents";

interface Fixture {
	property: { id: string } | null;
	lease: { id: string } | null;
	tenant: { id: string } | null;
	maintenanceRequest: { id: string } | null;
	inspection: { id: string } | null;
	unit: { id: string } | null;
	// Phase 66.4: a property expense, the receipt branch's entity.
	expense: { id: string } | null;
	// Uploaded storage paths for cleanup.
	uploadedPaths: string[];
	// documents rows inserted by the receipt case, for cleanup.
	documentIds: string[];
}

function emptyFixture(): Fixture {
	return {
		property: null,
		lease: null,
		tenant: null,
		maintenanceRequest: null,
		inspection: null,
		unit: null,
		expense: null,
		uploadedPaths: [],
		documentIds: [],
	};
}

async function createFixtures(
	client: SupabaseClient,
	ownerId: string,
	label: string,
): Promise<Fixture> {
	const fix = emptyFixture();

	const { data: p } = await client
		.from("properties")
		.insert({
			name: `Phase-59 ${label} Property`,
			address_line1: "1 Test St",
			city: "Testville",
			state: "CA",
			postal_code: "94105",
			country: "US",
			property_type: "APARTMENT",
			owner_user_id: ownerId,
		})
		.select("id")
		.single();
	fix.property = p ? { id: p.id } : null;

	if (fix.property) {
		const { data: u } = await client
			.from("units")
			.insert({
				property_id: fix.property.id,
				unit_number: `P59-${label}-101`,
				bedrooms: 1,
				bathrooms: 1,
				rent_amount: 1500,
				owner_user_id: ownerId,
			})
			.select("id")
			.single();
		fix.unit = u ? { id: u.id } : null;
	}

	const { data: t } = await client
		.from("tenants")
		.insert({
			email: `phase59-${label.toLowerCase()}-${Date.now()}@example.com`,
			first_name: "Phase",
			last_name: `Tester-${label}`,
			owner_user_id: ownerId,
		})
		.select("id")
		.single();
	fix.tenant = t ? { id: t.id } : null;

	if (fix.unit && fix.tenant) {
		const { data: l } = await client
			.from("leases")
			.insert({
				unit_id: fix.unit.id,
				primary_tenant_id: fix.tenant.id,
				start_date: "2026-05-01",
				end_date: "2027-04-30",
				rent_amount: 1800,
				security_deposit: 1800,
				payment_day: 1,
				lease_status: "draft",
				rent_currency: "USD",
				owner_user_id: ownerId,
			})
			.select("id")
			.single();
		fix.lease = l ? { id: l.id } : null;
	}

	if (fix.unit && fix.tenant) {
		// maintenance_requests requires unit_id + tenant_id (both NOT NULL),
		// not property_id — the table descends from units, not properties.
		// priority enum: 'low' | 'normal' | 'high' | 'urgent'.
		const { data: m, error: mErr } = await client
			.from("maintenance_requests")
			.insert({
				unit_id: fix.unit.id,
				tenant_id: fix.tenant.id,
				title: `Phase-59 ${label} Maintenance`,
				description: "Integration test fixture",
				status: "open",
				priority: "normal",
				owner_user_id: ownerId,
			})
			.select("id")
			.single();
		if (mErr)
			console.warn(
				`maintenance_request insert failed for ${label}:`,
				mErr.message,
			);
		fix.maintenanceRequest = m ? { id: m.id } : null;
	}

	if (fix.property && fix.lease) {
		// Phase 62: inspection branch. inspections.lease_id +
		// .property_id are both NOT NULL; unit_id is optional.
		// Defaults: inspection_type='move_in', status='pending'.
		const { data: insp, error: inspErr } = await client
			.from("inspections")
			.insert({
				lease_id: fix.lease.id,
				property_id: fix.property.id,
				unit_id: fix.unit?.id ?? null,
				owner_user_id: ownerId,
			})
			.select("id")
			.single();
		if (inspErr)
			console.warn(`inspection insert failed for ${label}:`, inspErr.message);
		fix.inspection = insp ? { id: insp.id } : null;
	}

	if (fix.property) {
		// Phase 66.4: a property expense with no unit and no request (D-02).
		const { data: e, error: eErr } = await client
			.from("expenses")
			.insert({
				owner_user_id: ownerId,
				property_id: fix.property.id,
				category: "supplies",
				amount: 42.5,
				expense_date: "2026-05-01",
			})
			.select("id")
			.single();
		if (eErr) console.warn(`expense insert failed for ${label}:`, eErr.message);
		fix.expense = e ? { id: e.id } : null;
	}

	return fix;
}

async function cleanupFixtures(client: SupabaseClient, fix: Fixture) {
	if (fix.uploadedPaths.length > 0) {
		await client.storage
			.from(BUCKET)
			.remove(fix.uploadedPaths)
			.catch(() => {});
	}
	for (const id of fix.documentIds) {
		await client.from("documents").delete().eq("id", id);
	}
	if (fix.expense) {
		await client.from("expenses").delete().eq("id", fix.expense.id);
	}
	if (fix.inspection) {
		await client.from("inspections").delete().eq("id", fix.inspection.id);
	}
	if (fix.maintenanceRequest) {
		await client
			.from("maintenance_requests")
			.delete()
			.eq("id", fix.maintenanceRequest.id);
	}
	if (fix.lease) await client.from("leases").delete().eq("id", fix.lease.id);
	if (fix.tenant) await client.from("tenants").delete().eq("id", fix.tenant.id);
	if (fix.unit) await client.from("units").delete().eq("id", fix.unit.id);
	if (fix.property)
		await client.from("properties").delete().eq("id", fix.property.id);
}

describe("Documents cross-entity storage RLS", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let ownerBId: string;
	let fixA: Fixture = emptyFixture();
	let fixB: Fixture = emptyFixture();

	beforeAll(async () => {
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);
		const {
			data: { user: uA },
		} = await clientA.auth.getUser();
		const {
			data: { user: uB },
		} = await clientB.auth.getUser();
		ownerAId = uA!.id;
		ownerBId = uB!.id;

		fixA = await createFixtures(clientA, ownerAId, "A");
		fixB = await createFixtures(clientB, ownerBId, "B");

		// Fail the suite loudly if any fixture failed to create.
		// Cycle-3 audit caught this: a silent `fix.X = null` previously
		// made downstream `if (!id) return` branches skip with zero
		// assertions, which Vitest counted as PASSED.
		for (const [label, f] of [
			["A", fixA],
			["B", fixB],
		] as const) {
			for (const key of [
				"property",
				"unit",
				"tenant",
				"lease",
				"maintenanceRequest",
				"inspection",
				"expense",
			] as const) {
				expect(
					f[key],
					`owner ${label} fixture "${key}" failed to create — check prior test data leaks or RLS drift`,
				).not.toBeNull();
			}
		}
	});

	afterAll(async () => {
		await cleanupFixtures(clientA, fixA);
		await cleanupFixtures(clientB, fixB);
	});

	// Helper: upload a document to ownerA's entity, verify ownerB can't access it.
	// `beforeAll` already asserts every fixture ID is non-null, so the non-null
	// assertion on `idA` is a safe unwrap — any fixture gap would have failed
	// the suite before any `it()` ran.
	async function assertCrossOwnerIsolation(
		entityType:
			| "property"
			| "lease"
			| "tenant"
			| "maintenance_request"
			| "inspection"
			| "expense",
		entityIdGetter: (f: Fixture) => string | undefined,
	) {
		const idA = entityIdGetter(fixA)!;

		const path = `${entityType}/${idA}/${Date.now()}-test.pdf`;
		// Minimal valid PDF payload — the bucket's MIME allowlist accepts
		// application/pdf, and an actual PDF magic-byte header means every
		// environment (including stricter ones that sniff) accepts it.
		const pdfBlob = new Blob(["%PDF-1.4\n%%EOF"], { type: "application/pdf" });
		const { error: upErr } = await clientA.storage
			.from(BUCKET)
			.upload(path, pdfBlob, { contentType: "application/pdf" });
		expect(upErr).toBeNull();
		fixA.uploadedPaths.push(path);

		// ownerB cannot see it via list
		const prefix = `${entityType}/${idA}`;
		const { data: listedByB } = await clientB.storage.from(BUCKET).list(prefix);
		expect(listedByB ?? []).toHaveLength(0);

		// ownerB cannot download/signed-url it. createSignedUrl is the one
		// storage API that returns an explicit error on RLS block (list
		// and remove just return empty arrays), so assert both the null
		// data AND the non-null error — guards against a future supabase
		// change that starts returning data with no error on denied paths.
		const { data: signedB, error: signErr } = await clientB.storage
			.from(BUCKET)
			.createSignedUrl(path, 60);
		expect(signedB).toBeNull();
		expect(signErr).not.toBeNull();

		// ownerB cannot delete it — if this returned data with non-empty
		// array it would mean RLS let them through.
		const { data: removedB } = await clientB.storage
			.from(BUCKET)
			.remove([path]);
		expect(removedB ?? []).toHaveLength(0);

		// ownerA can still see it
		const { data: listedByA } = await clientA.storage.from(BUCKET).list(prefix);
		expect(listedByA?.length ?? 0).toBeGreaterThan(0);
	}

	it("property branch — ownerB cannot access ownerA uploads", async () => {
		await assertCrossOwnerIsolation("property", (f) => f.property?.id);
	});

	it("lease branch — ownerB cannot access ownerA uploads", async () => {
		await assertCrossOwnerIsolation("lease", (f) => f.lease?.id);
	});

	it("tenant branch — ownerB cannot access ownerA uploads", async () => {
		await assertCrossOwnerIsolation("tenant", (f) => f.tenant?.id);
	});

	it("maintenance_request branch — ownerB cannot access ownerA uploads", async () => {
		await assertCrossOwnerIsolation(
			"maintenance_request",
			(f) => f.maintenanceRequest?.id,
		);
	});

	it("inspection branch — ownerB cannot access ownerA uploads (Phase 62)", async () => {
		await assertCrossOwnerIsolation("inspection", (f) => f.inspection?.id);
	});

	it("expense branch — ownerB cannot access ownerA receipts (Phase 66.4)", async () => {
		await assertCrossOwnerIsolation("expense", (f) => f.expense?.id);
	});

	it("expense branch — ownerA files a receipt documents row that ownerB cannot see", async () => {
		const expenseId = fixA.expense!.id;
		// The validate_document_category trigger accepts document_type "receipt"
		// only when the owner has that category. It is seeded and cannot be
		// deleted (`_expense_lifecycle_safety.sql`); the upsert, which leaves an
		// existing row alone, keeps this fixture independent of the seed.
		const { error: catErr } = await clientA.from("document_categories").upsert(
			{
				owner_user_id: ownerAId,
				slug: "receipt",
				label: "Receipt",
				sort_order: 20,
				is_default: true,
			},
			{ onConflict: "owner_user_id,slug", ignoreDuplicates: true },
		);
		expect(catErr).toBeNull();

		const path = `expense/${expenseId}/${Date.now()}-receipt.pdf`;
		const pdfBlob = new Blob(["%PDF-1.4\n%%EOF"], { type: "application/pdf" });
		const { error: upErr } = await clientA.storage
			.from(BUCKET)
			.upload(path, pdfBlob, { contentType: "application/pdf" });
		expect(upErr).toBeNull();
		fixA.uploadedPaths.push(path);

		const { data: row, error: insErr } = await clientA
			.from("documents")
			.insert({
				entity_type: "expense",
				entity_id: expenseId,
				document_type: "receipt",
				mime_type: "application/pdf",
				file_path: path,
				storage_url: path,
				file_size: pdfBlob.size,
				title: "Expense receipt fixture",
				owner_user_id: ownerAId,
			})
			.select("id, entity_type, document_type")
			.single();
		if (row) fixA.documentIds.push(row.id);
		expect(insErr).toBeNull();
		expect(row?.entity_type).toBe("expense");
		expect(row?.document_type).toBe("receipt");

		// ownerB cannot read the row, by id or by the expense it belongs to.
		const { data: byB, error: bErr } = await clientB
			.from("documents")
			.select("id")
			.eq("entity_type", "expense")
			.eq("entity_id", expenseId);
		expect(bErr).toBeNull();
		expect(byB).toEqual([]);

		// ownerB cannot upload a file under ownerA's expense folder.
		const { error: bUpErr } = await clientB.storage
			.from(BUCKET)
			.upload(`expense/${expenseId}/${Date.now()}-b.pdf`, pdfBlob, {
				contentType: "application/pdf",
			});
		expect(bUpErr).not.toBeNull();

		// ownerA still reads its row.
		const { data: byA } = await clientA
			.from("documents")
			.select("id")
			.eq("entity_type", "expense")
			.eq("entity_id", expenseId);
		expect(byA ?? []).toHaveLength(1);
	});

	// Parameterize the path-guard tests across every entity type. A future
	// migration that accidentally drops the array_length or UUID regex on
	// just one branch should fail CI instead of silently allowing path
	// traversal on that branch.
	const entityBranches = [
		{ type: "property" as const, getId: (f: Fixture) => f.property?.id },
		{ type: "lease" as const, getId: (f: Fixture) => f.lease?.id },
		{ type: "tenant" as const, getId: (f: Fixture) => f.tenant?.id },
		{
			type: "maintenance_request" as const,
			getId: (f: Fixture) => f.maintenanceRequest?.id,
		},
		{ type: "inspection" as const, getId: (f: Fixture) => f.inspection?.id },
		{ type: "expense" as const, getId: (f: Fixture) => f.expense?.id },
	];

	for (const { type, getId } of entityBranches) {
		it(`${type}: rejects upload with off-convention path segments (3-segment)`, async () => {
			// `beforeAll` asserts fixtures; non-null unwrap is safe.
			const id = getId(fixA)!;
			const badPath = `${type}/${id}/sub/${Date.now()}-evil.pdf`;
			const pdf = new Blob(["%PDF-1.4\n%%EOF"], { type: "application/pdf" });
			const { error } = await clientA.storage
				.from(BUCKET)
				.upload(badPath, pdf, { contentType: "application/pdf" });
			expect(error).not.toBeNull();
		});

		it(`${type}: rejects upload with non-UUID entity_id segment`, async () => {
			const badPath = `${type}/not-a-uuid/${Date.now()}-evil.pdf`;
			const pdf = new Blob(["%PDF-1.4\n%%EOF"], { type: "application/pdf" });
			const { error } = await clientA.storage
				.from(BUCKET)
				.upload(badPath, pdf, { contentType: "application/pdf" });
			expect(error).not.toBeNull();
		});
	}
});
