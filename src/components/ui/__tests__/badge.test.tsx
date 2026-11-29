/**
 * Badge destructive variant: its text is the paired `destructive-foreground`
 * token, as on the Button destructive variant (D-29), never a named white,
 * so both themes take the token's value.
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "#components/ui/badge";

describe("Badge destructive variant", () => {
	it("pairs the destructive fill with the destructive-foreground token", () => {
		render(<Badge variant="destructive">Overdue</Badge>);
		const badge = screen.getByText("Overdue");
		expect(badge).toHaveClass("bg-destructive", "text-destructive-foreground");
		expect(
			[...badge.classList].filter((name) => /(^|:)text-white$/.test(name)),
		).toEqual([]);
	});
});

describe("Badge danger variant and pill radius (QA 2026-11-28 C-09, D9)", () => {
	it("draws danger as the soft destructive tint with its AA text companion", () => {
		render(<Badge variant="danger">Urgent</Badge>);
		const badge = screen.getByText("Urgent");
		expect(badge).toHaveClass(
			"bg-destructive/10",
			"text-destructive-text",
			"border-destructive/20",
		);
		expect(badge).not.toHaveClass("bg-destructive");
	});

	it.each(["default", "sm", "lg"] as const)(
		"draws the %s size as a pill",
		(size) => {
			render(<Badge size={size}>Chip</Badge>);
			const badge = screen.getByText("Chip");
			expect(badge).toHaveClass("rounded-full");
			expect(badge).not.toHaveClass("rounded-md");
		},
	);
});
