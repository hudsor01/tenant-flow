/**
 * A deleted property's page says it was deleted (dashboard audit S12,
 * 2026-12-13): the soft-deleted row ('inactive') still loads, so the page
 * rendered as if nothing happened.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { detail } = vi.hoisted(() => ({
	detail: { status: "active" as string },
}));

vi.mock("next/navigation", () => ({
	useParams: () => ({ id: "property-1" }),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: () => ({
		data: { id: "property-1", name: "Maple House", status: detail.status },
		isLoading: false,
		isError: false,
	}),
}));

vi.mock("../../property-details.client", () => ({
	PropertyDetails: () => <div data-testid="property-details" />,
}));

import PropertyDetailPage from "../page";

describe("a property's page", () => {
	it("says a deleted property was deleted, with the way back", () => {
		detail.status = "inactive";
		render(<PropertyDetailPage />);

		expect(screen.getByText("This property was deleted")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Back to Properties" }),
		).toHaveAttribute("href", "/properties");
		expect(screen.queryByTestId("property-details")).toBeNull();
	});

	it("shows a live property as itself", () => {
		detail.status = "active";
		render(<PropertyDetailPage />);

		expect(screen.getByTestId("property-details")).toBeInTheDocument();
		expect(screen.queryByTestId("deleted-record")).toBeNull();
	});
});
