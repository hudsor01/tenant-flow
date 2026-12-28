/**
 * The turnover checklist (phase 72), over a faked Supabase client: what each
 * step says, what it sends, and that nothing waits on anything else.
 */

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { render } from "#test/utils/test-render";

const { fromMock, rpcMock } = vi.hoisted(() => ({
	fromMock: vi.fn(),
	rpcMock: vi.fn(),
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: fromMock, rpc: rpcMock }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("#components/deposits/deposit-card", () => ({
	DepositCard: () => <p>Deposit card</p>,
}));

import { UnitTurnover } from "../unit-turnover.client";

const LEASE_ID = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";
const PROPERTY_ID = "d4e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const KITCHEN = "f6e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const HALL = "a6e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const BATH = "b6e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";

const room = (id: string, name: string, extra: object = {}) => ({
	id,
	room_name: name,
	room_type: "other",
	condition_rating: "damaged",
	notes: null,
	created_at: "2026-12-02",
	maintenance_requests: [] as object[],
	...extra,
});
const ROOMS = [
	room(KITCHEN, "Kitchen", { notes: "Cracked counter" }),
	room(HALL, "Hall", { condition_rating: "fair" }),
	room(BATH, "Bath", {
		maintenance_requests: [{ id: "req-1", status: "in_progress" }],
	}),
];
const STARTED = { started_at: "2026-12-01T18:00:00Z", ready_at: null };

function show({
	status = "expired",
	turnover = STARTED as object | null,
	rooms = ROOMS as object[] | null,
	entries = [] as object[],
	unitStatus = "maintenance",
} = {}) {
	const requests = createQueryChain({ data: null });
	const lease = {
		id: LEASE_ID,
		lease_status: status,
		unit_id: "unit-1",
		primary_tenant_id: "tenant-1",
		security_deposit: 1000,
		tenants: {
			id: "tenant-1",
			name: "Example Person",
			first_name: "Example",
			last_name: "Person",
			email: "p@example.com",
		},
		units: {
			id: "unit-1",
			unit_number: "4B",
			bedrooms: 1,
			bathrooms: 1,
			square_feet: 500,
			property_id: PROPERTY_ID,
			properties: {
				name: "Example House",
				address_line1: "1 Example St",
				city: "Testville",
				state: "TX",
			},
			status: unitStatus,
		},
		unit_turnovers: turnover,
		inspections: rooms
			? [
					{
						id: "insp-1",
						status: "completed",
						inspection_type: "move_out",
						inspection_rooms: rooms,
					},
				]
			: [],
		deposit_settlements: null,
	};
	fromMock.mockImplementation((table: string) => {
		if (table === "leases") return createQueryChain({ data: lease });
		if (table === "maintenance_requests") return requests;
		if (table === "deposit_entries") return createQueryChain({ data: entries });
		if (table === "inspection_rooms") return createQueryChain({ data: rooms });
		if (table === "expenses") return createQueryChain({ data: [] });
		throw new Error(`unexpected table ${table}`);
	});
	rpcMock.mockResolvedValue({ data: null, error: null });
	render(<UnitTurnover leaseId={LEASE_ID} />);
	return requests;
}

describe("UnitTurnover", () => {
	beforeEach(() => vi.clearAllMocks());

	it("explains itself, then starts", async () => {
		show({ turnover: null });
		await userEvent.click(
			await screen.findByRole("button", { name: "Start Turnover" }),
		);
		expect(rpcMock).toHaveBeenCalledWith("start_unit_turnover", {
			p_lease_id: LEASE_ID,
		});
		expect(screen.queryByText("Move-out inspection")).toBeNull();
	});

	it("offers no turnover on a draft lease", async () => {
		show({ status: "draft", turnover: null });
		await screen.findByText(/once a tenant has a lease to move out of/);
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("adds a repair for each ticked room, with the room's own notes", async () => {
		const requests = show();
		expect(
			await screen.findByRole("checkbox", { name: "Kitchen" }),
		).toBeChecked();
		expect(screen.getByRole("checkbox", { name: "Hall" })).not.toBeChecked();
		// A room with a repair is not offered again.
		expect(screen.queryByRole("checkbox", { name: "Bath" })).toBeNull();
		expect(
			screen.getByRole("link", { name: "Repair: In Progress, Bath" }),
		).toHaveAttribute("href", "/maintenance/req-1");

		await userEvent.click(screen.getByRole("checkbox", { name: "Hall" }));
		await userEvent.click(
			screen.getByRole("button", { name: "Add 2 repairs" }),
		);
		const shared = {
			owner_user_id: "owner-1",
			unit_id: "unit-1",
			tenant_id: "tenant-1",
		};
		await waitFor(() =>
			expect(requests.insert).toHaveBeenCalledWith([
				{
					...shared,
					inspection_room_id: KITCHEN,
					title: "Kitchen: repair after move-out",
					description: "Cracked counter",
					priority: "high",
				},
				{
					...shared,
					inspection_room_id: HALL,
					title: "Hall: repair after move-out",
					description: "Rated fair in the move-out inspection.",
					priority: "normal",
				},
			]),
		);
	});

	it("has nothing to add with every room unticked", async () => {
		show();
		await userEvent.click(
			await screen.findByRole("checkbox", { name: "Kitchen" }),
		);
		expect(screen.getByRole("button", { name: "Add repairs" })).toBeDisabled();
	});

	it("starts a deduction from a room while a deposit is held", async () => {
		show({
			entries: [
				{
					id: "e1",
					kind: "received",
					amount: "1000.00",
					entry_date: "2026-01-01",
					held_where: null,
					reason: null,
					description: null,
					reverses_id: null,
					inspection_rooms: null,
					expenses: null,
				},
			],
		});
		await userEvent.click(
			await screen.findByRole("button", { name: "Deduct for Kitchen" }),
		);
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByLabelText("Description")).toHaveValue(
			"Cracked counter",
		);
		expect(
			await within(dialog).findByRole("combobox", { name: /inspection room/ }),
		).toHaveTextContent("Kitchen");
	});

	it("offers no deduction with no deposit held", async () => {
		show();
		await screen.findByRole("checkbox", { name: "Kitchen" });
		expect(screen.queryByRole("button", { name: /^Deduct/ })).toBeNull();
	});

	it("marks the unit ready with steps still open", async () => {
		show({ rooms: null });
		await screen.findByText(/4 steps still open. You can mark it ready anyway/);
		await userEvent.click(
			screen.getByRole("button", { name: "Mark unit ready" }),
		);
		expect(rpcMock).toHaveBeenCalledWith("finish_unit_turnover", {
			p_lease_id: LEASE_ID,
		});
	});

	it("offers the next lease or an application link once ready", async () => {
		show({
			turnover: { ...STARTED, ready_at: "2026-12-10T18:00:00Z" },
			unitStatus: "available",
		});
		expect(
			await screen.findByRole("link", { name: "Add new lease" }),
		).toHaveAttribute(
			"href",
			`/leases/new?property=${PROPERTY_ID}&unit=unit-1`,
		);
		expect(
			screen.getByRole("link", { name: "Get an application link" }),
		).toHaveAttribute("href", "/applications");
		expect(
			screen.queryByRole("button", { name: "Mark unit ready" }),
		).toBeNull();
		await userEvent.click(screen.getByRole("button", { name: "Reopen" }));
		expect(rpcMock).toHaveBeenCalledWith("start_unit_turnover", {
			p_lease_id: LEASE_ID,
		});
	});
});
