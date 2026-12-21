/**
 * A deleted property's page says it was deleted (dashboard audit S12,
 * 2026-12-13): the soft-deleted row ('inactive') still loads, so the page
 * rendered as if nothing happened.
 *
 * The page asks for its own property (fix list 2026-12 UX-7). Next merges
 * useParams() over every parallel route, so with the Edit Unit modal open over
 * the page it returned the unit's id, and the page read "Property not found".
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { act, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { detail, asked } = vi.hoisted(() => ({
	detail: { status: "active" as string },
	asked: [] as unknown[],
}));

vi.mock("next/navigation", () => ({
	useParams: () => ({ id: "unit-9" }),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => {
		asked.push(queryKey.at(-1));
		return {
			data: { id: "property-1", name: "Maple House", status: detail.status },
			isLoading: false,
			isError: false,
		};
	},
}));

vi.mock("../../property-details.client", () => ({
	PropertyDetails: () => <div data-testid="property-details" />,
}));

import PropertyDetailPage from "../page";

async function renderPage() {
	await act(async () => {
		render(
			<Suspense fallback={null}>
				<PropertyDetailPage params={Promise.resolve({ id: "property-1" })} />
			</Suspense>,
		);
	});
}

describe("a property's page", () => {
	beforeEach(() => {
		asked.length = 0;
	});

	it("says a deleted property was deleted, with the way back", async () => {
		detail.status = "inactive";
		await renderPage();

		expect(screen.getByText("This property was deleted")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Back to Properties" }),
		).toHaveAttribute("href", "/properties");
		expect(screen.queryByTestId("property-details")).toBeNull();
	});

	it("shows a live property as itself", async () => {
		detail.status = "active";
		await renderPage();

		expect(screen.getByTestId("property-details")).toBeInTheDocument();
		expect(screen.queryByTestId("deleted-record")).toBeNull();
	});

	it("reads its own property while a modal over it holds a unit's id", async () => {
		detail.status = "active";
		await renderPage();

		expect(new Set(asked)).toEqual(new Set(["property-1"]));
	});

	it("no owner page takes its id from useParams, which a modal overwrites", () => {
		const files = execFileSync("git", ["ls-files", "--", "src/app/(owner)"], {
			encoding: "utf8",
		})
			.split("\n")
			.filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."));
		expect(files.length).toBeGreaterThan(50);
		expect(
			files.filter((file) =>
				/^import .*\buseParams\b/m.test(readFileSync(file, "utf8")),
			),
		).toEqual([]);
	});
});
