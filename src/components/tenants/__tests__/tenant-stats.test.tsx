/**
 * The tenant stat row's figures are neutral (QA 2026-11-29 F34): the Active
 * and Pending Signature figures were green and orange, so a 0 read as a
 * status. The status colour stays on each tile's icon.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TenantStats } from "../tenant-stats";

describe("TenantStats", () => {
	it("draws every figure, a zero included, in the neutral colour", () => {
		const { container } = render(
			<TenantStats
				totalTenants={0}
				activeTenants={0}
				pendingTenants={0}
				endedTenants={0}
			/>,
		);
		const values = container.querySelectorAll("[data-slot=stat-value]");
		expect(values).toHaveLength(4);
		for (const value of values) {
			expect(value.className).not.toMatch(
				/text-(success|warning|destructive|info|primary)(-text)?(\s|$)/,
			);
		}
	});
});
