/**
 * QA 2026-11-29 F14: the lease agreement preview rendered the agreement's own
 * h1 inside the page, so /documents/lease-template had two h1 elements.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PreviewPanel } from "../preview-panel";

describe("PreviewPanel", () => {
	it("moves each agreement heading down one level", () => {
		render(
			<PreviewPanel html="<h1>Residential Lease Agreement</h1><h2>Rent</h2><p>Due monthly.</p>" />,
		);
		expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
		expect(
			screen.getByRole("heading", {
				level: 2,
				name: "Residential Lease Agreement",
			}),
		).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { level: 3, name: "Rent" }),
		).toBeInTheDocument();
	});

	it("keeps attributes and leaves h6 and other tags alone", () => {
		const { container } = render(
			<PreviewPanel html='<h1 class="t">A</h1><h6>B</h6><p>C</p>' />,
		);
		const preview = container.querySelector(".prose");
		expect(preview?.innerHTML).toBe('<h2 class="t">A</h2><h6>B</h6><p>C</p>');
	});
});
