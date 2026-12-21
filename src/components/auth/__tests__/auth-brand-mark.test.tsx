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

function marks(container: HTMLElement): Element[] {
	return [...container.querySelectorAll("img")].filter((image) =>
		decodeURIComponent(image.getAttribute("src") ?? "").includes(
			"/brand/tenantflow-mark.png",
		),
	);
}

describe("the account pages draw the site's mark", () => {
	it.each([
		["the confirm-email side panel", ConfirmEmailImagePanel],
		["the confirm-email mobile header", ConfirmEmailMobileLogo],
	])("%s", (_name, Part) => {
		const { container } = render(<Part />);
		expect(marks(container)).toHaveLength(1);
		expect(marks(container)[0]).toHaveAttribute("alt", "");
		expect(container.querySelector("svg")).toBeNull();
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
