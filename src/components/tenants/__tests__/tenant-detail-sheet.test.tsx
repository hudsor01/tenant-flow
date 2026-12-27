/**
 * The tenants list's side panel leads to the tenant's full page (where the
 * communication history is) and shows no figure the app does not know.
 *
 * @vitest-environment jsdom
 */

import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import { TenantDetailSheet } from "../tenant-detail-sheet";

describe("TenantDetailSheet", () => {
	it("links to the full profile and claims no payment or identity status", () => {
		render(
			<TenantDetailSheet
				tenant={{
					id: "t1",
					fullName: "Ada Lovelace",
					email: "ada@example.com",
					createdAt: "2026-12-01T12:00:00Z",
					updatedAt: "2026-12-02T12:00:00Z",
				}}
				isOpen
				onOpenChange={vi.fn()}
				onEdit={vi.fn()}
				onContact={vi.fn()}
				onViewLease={vi.fn()}
			/>,
		);
		expect(screen.getByRole("link", { name: "Full profile" })).toHaveAttribute(
			"href",
			"/tenants/t1",
		);
		expect(screen.getByText("Dec 1, 2026")).toBeInTheDocument();
		expect(screen.queryByText("Total paid")).not.toBeInTheDocument();
		expect(screen.queryByText("Identity")).not.toBeInTheDocument();
	});
});
