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
		expect(tiles[0]).toHaveClass("bg-primary");
		const mark = tiles[0]?.querySelector("svg");
		expect(mark).toHaveAttribute("aria-hidden", "true");
		expect(mark?.querySelectorAll("path")).toHaveLength(3);
	});

	it("both reset-password headers", () => {
		const source = readFileSync(
			resolve(process.cwd(), "src/app/auth/update-password/page.tsx"),
			"utf8",
		);
		expect(source.match(/<AuthBrandMark size="(panel|inline)" \/>/g)).toEqual([
			'<AuthBrandMark size="panel" />',
			'<AuthBrandMark size="inline" />',
		]);
		expect(source).not.toContain("<svg");
	});
});
