/**
 * @vitest-environment jsdom
 * QA 2026-11-29 F41: the vendors page drew its own icon and a smaller title
 * than the other list pages, and showed its search and trade filter over an
 * empty list. The header is the list pages' typography-h1 header, and with no
 * vendor the page shows the Empty state and its Add Vendor action alone.
 */
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import type { Vendor } from "#types/domain";
import { VendorsPageClient } from "../vendors-page.client";

const { vendorsResult } = vi.hoisted(() => ({
	vendorsResult: {
		current: { data: undefined, isLoading: false } as {
			data: { data: Vendor[]; total: number } | undefined;
			isLoading: boolean;
		},
	},
}));

vi.mock("#hooks/api/use-vendor", () => ({
	useVendors: () => vendorsResult.current,
	useDeleteVendorMutation: () => ({ mutate: vi.fn() }),
}));

vi.mock("#components/maintenance/vendor-form-dialog", () => ({
	VendorFormDialog: ({ vendor }: { vendor?: Vendor }) => (
		<button type="button">{vendor ? "Edit" : "Add Vendor"}</button>
	),
}));

const ACE = {
	id: "v1",
	name: "Ace Plumbing",
	trade: "plumbing",
	email: null,
	phone: null,
	hourly_rate: null,
	notes: null,
} as Vendor;

beforeEach(() => {
	vendorsResult.current = { data: undefined, isLoading: false };
});

describe("the vendors page", () => {
	it("has the list pages' header", () => {
		vendorsResult.current = {
			data: { data: [ACE], total: 1 },
			isLoading: false,
		};
		render(<VendorsPageClient />);
		const title = screen.getByRole("heading", { level: 1, name: "Vendors" });
		expect(title).toHaveClass("typography-h1");
		expect(
			screen.getByText("Manage your contractors and vendors"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("textbox", { name: "Search vendors" }),
		).toBeInTheDocument();
	});

	it("shows the Empty state and its action alone with no vendor", () => {
		vendorsResult.current = {
			data: { data: [], total: 0 },
			isLoading: false,
		};
		render(<VendorsPageClient />);
		expect(
			screen.getByRole("heading", { level: 1, name: "Vendors" }),
		).toBeInTheDocument();
		expect(screen.getByText("No vendors yet")).toBeInTheDocument();
		expect(screen.getAllByRole("button", { name: "Add Vendor" })).toHaveLength(
			1,
		);
		expect(
			screen.queryByRole("textbox", { name: "Search vendors" }),
		).toBeNull();
		expect(screen.queryByRole("combobox")).toBeNull();
	});
});
