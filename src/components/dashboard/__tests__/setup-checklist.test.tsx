/**
 * The setup checklist (dashboard audit 2026-12-12): the four steps to a first
 * lease, in the order a portfolio is built, each done once it has a record,
 * and the first open one the single "next" link.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	isSetupComplete,
	SetupChecklist,
	type SetupProgress,
} from "../setup-checklist";

const NONE: SetupProgress = { properties: 0, units: 0, tenants: 0, leases: 0 };
const ALL: SetupProgress = { properties: 1, units: 4, tenants: 3, leases: 2 };

describe("isSetupComplete", () => {
	it("is true only when every step has at least one record", () => {
		expect(isSetupComplete(ALL)).toBe(true);
		expect(isSetupComplete(NONE)).toBe(false);
	});

	it.each(["properties", "units", "tenants", "leases"] as const)(
		"is false while %s is zero",
		(key) => {
			expect(isSetupComplete({ ...ALL, [key]: 0 })).toBe(false);
		},
	);
});

describe("SetupChecklist", () => {
	const links = () =>
		within(screen.getByRole("list", { name: "Setup steps" })).getAllByRole(
			"link",
		);

	it("lists the four steps in build order, each linking to its form", () => {
		render(<SetupChecklist progress={NONE} />);

		expect(links().map((link) => link.getAttribute("href"))).toEqual([
			"/properties/new",
			"/units/new",
			"/tenants/new",
			"/leases/new",
		]);
	});

	it("marks only the first open step as next, even when a later one is done", () => {
		render(
			<SetupChecklist
				progress={{ properties: 1, units: 0, tenants: 2, leases: 0 }}
			/>,
		);

		expect(links().map((link) => link.getAttribute("aria-current"))).toEqual([
			null,
			"step",
			null,
			null,
		]);
	});

	it("tells a screen reader which steps are done", () => {
		render(
			<SetupChecklist
				progress={{ properties: 1, units: 0, tenants: 2, leases: 0 }}
			/>,
		);

		const [property, units, tenant, lease] = links();
		expect(property).toHaveTextContent("(step 1, done)");
		expect(units).toHaveTextContent("(step 2)");
		expect(units).not.toHaveTextContent("done");
		expect(tenant).toHaveTextContent("(step 3, done)");
		expect(lease).not.toHaveTextContent("done");
	});

	it("has no next step once every step is done", () => {
		render(<SetupChecklist progress={ALL} />);

		for (const link of links()) {
			expect(link).not.toHaveAttribute("aria-current");
			expect(link).toHaveTextContent("done");
		}
	});
});
