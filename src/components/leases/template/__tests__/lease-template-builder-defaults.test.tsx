/**
 * @vitest-environment jsdom
 * The lease builder's sample terms (QA 2026-11-28 L-24, decision D16): a
 * 12-month lease from the first of next month, never the fixed 2024 lease,
 * at placeholder addresses rather than San Francisco streets.
 */
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "#components/ui/tooltip";
import { render } from "#test/utils/test-render";
import { LeaseTemplateBuilder } from "../lease-template-builder.client";

vi.mock("#lib/supabase/client", () => ({ createClient: vi.fn() }));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0)); // November 28, 2026
});

afterEach(() => {
	vi.useRealTimers();
});

function field(label: string): HTMLInputElement {
	const input = screen.getByLabelText(label);
	if (!(input instanceof HTMLInputElement)) {
		throw new Error(`${label} is not an input`);
	}
	return input;
}

describe("the lease builder's sample terms", () => {
	it("runs twelve months from the first of next month", () => {
		render(<LeaseTemplateBuilder />, { wrapper: TooltipProvider });
		expect(field("Lease start").value).toBe("2026-12-01");
		expect(field("Lease end").value).toBe("2027-11-30");
	});

	it("uses placeholder addresses in the default state", () => {
		render(<LeaseTemplateBuilder />, { wrapper: TooltipProvider });
		expect(field("Owner address").value).toBe(
			"456 Business Ave, Suite 400, Anytown, CA 90001",
		);
		expect(field("Premises address").value).toBe(
			"123 Main St, Anytown, CA 90001",
		);
		expect(document.body.textContent).not.toContain("San Francisco");
	});
});
