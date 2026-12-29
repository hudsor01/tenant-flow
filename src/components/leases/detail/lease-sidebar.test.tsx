/**
 * LeaseSidebar tests
 *
 * DASH-11: the unit affordance links to the real per-unit route
 * `/units/[id]/edit` (relabeled "View Unit"), not the non-existent
 * `/properties/[id]/units/[unitId]` route that 404'd.
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import type { Lease } from "#types/core";
import { LeaseSidebar } from "./lease-sidebar";

vi.mock("next/link", () => ({
	default: ({ href, children }: { href: string; children: ReactNode }) => (
		<a href={href}>{children}</a>
	),
}));

vi.mock("#components/leases/lease-signature-status", () => ({
	LeaseSignatureStatus: () => null,
}));

const activeLease: Lease = {
	...DEFAULT_LEASE,
	id: "lease-1",
	lease_status: "active",
	unit_id: "unit-9",
	primary_tenant_id: "tenant-1",
};

describe("LeaseSidebar", () => {
	it("links 'View Unit' to /units/[id]/edit", () => {
		render(
			<LeaseSidebar
				lease={activeLease}
				unit={{ id: "unit-9", property_id: "prop-1", unit_number: "5" }}
			/>,
		);
		const link = screen.getByRole("link", { name: /view unit/i });
		expect(link).toHaveAttribute("href", "/units/unit-9/edit");
	});

	it("links a lease a tenant can move in on to a new inspection for it", () => {
		const { rerender } = render(
			<LeaseSidebar lease={activeLease} unit={null} />,
		);
		expect(
			screen.getByRole("link", { name: "Move-In Inspection" }),
		).toHaveAttribute("href", "/inspections/new?lease=lease-1");
		rerender(
			<LeaseSidebar
				lease={{ ...activeLease, lease_status: "terminated" }}
				unit={null}
			/>,
		);
		expect(
			screen.queryByRole("link", { name: "Move-In Inspection" }),
		).toBeNull();
	});

	it("links a lease a tenant can move out of to its turnover checklist", () => {
		const { rerender } = render(
			<LeaseSidebar lease={activeLease} unit={null} />,
		);
		expect(
			screen.getByRole("link", { name: "Turnover Checklist" }),
		).toHaveAttribute("href", "/leases/lease-1/turnover");
		rerender(
			<LeaseSidebar
				lease={{ ...activeLease, lease_status: "draft" }}
				unit={null}
			/>,
		);
		expect(
			screen.queryByRole("link", { name: "Turnover Checklist" }),
		).toBeNull();
	});
});
