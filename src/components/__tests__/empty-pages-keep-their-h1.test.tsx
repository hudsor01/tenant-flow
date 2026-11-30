/**
 * QA 2026-11-29 F13: an empty list page used to replace its whole header with
 * the Empty block, leaving the page without an h1. The empty states that are
 * rendered as standalone components keep the page title here; the list pages
 * that inline theirs (tenants, leases, maintenance) assert it in their own
 * suites.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DashboardEmptyState } from "#app/(owner)/dashboard/components/dashboard-empty-state";
import { EmptyProperties } from "#components/properties/properties-filters";

describe("empty pages keep their h1", () => {
	it("properties", () => {
		render(<EmptyProperties />);
		expect(
			screen.getByRole("heading", { level: 1, name: "Properties" }),
		).toBeInTheDocument();
		expect(screen.getByText("No properties yet")).toBeInTheDocument();
	});

	it("dashboard", () => {
		render(<DashboardEmptyState />);
		expect(
			screen.getByRole("heading", { level: 1, name: "Dashboard" }),
		).toBeInTheDocument();
		expect(screen.getByText("Welcome to TenantFlow")).toBeInTheDocument();
	});
});
