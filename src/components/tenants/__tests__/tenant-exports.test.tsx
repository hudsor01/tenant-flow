/**
 * The tenants page Export controls download CSV (66.2-39 fix round 1, part F).
 * The quick-action Export had no handler and the selection bar's Export only
 * logged and cleared the selection; the "Message All" quick action, a bulk
 * email feature that does not exist, had no handler either and is gone. The
 * header's Export Tenants (a quick-action card until QA 2026-11-29 F45) writes
 * the tenants the search and status filter leave in the list, and is off when
 * they leave none (VD-62).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Papa from "papaparse";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTenantsStore } from "#stores/tenants-store";
import { expectAvailable } from "#test/utils/availability";
import type { TenantItem } from "#types/sections/tenants";
import { tenantBulkImportConfig } from "../bulk-import-config";
import {
	buildTenantsCsv,
	TENANTS_CSV_HEADER,
	tenantsCsvFilename,
} from "../tenants-csv";

const { handleMutationErrorMock, actionBar } = vi.hoisted(() => ({
	handleMutationErrorMock: vi.fn(),
	/** The props the selection bar last rendered with. */
	actionBar: { props: {} as Record<string, unknown> },
}));

vi.mock("../tenant-action-bar", () => ({
	TenantActionBar: (props: Record<string, unknown>) => {
		actionBar.props = props;
		return null;
	},
}));
vi.mock("../tenant-detail-sheet", () => ({ TenantDetailSheet: () => null }));
vi.mock("../tenant-grid", () => ({ TenantGrid: () => null }));
vi.mock("../tenant-stats", () => ({ TenantStats: () => null }));
vi.mock("../tenant-table", () => ({ TenantTable: () => null }));
vi.mock("../tenant-toolbar", () => ({ TenantToolbar: () => null }));
vi.mock("#components/bulk-import/bulk-import-dialog", () => ({
	BulkImportDialog: () => null,
}));
vi.mock("#lib/mutation-error-handler", () => ({
	handleMutationError: handleMutationErrorMock,
}));

const TENANTS: TenantItem[] = [
	{
		id: "t1",
		fullName: "Ada Lovelace",
		email: "ada@example.com",
		phone: "555-0100",
		currentProperty: "Maple Court",
		currentUnit: "2B",
		leaseStatus: "active",
		totalPaid: 0,
	},
	{
		id: "t2",
		fullName: "=Grace Hopper",
		email: "grace@example.com",
		totalPaid: 0,
	},
];

function parse(csv: string): string[][] {
	const result = Papa.parse<string[]>(csv, { newline: "\r\n" });
	expect(result.errors).toEqual([]);
	return result.data;
}

const createdBlobs: Blob[] = [];
const clickedDownloads: string[] = [];

async function renderTenants(tenants: TenantItem[] = TENANTS) {
	const { Tenants } = await import("../tenants");
	return render(
		<Tenants
			tenants={tenants}
			onViewTenant={vi.fn()}
			onEditTenant={vi.fn()}
			onContactTenant={vi.fn()}
			onViewLease={vi.fn()}
			onDeleteTenant={vi.fn()}
			onBulkDelete={vi.fn()}
		/>,
	);
}

beforeEach(() => {
	createdBlobs.length = 0;
	clickedDownloads.length = 0;
	actionBar.props = {};
	vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
		createdBlobs.push(blob as Blob);
		return "blob:tenants";
	});
	vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
	vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
		this: HTMLAnchorElement,
	) {
		clickedDownloads.push(this.download);
	});
});

afterEach(() => {
	// Unmount before resetting the store: this hook runs before the setup's
	// cleanup, and a reset under a mounted page re-renders it outside act().
	cleanup();
	useTenantsStore.getState().reset();
	handleMutationErrorMock.mockReset();
	vi.restoreAllMocks();
});

describe("buildTenantsCsv", () => {
	// Fix list 2026-12 UX-10: a phone as the table shows it. An owner who
	// rebuilds an import file from the export pastes that value in, so the
	// tenant import must take each one.
	it("writes phones as the table shows them, which the import accepts", () => {
		const [ada] = TENANTS;
		if (!ada) throw new Error("no tenant");
		const phones = ["9405550126", "+19405550126", "+44 20 7946 0958"];
		const cells = parse(
			buildTenantsCsv(phones.map((phone) => ({ ...ada, phone }))),
		)
			.slice(1)
			.map((row) => row[2] ?? "");
		expect(cells.slice(0, 2)).toEqual(["(940) 555-0126", "(940) 555-0126"]);

		const imported = tenantBulkImportConfig().parseAndValidate(
			Papa.unparse({
				fields: ["email", "first_name", "last_name", "phone"],
				data: cells
					.slice(0, 2)
					.map((phone) => ["ada@example.com", "Ada", "Lovelace", phone]),
			}),
		);
		expect(imported.rows.map((row) => row.errors)).toEqual([[], []]);
		expect(imported.rows.map((row) => row.parsed?.phone)).toEqual(
			cells.slice(0, 2),
		);
	});

	it("writes one row per tenant with the table's fields, formulas neutralized", () => {
		const rows = parse(buildTenantsCsv(TENANTS));
		expect(rows[0]).toEqual([...TENANTS_CSV_HEADER]);
		// No Move-In Date: nothing sets one on a tenant row, and neither the
		// table nor the grid shows one, so every cell was empty (cycle 2, F72,
		// OD-7).
		expect(rows[0]).toEqual([
			"Name",
			"Email",
			"Phone",
			"Property",
			"Unit",
			"Lease Status",
		]);
		expect(rows.slice(1)).toEqual([
			[
				"Ada Lovelace",
				"ada@example.com",
				"555-0100",
				"Maple Court",
				"2B",
				"Active",
			],
			["'=Grace Hopper", "grace@example.com", "", "", "", ""],
		]);
	});

	it("names the file by the local export date", () => {
		expect(tenantsCsvFilename(new Date(2026, 10, 1, 23, 30))).toBe(
			"tenantflow-tenants-2026-11-01.csv",
		);
	});
});

/** The emails of the rows the one downloaded CSV holds, in its order. */
async function downloadedEmails(): Promise<string[]> {
	expect(createdBlobs).toHaveLength(1);
	return parse((await createdBlobs[0]?.text()) ?? "")
		.slice(1)
		.map((r) => r[1] ?? "");
}

// A third tenant, pending signature, so each filter below leaves out a row
// the list holds (66.2-39 fix round 4, G34: with the default empty search and
// "all" filter the shown list is the whole list, so an export of every tenant
// passed too).
const ALAN: TenantItem = {
	id: "t3",
	fullName: "Alan Turing",
	email: "alan@example.com",
	leaseStatus: "pending_signature",
	totalPaid: 0,
};

describe("tenants page Export controls", () => {
	it("the quick action downloads the tenants the list shows", async () => {
		await renderTenants([...TENANTS, ALAN]);
		fireEvent.click(screen.getByRole("button", { name: /^Export/ }));
		expect(createdBlobs[0]?.type).toBe("text/csv;charset=utf-8");
		expect(clickedDownloads[0]).toMatch(
			/^tenantflow-tenants-\d{4}-\d{2}-\d{2}\.csv$/,
		);
		expect(await downloadedEmails()).toEqual([
			"ada@example.com",
			"grace@example.com",
			"alan@example.com",
		]);
	});

	it("the quick action downloads only the tenants the search shows", async () => {
		useTenantsStore.setState({ searchQuery: "lovelace" });
		await renderTenants([...TENANTS, ALAN]);
		fireEvent.click(screen.getByRole("button", { name: /^Export/ }));
		expect(await downloadedEmails()).toEqual(["ada@example.com"]);
	});

	it("the quick action downloads only the tenants the status filter shows", async () => {
		useTenantsStore.setState({ statusFilter: "pending_signature" });
		await renderTenants([...TENANTS, ALAN]);
		fireEvent.click(screen.getByRole("button", { name: /^Export/ }));
		expect(await downloadedEmails()).toEqual(["alan@example.com"]);
	});

	it("the quick action is off while the list shows no tenant", async () => {
		useTenantsStore.setState({ searchQuery: "nobody by this name" });
		await renderTenants([...TENANTS, ALAN]);
		const exportButton = screen.getByRole("button", { name: /^Export/ });
		expect(exportButton).toBeDisabled();
		fireEvent.click(exportButton);
		expect(createdBlobs).toHaveLength(0);
	});

	it("the quick action is on while the list shows a tenant", async () => {
		useTenantsStore.setState({ searchQuery: "lovelace" });
		await renderTenants([...TENANTS, ALAN]);
		expectAvailable(screen.getByRole("button", { name: /^Export/ }));
	});

	it("the selection bar's Export downloads only the selected tenants and keeps them selected", async () => {
		useTenantsStore.setState({ selectedIds: new Set(["t2"]) });
		await renderTenants();
		(actionBar.props.onExport as () => void)();
		expect(await downloadedEmails()).toEqual(["grace@example.com"]);
		expect([...useTenantsStore.getState().selectedIds]).toEqual(["t2"]);
	});

	it("reports a failed export through the sanitized handler", async () => {
		vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
			throw new Error("internal blob failure");
		});
		await renderTenants();
		fireEvent.click(screen.getByRole("button", { name: /^Export/ }));
		expect(handleMutationErrorMock).toHaveBeenCalledWith(
			expect.any(Error),
			"Export tenants",
			"Couldn't export the tenants. Please try again.",
		);
		expect(clickedDownloads).toHaveLength(0);
	});

	// QA 2026-11-29 F45: Export moved into the header beside Import Tenants;
	// the Analytics card the sidebar duplicates is gone.
	it("offers Export in the header and no duplicate Analytics card", async () => {
		await renderTenants();
		expect(screen.queryByRole("button", { name: /Message All/ })).toBeNull();
		expect(
			screen.getByRole("button", { name: "Export Tenants" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("link", { name: /^Analytics/ })).toBeNull();
	});
});
