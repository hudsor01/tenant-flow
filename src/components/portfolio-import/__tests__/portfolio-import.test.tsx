/**
 * @vitest-environment jsdom
 *
 * The one-spreadsheet import (phase 75): what the owner sees is what is sent,
 * nothing is saved before they press the button, and a file that is refused
 * says why.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectAvailable } from "#test/utils/availability";
import { expectConsole } from "#test/utils/expect-console";
import { createTestQueryClient } from "#test/utils/test-render";
import { PortfolioImport } from "../portfolio-import";

const { rpc, from, toast, day } = vi.hoisted(() => ({
	rpc: vi.fn(),
	from: vi.fn(),
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
	day: { today: "2026-12-30" },
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc, from }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner" }),
}));
vi.mock("#hooks/use-local-today", () => ({ useLocalToday: () => day.today }));
vi.mock("sonner", () => ({ toast }));

let tables: Record<string, unknown[]> = {};
const TRIAL = {
	stripe_customer_id: null,
	trial_ends_at: null,
	subscription_status: "trialing",
	subscription_plan: null,
	subscription_current_period_end: null,
	subscription_cancel_at_period_end: false,
};

beforeEach(() => {
	vi.clearAllMocks();
	tables = {};
	day.today = "2026-12-30";
	from.mockImplementation((table: string) =>
		createQueryChain({
			data: table === "users" ? TRIAL : (tables[table] ?? []),
		}),
	);
	rpc.mockResolvedValue({
		data: { properties: 1, units: 2, tenants: 1, leases: 1 },
		error: null,
	});
});

const FILE = `Property,Address,City,State,Zip,Unit,Rent,Tenant,Lease Start
Oak Duplex,12 Oak St,Austin,TX,78701,A,1450,Jo Lee,3/1/2026
Oak Duplex,12 Oak St,Austin,TX,78701,B,1400,Vacant,`;

async function choose(text: string, name = "rentals.csv") {
	const { container } = render(
		<QueryClientProvider client={createTestQueryClient()}>
			<PortfolioImport />
		</QueryClientProvider>,
	);
	const input = container.querySelector<HTMLInputElement>('input[type="file"]');
	if (!input) throw new Error("no file input");
	await userEvent.upload(input, new File([text], name), { applyAccept: false });
}
const button = (name: string) => screen.getByRole("button", { name });

describe("PortfolioImport", () => {
	it("shows what it adds, saves nothing until asked, then sends just that", async () => {
		await choose(FILE);
		await screen.findByText(
			"This file adds 1 property, 2 units, 1 tenant and 1 lease. Nothing is saved yet.",
		);
		const cells = within(screen.getByRole("table"))
			.getAllByRole("row")
			.slice(1)
			.map((row) =>
				within(row)
					.getAllByRole("cell")
					.map((cell) => cell.textContent),
			);
		expect(cells).toEqual([
			["A", "$1,450.00", "Jo LeeFrom Mar 1, 2026, month to month"],
			["B", "$1,400.00", "No new lease"],
		]);
		expect(rpc).not.toHaveBeenCalled();

		await userEvent.click(button("Add to my account"));
		await screen.findByText("Added 1 property, 2 units, 1 tenant and 1 lease.");
		expect(rpc).toHaveBeenCalledExactlyOnceWith(
			"import_portfolio",
			expect.objectContaining({
				p_properties: [expect.objectContaining({ name: "Oak Duplex" })],
				p_leases: [
					expect.objectContaining({
						unit: 0,
						tenant: 0,
						start_date: "2026-03-01",
					}),
				],
				// Late in the month, so the next month's rent is the first.
				p_tracking_start: "2027-01-01",
			}),
		);
		expect(
			screen.getByRole("heading", {
				name: "Your spreadsheet is in TenantFlow",
			}),
		).toHaveFocus();
		expect(
			screen.getByRole("link", { name: "Open the rent roll" }),
		).toHaveAttribute("href", "/rent-roll");
	});

	it("starts with this month's rent early in the month, or not at all", async () => {
		day.today = "2026-12-03";
		await choose(FILE);
		const tracking = await screen.findByLabelText("Start tracking rent");
		expect(tracking).toHaveDisplayValue("With December's rent");
		await userEvent.selectOptions(tracking, "Not yet");
		await userEvent.click(button("Add to my account"));
		await waitFor(() => expect(rpc).toHaveBeenCalledOnce());
		expect(rpc.mock.calls[0]?.[1]).not.toHaveProperty("p_tracking_start");
	});

	it("lets the owner change a column, and shows the result", async () => {
		await choose(FILE);
		await userEvent.click(
			await screen.findByRole("button", { name: "Check columns" }),
		);
		await userEvent.selectOptions(
			screen.getByLabelText("Tenant's full name"),
			"Not in the file",
		);
		expect(
			screen.getByText(/adds 1 property and 2 units\. Nothing/),
		).toBeInTheDocument();
	});

	it("asks for the property column when it can't tell", async () => {
		await choose("aa,bb\n12 Oak St,100");
		await screen.findByText(
			"Tell us which column has the property's name or address.",
		);
		expect(screen.queryByText("Check what will be added")).toBeNull();
		await userEvent.selectOptions(
			screen.getByLabelText("Address"),
			"aa (12 Oak St)",
		);
		expect(screen.getByText("Check what will be added")).toBeInTheDocument();
		await userEvent.selectOptions(
			screen.getByLabelText("Address"),
			"Not in the file",
		);
		expect(screen.queryByText("Check what will be added")).toBeNull();
	});

	it("asks once for the place the file leaves out", async () => {
		await choose("Address,Unit,Rent\n12 Oak St,A,1450\n12 Oak St,B,1400");
		expect(await screen.findByText("2 rows will be left out")).toBeVisible();
		await userEvent.type(screen.getByLabelText("City"), "Austin");
		await userEvent.selectOptions(screen.getByLabelText("State"), "Texas");
		await userEvent.type(screen.getByLabelText("ZIP code"), "78701");
		expect(screen.getByText("12 Oak St, Austin, TX 78701")).toBeInTheDocument();
		expect(screen.queryByText(/will be left out/)).toBeNull();
		expect(screen.queryByLabelText("Lease start date")).toBeNull();
	});

	it("warns when the file is larger than the plan", async () => {
		const units = Array.from(
			{ length: 26 },
			(_, i) => `12 Oak St,Austin,TX,78701,${i},900`,
		);
		await choose(`Address,City,State,Zip,Unit,Rent\n${units.join("\n")}`);
		expect(
			await screen.findByText(
				/covers 10 properties and 25 units\. With this file you would have 1 and 26\./,
			),
		).toBeInTheDocument();
	});

	it("holds a Free owner's file to the Free plan, whatever plan ended before", async () => {
		from.mockImplementation((table: string) =>
			createQueryChain({
				data:
					table === "users"
						? {
								...TRIAL,
								subscription_status: "free",
								subscription_plan: "growth",
							}
						: [],
			}),
		);
		const units = [1, 2, 3, 4].map((n) => `12 Oak St,Austin,TX,78701,${n},900`);
		await choose(`Address,City,State,Zip,Unit,Rent\n${units.join("\n")}`);
		expect(
			await screen.findByText(
				/^Free covers 3 properties and 3 units\. With this file you would have 1 and 4\./,
			),
		).toBeInTheDocument();
	});

	it("doesn't count the units a deleted property left behind", async () => {
		tables = {
			properties: [],
			units: Array.from({ length: 25 }, (_, i) => ({
				id: `u${i}`,
				property_id: "deleted",
				unit_number: `${i}`,
				rent_amount: 900,
			})),
		};
		await choose(FILE);
		await screen.findByText(/^This file adds 1 property, 2 units/);
		// The plan is read after the file: give its warning the time to show.
		await waitFor(() => expect(from).toHaveBeenCalledWith("users"));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(screen.queryByText("This file is larger than your plan")).toBeNull();
	});

	it("offers nothing to save when the account has it all", async () => {
		tables = {
			properties: [
				{
					id: "p",
					name: "Oak",
					address_line1: "12 Oak St",
					postal_code: "78701",
				},
			],
			units: ["A", "B"].map((unit_number) => ({
				id: unit_number,
				property_id: "p",
				unit_number,
				rent_amount: 1,
			})),
			leases: [
				{
					id: "1",
					unit_id: "A",
					lease_status: "active",
					start_date: "2026-03-01",
					end_date: null,
					rent_amount: 1450,
					primary_tenant_id: null,
				},
			],
		};
		await choose(FILE);
		await screen.findByText(
			"Everything in this file is already in your account.",
		);
		expect(
			screen.queryByRole("button", { name: "Add to my account" }),
		).toBeNull();
	});

	it("keeps the preview when saving fails", async () => {
		expectConsole("error");
		rpc.mockResolvedValue({
			data: null,
			error: {
				code: "22023",
				message: "12 Oak St is already in your account.",
			},
		});
		await choose(FILE);
		await userEvent.click(
			await screen.findByRole("button", { name: "Add to my account" }),
		);
		await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
		expectAvailable(button("Add to my account"));
	});

	it.each([
		["a PDF", "%PDF", "rentals.pdf", /CSV or Excel/],
		["an empty sheet", "Property,Rent", "rentals.csv", /no rows/],
	])("refuses %s and says why", async (_what, text, name, message) => {
		await choose(text, name);
		expect(await screen.findByRole("alert")).toHaveTextContent(message);
	});

	it("doesn't open a file it can't check against the account", async () => {
		expectConsole("error");
		from.mockImplementation(() =>
			createQueryChain({ data: null, error: { code: "500", message: "down" } }),
		);
		await choose(FILE);
		expect(await screen.findByRole("alert")).toHaveTextContent(
			/couldn't check/,
		);
	});
});
