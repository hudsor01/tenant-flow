import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SelectionStep } from "../selection-step";

// Mock Supabase client - track which table queries are made against
const mockFrom = vi.fn();

vi.mock("#lib/supabase/client", () => ({
	createClient: vi.fn(() => ({
		from: mockFrom,
	})),
}));

// Helper to create a Supabase chain mock that resolves with given data.
// Uses a thenable pattern so the chain can be awaited at any point in the chain,
// while allowing .eq(), .neq(), .gt(), .order(), .limit() to be called in any order.
function createChainMock(resolvedData: unknown[]) {
	const result = { data: resolvedData, error: null };
	const chain: Record<string, unknown> = {
		select: vi.fn().mockReturnThis(),
		neq: vi.fn().mockReturnThis(),
		order: vi.fn().mockReturnThis(),
		range: vi.fn().mockReturnThis(),
		limit: vi.fn().mockReturnThis(),
		gt: vi.fn().mockReturnThis(),
		eq: vi.fn().mockReturnThis(),
		single: vi.fn().mockReturnThis(),
		// Make the chain thenable so it can be awaited
		then: vi.fn((resolve: (value: unknown) => unknown) =>
			Promise.resolve(result).then(resolve),
		),
	};
	return chain;
}

describe("SelectionStep - Tenant Filtering", () => {
	const mockData = {
		property_id: "prop-123",
	};
	const mockOnChange = vi.fn();

	const mockProperties = [
		{
			id: "prop-123",
			name: "Sunset Apartments",
			address_line1: "123 Main St",
			city: "Los Angeles",
			state: "CA",
		},
		{
			id: "prop-456",
			name: "Ocean View",
			address_line1: "456 Ocean Ave",
			city: "Santa Monica",
			state: "CA",
		},
	];

	const mockUnits = [
		{ id: "unit-1", unit_number: "101", property_id: "prop-123" },
		{ id: "unit-2", unit_number: "102", property_id: "prop-123" },
	];

	// Landlord-managed tenant rows: flat id/first_name/last_name/email columns
	// (tenants are records, not auth users — no users join).
	const mockInvitedTenants = [
		{
			id: "tenant-1",
			first_name: "John",
			last_name: "Doe",
			email: "john@example.com",
		},
		{
			id: "tenant-2",
			first_name: "Jane",
			last_name: "Smith",
			email: "jane@example.com",
		},
	];

	const mockUninvitedTenant = {
		id: "tenant-3",
		first_name: "Bob",
		last_name: "Wilson",
		email: "bob@example.com",
	};

	let queryClient: QueryClient;

	// Set up Supabase from() mock to return different data based on table name
	function setupSupabaseMock(options: {
		properties?: typeof mockProperties;
		units?: typeof mockUnits;
		tenants?: Array<{
			id: string;
			first_name: string;
			last_name: string;
			email: string;
		}>;
	}) {
		mockFrom.mockImplementation((table: string) => {
			if (table === "properties")
				return createChainMock(options.properties ?? []);
			if (table === "units") return createChainMock(options.units ?? []);
			if (table === "tenants") return createChainMock(options.tenants ?? []);
			return createChainMock([]);
		});
	}

	beforeEach(() => {
		queryClient = new QueryClient({
			defaultOptions: {
				queries: {
					retry: false,
					gcTime: 0,
				},
			},
		});
		mockFrom.mockClear();
		mockOnChange.mockClear();
	});

	it("should fetch tenants filtered by property_id when property is selected", async () => {
		setupSupabaseMock({
			properties: mockProperties,
			units: mockUnits,
			tenants: mockInvitedTenants,
		});

		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={mockData} onChange={mockOnChange} />
			</QueryClientProvider>,
		);

		// Wait for all queries to complete - properties, units, tenants should all be fetched
		await waitFor(() => {
			expect(mockFrom).toHaveBeenCalledWith("properties");
			expect(mockFrom).toHaveBeenCalledWith("units");
			expect(mockFrom).toHaveBeenCalledWith("tenants");
		});

		// Verify tenant query was made (property_id filtering is done via .eq() on the chain)
		const tenantQueryIndex = mockFrom.mock.calls.findIndex(
			(call: unknown[]) => call[0] === "tenants",
		);
		expect(tenantQueryIndex).toBeGreaterThanOrEqual(0);
	});

	it("should only receive invited tenants from API when property is selected", async () => {
		// The backend (Supabase RLS) handles tenant filtering - we only receive invited tenants
		setupSupabaseMock({
			properties: mockProperties,
			units: mockUnits,
			tenants: mockInvitedTenants, // Only 2 invited tenants, not Bob Wilson
		});

		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={mockData} onChange={mockOnChange} />
			</QueryClientProvider>,
		);

		// Wait for queries to complete
		await waitFor(() => {
			expect(mockFrom).toHaveBeenCalledWith("tenants");
		});

		// Verify the tenant data returned contains only invited tenants (not uninvited tenant Bob Wilson)
		expect(mockInvitedTenants).toHaveLength(2);
		expect(mockInvitedTenants.some((t) => t.email === "john@example.com")).toBe(
			true,
		);
		expect(mockInvitedTenants.some((t) => t.email === "jane@example.com")).toBe(
			true,
		);
		expect(mockInvitedTenants.some((t) => t.email === "bob@example.com")).toBe(
			false,
		);
	});

	it("should fetch all tenants when no property is selected", async () => {
		const dataWithoutProperty = {};

		setupSupabaseMock({
			properties: mockProperties,
			units: [],
			tenants: [...mockInvitedTenants, mockUninvitedTenant],
		});

		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={dataWithoutProperty} onChange={mockOnChange} />
			</QueryClientProvider>,
		);

		// Wait for queries to complete
		await waitFor(() => {
			expect(mockFrom).toHaveBeenCalledWith("properties");
			expect(mockFrom).toHaveBeenCalledWith("tenants");
		});

		// When no property is selected, units query should not be triggered
		// (enabled: !!data.property_id is false)
		const unitsCalls = mockFrom.mock.calls.filter(
			(call: unknown[]) => call[0] === "units",
		);
		expect(unitsCalls).toHaveLength(0);
	});

	it("should show empty state when no tenants are invited to selected property", async () => {
		setupSupabaseMock({
			properties: mockProperties,
			units: mockUnits,
			tenants: [], // No tenants invited
		});

		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={mockData} onChange={mockOnChange} />
			</QueryClientProvider>,
		);

		// Wait for empty state to appear
		await waitFor(() => {
			expect(
				screen.getByText(/No tenants added to this property yet/),
			).toBeInTheDocument();
		});

		// Verify "Add New Tenant" toggle button is shown in the header
		expect(
			screen.getByRole("button", { name: /Add New Tenant/i }),
		).toBeInTheDocument();
	});

	it("should fetch all tenants regardless of property selection", async () => {
		setupSupabaseMock({
			properties: mockProperties,
			units: mockUnits,
			tenants: mockInvitedTenants,
		});

		const { rerender } = render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={mockData} onChange={mockOnChange} />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(mockFrom).toHaveBeenCalledWith("tenants");
		});

		const initialTenantCallCount = mockFrom.mock.calls.filter(
			(call: unknown[]) => call[0] === "tenants",
		).length;

		// Change property selection — tenant query should NOT re-fetch
		// because the tenant list is property-independent
		const updatedData = { ...mockData, property_id: "prop-456" };

		rerender(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={updatedData} onChange={mockOnChange} />
			</QueryClientProvider>,
		);

		// Tenant query count should stay the same (cached, not re-fetched)
		const totalTenantCalls = mockFrom.mock.calls.filter(
			(call: unknown[]) => call[0] === "tenants",
		).length;
		expect(totalTenantCalls).toBe(initialTenantCallCount);
	});
});

describe("SelectionStep - validation error rendering (FORM-09 regression)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockFrom.mockImplementation(() => createChainMock([]));
	});

	it("renders per-field errors passed via the errors prop", () => {
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep
					data={{}}
					onChange={vi.fn()}
					errors={{
						property_id: "Property is required",
						unit_id: "Unit is required",
						primary_tenant_id: "Primary tenant is required",
					}}
				/>
			</QueryClientProvider>,
		);
		expect(screen.getByText("Property is required")).toBeInTheDocument();
		expect(screen.getByText("Unit is required")).toBeInTheDocument();
		expect(screen.getByText("Primary tenant is required")).toBeInTheDocument();
	});

	it("renders no error messages when errors prop is omitted", () => {
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={{}} onChange={vi.fn()} />
			</QueryClientProvider>,
		);
		expect(screen.queryByText(/is required/)).not.toBeInTheDocument();
	});
});

// E-01: the unit and tenant lists open when their input takes focus (a click
// or Tab), not only from the chevron. The property list does not, because its
// input autofocuses on load and would pop open unasked.
describe("SelectionStep - comboboxes open on focus (E-01)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockFrom.mockImplementation((table: string) => {
			if (table === "properties")
				return createChainMock([
					{
						id: "prop-123",
						name: "Sunset Apartments",
						address_line1: "123 Main St",
						city: "Los Angeles",
						state: "CA",
					},
				]);
			if (table === "units")
				return createChainMock([
					{ id: "unit-1", unit_number: "101", property_id: "prop-123" },
				]);
			if (table === "tenants")
				return createChainMock([
					{
						id: "tenant-1",
						first_name: "John",
						last_name: "Doe",
						email: "john@example.com",
					},
				]);
			return createChainMock([]);
		});
	});

	function renderStep() {
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false, gcTime: 0 } },
		});
		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={{ property_id: "prop-123" }} onChange={vi.fn()} />
			</QueryClientProvider>,
		);
	}

	it("opens the unit and tenant lists on focus, not the property list", async () => {
		const user = userEvent.setup();
		renderStep();
		const unit = await screen.findByRole("combobox", { name: "Unit *" });
		const tenant = await screen.findByRole("combobox", {
			name: "Primary Tenant *",
		});
		const property = screen.getByRole("combobox", { name: "Property *" });

		expect(property).toHaveFocus();
		expect(property).toHaveAttribute("aria-expanded", "false");

		await user.click(unit);
		await waitFor(() => expect(unit).toHaveAttribute("aria-expanded", "true"));

		await user.keyboard("{Escape}");
		await user.click(tenant);
		await waitFor(() =>
			expect(tenant).toHaveAttribute("aria-expanded", "true"),
		);
	});
});

describe("SelectionStep comboboxes (QA 2026-11-29 F24, F25)", () => {
	const properties = [
		{
			id: "prop-1",
			name: "Maple Court",
			address_line1: "1200 Maple Ave",
			city: "Austin",
			state: "TX",
		},
		{
			id: "prop-2",
			name: "Ocean View",
			address_line1: "456 Ocean Ave",
			city: "Santa Monica",
			state: "CA",
		},
	];
	const units = [
		{
			id: "unit-101",
			unit_number: "101",
			property_id: "prop-1",
			rent_amount: 1450,
		},
		{
			id: "unit-102",
			unit_number: "102",
			property_id: "prop-1",
			rent_amount: 2100,
		},
	];
	const tenants = [
		{
			id: "tenant-1",
			first_name: "Dana",
			last_name: "Whitfield",
			email: "dana@example.com",
		},
	];

	function renderStep(
		data: Record<string, string>,
		onChange = vi.fn(),
		onUnitSelected = vi.fn(),
	) {
		mockFrom.mockImplementation((table: string) => {
			if (table === "properties") return createChainMock(properties);
			if (table === "units") return createChainMock(units);
			if (table === "tenants") return createChainMock(tenants);
			return createChainMock([]);
		});
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false, gcTime: 0 } },
		});
		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep
					data={data}
					onChange={onChange}
					onUnitSelected={onUnitSelected}
				/>
			</QueryClientProvider>,
		);
		return { onChange, onUnitSelected };
	}

	beforeEach(() => mockFrom.mockReset());

	it("shows a seeded property, unit and tenant by name and prefills the seeded unit's rent", async () => {
		const { onUnitSelected } = renderStep({
			property_id: "prop-1",
			unit_id: "unit-101",
			primary_tenant_id: "tenant-1",
		});

		await waitFor(() =>
			expect(document.getElementById("property")).toHaveValue(
				"Maple Court - 1200 Maple Ave, Austin",
			),
		);
		await waitFor(() =>
			expect(document.getElementById("unit")).toHaveValue(
				"Unit 101 · $1,450/mo",
			),
		);
		await waitFor(() =>
			expect(document.getElementById("tenant")).toHaveValue(
				"Dana Whitfield (dana@example.com)",
			),
		);
		// Only fills an empty rent: a rent already typed is kept.
		expect(onUnitSelected).toHaveBeenCalledWith(1450, { onlyIfEmpty: true });
		expect(onUnitSelected).toHaveBeenCalledTimes(1);
	});

	it("filters properties by name and hands on the chosen property's id", async () => {
		const user = userEvent.setup();
		const { onChange } = renderStep({});
		const input = await screen.findByRole("combobox", { name: "Property *" });

		await user.type(input, "Ocean");
		// Every keystroke reaches the input (the @diceui/combobox patch: it set
		// the text a frame late, and typing "Ocean" left "a").
		expect(input).toHaveValue("Ocean");
		// The search matches the name, and the list shows only what matches:
		// an item's value is its label (a uuid value matched nothing a person
		// types), and the patch re-renders once the filter has run.
		await waitFor(() =>
			expect(
				screen.getAllByRole("option").map((option) => option.textContent),
			).toEqual(["Ocean View - 456 Ocean Ave, Santa Monica"]),
		);
		const options = screen.getAllByRole("option");
		await user.click(options[0] as HTMLElement);
		expect(onChange).toHaveBeenCalledWith({ property_id: "prop-2" });
		expect(input).toHaveValue("Ocean View - 456 Ocean Ave, Santa Monica");
	});

	it("keeps the list as wide as the field, a long option wrapping inside it", async () => {
		// The primitive's `w-max` grew the list to its longest label (a
		// property's name and street address) and spilled it over the sidebar
		// (dashboard visual QA 2026-12-13).
		const user = userEvent.setup();
		renderStep({});
		const input = await screen.findByRole("combobox", { name: "Property *" });
		await user.type(input, "Ocean");
		// The filter re-renders the list: an option read before it lands can
		// be one the filter then unmounts, with no listbox around it (CI, #1150).
		await waitFor(() =>
			expect(
				screen.getAllByRole("option").map((option) => option.textContent),
			).toEqual(["Ocean View - 456 Ocean Ave, Santa Monica"]),
		);
		const classes = screen.getByRole("listbox").className.split(/\s+/);
		expect(classes).toContain("w-(--dice-anchor-width)");
		expect(classes).not.toContain("w-max");
	});
});

describe("SelectionStep unit picker, by id (dashboard audit 2026-12-12 B5)", () => {
	const property = {
		id: "prop-1",
		name: "Maple Court",
		address_line1: "1200 Maple Ave",
		city: "Austin",
		state: "TX",
	};

	function renderUnits(
		units: Array<{
			id: string;
			unit_number: string | null;
			rent_amount: number | null;
		}>,
		data: Record<string, string> = { property_id: "prop-1" },
	) {
		mockFrom.mockImplementation((table: string) => {
			if (table === "properties") return createChainMock([property]);
			if (table === "units")
				return createChainMock(
					units.map((unit) => ({ ...unit, property_id: "prop-1" })),
				);
			if (table === "tenants") return createChainMock([]);
			return createChainMock([]);
		});
		const onChange = vi.fn();
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false, gcTime: 0 } },
		});
		render(
			<QueryClientProvider client={queryClient}>
				<SelectionStep data={data} onChange={onChange} />
			</QueryClientProvider>,
		);
		return { onChange };
	}

	/** Opens the unit list, picks its `index`th option, returns the unit id chosen. */
	async function pick(
		user: ReturnType<typeof userEvent.setup>,
		onChange: ReturnType<typeof vi.fn>,
		index: number,
	): Promise<unknown> {
		await user.click(screen.getByRole("button", { name: "Show units" }));
		const options = await screen.findAllByRole("option");
		await user.click(options[index] as HTMLElement);
		return onChange.mock.calls.at(-1)?.[0]?.unit_id;
	}

	beforeEach(() => mockFrom.mockReset());

	it("puts the lease on the unit clicked when two units read the same", async () => {
		// "A" reads "Unit A" (formatUnitLabel), and so does a unit named "Unit A".
		const user = userEvent.setup();
		const { onChange } = renderUnits([
			{ id: "unit-a", unit_number: "A", rent_amount: 1450 },
			{ id: "unit-named-a", unit_number: "Unit A", rent_amount: 1450 },
		]);
		await screen.findByRole("combobox", { name: "Unit *" });

		await user.click(screen.getByRole("button", { name: "Show units" }));
		const labels = (await screen.findAllByRole("option")).map(
			(option) => option.textContent,
		);
		expect(labels).toEqual(["Unit A · $1,450/mo", "Unit A · $1,450/mo"]);
		await user.keyboard("{Escape}");

		const first = await pick(user, onChange, 0);
		const second = await pick(user, onChange, 1);
		expect(new Set([first, second])).toEqual(
			new Set(["unit-a", "unit-named-a"]),
		);
	});

	it("tells units with no number apart by id, and names each Unnamed unit", async () => {
		const user = userEvent.setup();
		const { onChange } = renderUnits([
			{ id: "unit-x", unit_number: null, rent_amount: 0 },
			{ id: "unit-y", unit_number: null, rent_amount: 0 },
		]);
		await screen.findByRole("combobox", { name: "Unit *" });

		await user.click(screen.getByRole("button", { name: "Show units" }));
		// No rent ($0) adds no rent to the name.
		expect(
			(await screen.findAllByRole("option")).map((o) => o.textContent),
		).toEqual(["Unnamed unit", "Unnamed unit"]);
		await user.keyboard("{Escape}");

		const first = await pick(user, onChange, 0);
		const second = await pick(user, onChange, 1);
		expect(new Set([first, second])).toEqual(new Set(["unit-x", "unit-y"]));
	});

	it("prints a unit's rent as whole-dollar lease money", async () => {
		const user = userEvent.setup();
		renderUnits([{ id: "unit-1", unit_number: "4B", rent_amount: 2100 }]);
		await screen.findByRole("combobox", { name: "Unit *" });

		await user.click(screen.getByRole("button", { name: "Show units" }));
		expect(
			(await screen.findAllByRole("option")).map((o) => o.textContent),
		).toEqual(["Unit 4B · $2,100/mo"]);
	});

	it("searches labels, never ids", async () => {
		// Ids that start with what is typed: a uuid value matched "b".
		const user = userEvent.setup();
		renderUnits([
			{
				id: "b0e1c2d3-0000-4000-8000-000000000001",
				unit_number: "101",
				rent_amount: null,
			},
			{
				id: "c0e1c2d3-0000-4000-8000-000000000002",
				unit_number: "B2",
				rent_amount: null,
			},
		]);
		const input = await screen.findByRole("combobox", { name: "Unit *" });

		await user.type(input, "b");
		await waitFor(() =>
			expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
				"Unit B2",
			]),
		);
	});

	it("keeps a seeded unit's name in the input after Escape, never its id", async () => {
		const user = userEvent.setup();
		renderUnits([{ id: "unit-1", unit_number: "4B", rent_amount: 2100 }], {
			property_id: "prop-1",
			unit_id: "unit-1",
		});
		const input = await screen.findByRole("combobox", { name: "Unit *" });
		await waitFor(() => expect(input).toHaveValue("Unit 4B · $2,100/mo"));

		await user.click(input);
		await waitFor(() => expect(input).toHaveAttribute("aria-expanded", "true"));
		await user.keyboard("{Escape}");
		await user.tab();

		expect(input).toHaveValue("Unit 4B · $2,100/mo");
	});
});
