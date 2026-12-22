/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	ConfirmEmailImagePanel,
	ConfirmEmailMobileLogo,
} from "#app/auth/confirm-email/confirm-email-states";

describe("the account pages draw the brand icon", () => {
	it.each([
		["the confirm-email side panel", ConfirmEmailImagePanel],
		["the confirm-email mobile header", ConfirmEmailMobileLogo],
	])("%s", (_name, Part) => {
		const { container } = render(<Part />);
		const tiles = container.querySelectorAll('[data-slot="auth-brand-mark"]');
		expect(tiles).toHaveLength(1);
		// Print drops the tile's blue, so the icon goes black there.
		expect(tiles[0]).toHaveClass("bg-brand", "text-white", "print:text-black");
		const mark = tiles[0]?.querySelector("svg");
		expect(mark).toHaveAttribute("aria-hidden", "true");
		expect(mark?.querySelectorAll("path")).toHaveLength(3);
	});

	it.each([
		["src/app/(auth)/login/page.tsx", ["panel", "form"]],
		["src/app/auth/update-password/page.tsx", ["panel", "inline"]],
	])("%s, in both places", (path, sizes) => {
		const source = readFileSync(resolve(process.cwd(), path), "utf8");
		expect(
			[...source.matchAll(/<AuthBrandMark size="(\w+)" \/>/g)].map(
				(match) => match[1],
			),
		).toEqual(sizes);
		// No hand-drawn or stock icon on a brand tile of its own.
		expect(source).not.toContain("<svg");
		expect(source).not.toMatch(
			/bg-primary[^"]*"\s*>\s*<[A-Z]\w+ className="size-/,
		);
	});
});
