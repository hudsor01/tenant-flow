/**
 * LogoCloud component test — Phase 9 CONS-13 regression pin.
 *
 * CONS-13's faded-Supabase-logo fix shipped in source already (PR #693 /
 * commit e86a82709, 2026-05-11): the per-logo wrapper class
 * `grayscale opacity-80 hover:grayscale-0 hover:opacity-100 transition-all`
 * was replaced with `opacity-90 hover:opacity-100 transition-opacity`. This
 * test locks all 4 Trusted Integrations logos at one shared opacity class
 * with no grayscale filter so a future edit can't silently re-fade one.
 * (DocuSeal was removed when the e-sign vendor was retired.)
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LogoCloud } from "#components/sections/logo-cloud";

describe("LogoCloud — CONS-13 consistent logo weight", () => {
	it("renders all 4 integration logos (coverage + headline pin)", () => {
		render(<LogoCloud />);
		for (const vendor of ["Stripe", "Supabase", "Vercel", "Resend"]) {
			expect(screen.getByRole("img", { name: vendor })).toBeInTheDocument();
		}
	});

	it("shows the logos alone, with no caption under them (owner, 2026-12-28)", () => {
		render(<LogoCloud />);
		for (const caption of ["Payments", "Database", "Hosting", "Email"]) {
			expect(screen.queryByText(caption)).not.toBeInTheDocument();
		}
	});

	it("draws Resend's wordmark from its own artwork, not from typed text", () => {
		render(<LogoCloud />);
		const logo = screen.getByRole("img", { name: "Resend" });
		expect(logo.querySelector("text")).toBeNull();
		expect(logo.querySelector("path")).not.toBeNull();
	});

	it("applies no grayscale filter to any logo wrapper (CONS-13)", () => {
		// Symptom pin: the pre-fix bug was a `grayscale` class on the wrapper.
		const { container } = render(<LogoCloud />);
		expect(container.innerHTML).not.toMatch(/grayscale/);
	});

	it("applies one shared opacity-90 class to every logo wrapper (CONS-13)", () => {
		const { container } = render(<LogoCloud />);
		// Exactly 4 logo wrappers carry the shared opacity-90 class. Scoped to
		// the `h-10` + `opacity-90` combination that uniquely identifies the
		// logo wrapper, so the count stays robust if an unrelated future
		// element (e.g. a BlurFade preset) introduces a bare `opacity-90`.
		expect(container.querySelectorAll(".h-10.opacity-90")).toHaveLength(4);
		// None carry the old faded value.
		expect(container.querySelectorAll(".opacity-80")).toHaveLength(0);
	});
});
