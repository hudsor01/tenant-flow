/**
 * A deleted tenant's page says it was deleted (dashboard audit S12,
 * 2026-12-13): the soft-deleted row ('inactive') still loads, so the page
 * rendered as if nothing happened.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { tenant } = vi.hoisted(() => ({
	tenant: { status: "active" as string },
}));

vi.mock("#hooks/use-is-client", () => ({ useIsClient: () => true }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useSuspenseQuery: () => ({
		data: {
			id: "tenant-1",
			name: "Jane Doe",
			email: "jane@example.com",
			status: tenant.status,
			currentLease: null,
		},
	}),
}));

vi.mock("#hooks/api/use-tenant-mutations", () => ({
	useMarkTenantAsMovedOutMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
}));

vi.mock("#components/documents/documents-section", () => ({
	DocumentsSection: () => null,
}));

vi.mock("#components/tenants/communications-section", () => ({
	CommunicationsSection: () => null,
}));

import { TenantDetails } from "../tenant-details.client";

describe("a tenant's page", () => {
	it("says a deleted tenant was deleted, with the way back", () => {
		tenant.status = "inactive";
		render(<TenantDetails id="tenant-1" />);

		expect(screen.getByText("This tenant was deleted")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Back to Tenants" }),
		).toHaveAttribute("href", "/tenants");
		expect(screen.queryByRole("heading", { name: "Jane Doe" })).toBeNull();
	});

	it("shows a live tenant as itself", () => {
		tenant.status = "active";
		render(<TenantDetails id="tenant-1" />);

		expect(
			screen.getByRole("heading", { name: "Jane Doe" }),
		).toBeInTheDocument();
		expect(screen.queryByTestId("deleted-record")).toBeNull();
	});
});
