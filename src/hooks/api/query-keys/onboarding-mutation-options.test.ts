/**
 * The setup wizard's tenant step: the tenant, an active month-to-month lease,
 * its ledger and this month's receipt, in that order. A failure before the
 * lease throws; one after it is reported, never thrown.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	createTenant: vi.fn(),
	updateTenant: vi.fn(),
	startTracking: vi.fn(),
	recordReceipt: vi.fn(),
	fetchLedgerEntries: vi.fn(),
	rpc: vi.fn(),
}));

vi.mock("./tenant-mutation-options", () => ({
	createTenant: mocks.createTenant,
	updateTenant: mocks.updateTenant,
}));
vi.mock("./rent-ledger-mutation-options", () => ({
	startTracking: mocks.startTracking,
	recordReceipt: mocks.recordReceipt,
}));
vi.mock("./rent-ledger-keys", () => ({
	fetchLedgerEntries: mocks.fetchLedgerEntries,
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: (error: { message: string }) => {
		throw new Error(error.message);
	},
}));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }),
}));

import {
	monthRentDueDate,
	type OnboardingTenancyInput,
	onboardingMutations,
} from "./onboarding-mutation-options";

const INPUT: OnboardingTenancyInput = {
	unitId: "unit-1",
	tenant: { firstName: "Ana", lastName: "Diaz", email: "ana@example.com" },
	startDate: "2026-03-01",
	rentAmount: 1500,
	paymentDay: 1,
	today: "2026-12-22",
	payment: { receivedDate: "2026-12-02", method: "Zelle" },
	progress: {},
};

function save(overrides: Partial<OnboardingTenancyInput> = {}) {
	const { mutationFn } = onboardingMutations.recordTenancy();
	if (!mutationFn) throw new Error("no mutationFn");
	return mutationFn(
		{ ...INPUT, progress: {}, ...overrides },
		{ client: new QueryClient(), meta: undefined },
	);
}

beforeEach(() => {
	mocks.createTenant.mockReset().mockResolvedValue({ id: "tenant-1" });
	mocks.updateTenant.mockReset().mockResolvedValue({ id: "tenant-1" });
	mocks.startTracking.mockReset().mockResolvedValue(undefined);
	mocks.recordReceipt.mockReset().mockResolvedValue(undefined);
	mocks.fetchLedgerEntries.mockReset().mockResolvedValue([
		{
			id: "charge-1",
			kind: "charge",
			type: "rent",
			amount: 1500,
			entryDate: "2026-12-01",
			dueDate: "2026-12-01",
			receiptsSum: 0,
			reversesId: null,
		},
	]);
	mocks.rpc.mockReset().mockResolvedValue({ data: "lease-1", error: null });
});

describe("recordTenancy", () => {
	it("saves the tenant, an active lease, its ledger and the receipt", async () => {
		await expect(save()).resolves.toEqual({
			leaseId: "lease-1",
			tracked: true,
			paid: true,
		});
		expect(mocks.createTenant).toHaveBeenCalledWith({
			first_name: "Ana",
			last_name: "Diaz",
			name: "Ana Diaz",
			email: "ana@example.com",
		});
		expect(mocks.rpc).toHaveBeenCalledWith("bulk_import_create_lease", {
			p_unit_id: "unit-1",
			p_primary_tenant_id: "tenant-1",
			p_start_date: "2026-03-01",
			p_end_date: null,
			p_rent_amount: 1500,
			p_security_deposit: 0,
			p_payment_day: 1,
			p_lease_status: "active",
			p_grace_period_days: 3,
		});
		expect(mocks.startTracking).toHaveBeenCalledWith({
			leaseId: "lease-1",
			startDate: "2026-12-01",
			openingBalance: 0,
		});
		expect(mocks.recordReceipt).toHaveBeenCalledWith({
			leaseId: "lease-1",
			chargeId: "charge-1",
			amount: 1500,
			receivedDate: "2026-12-02",
			method: "Zelle",
		});
	});

	it("records no receipt when the rent has not been received", async () => {
		await expect(save({ payment: null })).resolves.toMatchObject({
			tracked: true,
			paid: null,
		});
		expect(mocks.recordReceipt).not.toHaveBeenCalled();
	});

	it("reuses the tenant, with its corrections, after the lease failed", async () => {
		const progress = {};
		mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "no" } });
		await expect(save({ progress })).rejects.toMatchObject({ message: "no" });
		expect(mocks.startTracking).not.toHaveBeenCalled();

		await save({
			progress,
			tenant: { firstName: "Anna", lastName: "Diaz", email: "a@example.com" },
		});
		expect(mocks.createTenant).toHaveBeenCalledTimes(1);
		expect(mocks.updateTenant).toHaveBeenCalledWith({
			id: "tenant-1",
			data: {
				first_name: "Anna",
				last_name: "Diaz",
				name: "Anna Diaz",
				email: "a@example.com",
			},
		});
	});

	it("reports a ledger that did not start, without a receipt", async () => {
		mocks.startTracking.mockRejectedValue(new Error("down"));
		await expect(save()).resolves.toEqual({
			leaseId: "lease-1",
			tracked: false,
			paid: false,
		});
		expect(mocks.recordReceipt).not.toHaveBeenCalled();
	});

	it("reports a receipt that was not recorded", async () => {
		mocks.recordReceipt.mockRejectedValue(new Error("down"));
		await expect(save()).resolves.toMatchObject({ tracked: true, paid: false });
	});
});

describe("the ledger's dates", () => {
	it("starts on a lease start later than the first of this month", async () => {
		await save({ startDate: "2026-12-10" });
		expect(mocks.startTracking).toHaveBeenCalledWith(
			expect.objectContaining({ startDate: "2026-12-10" }),
		);
	});

	it("has this month's rent due unless the lease began after it", () => {
		expect(monthRentDueDate("2026-03-01", 1, "2026-12-22")).toBe("2026-12-01");
		expect(monthRentDueDate("2026-12-01", 1, "2026-12-22")).toBe("2026-12-01");
		expect(monthRentDueDate("2026-12-02", 1, "2026-12-22")).toBeNull();
		// A day the month does not have is its last day.
		expect(monthRentDueDate("2026-01-01", 31, "2027-02-10")).toBe("2027-02-28");
	});
});
