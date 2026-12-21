/**
 * Tests for StickyConversionCta.
 *
 * Pins the scroll-threshold reveal, localStorage dismissal TTL, and the
 * rendered CTA contract so a refactor doesn't accidentally make the CTA
 * always-visible or break the dismissal-persistence behavior.
 *
 * @vitest-environment jsdom
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
	default: ({
		children,
		href,
		...props
	}: {
		children: React.ReactNode;
		href: string;
		className?: string;
	}) => (
		<a href={href} {...props}>
			{children}
		</a>
	),
}));

vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));

import { StickyConversionCta } from "#components/marketing/sticky-conversion-cta";

function setScrollY(y: number) {
	Object.defineProperty(window, "scrollY", {
		configurable: true,
		writable: true,
		value: y,
	});
}

// Other test files (e.g. data-density.test.ts) stub `localStorage` via
// `vi.stubGlobal` and can leak the un-restored stub across parallel test
// workers. Re-establish a clean in-memory mock per test so the assertions
// below don't depend on whatever the shared jsdom realm currently has.
let mockStorage: Record<string, string>;

describe("StickyConversionCta", () => {
	beforeEach(() => {
		mockStorage = {};
		vi.stubGlobal("localStorage", {
			getItem: vi.fn((key: string) => mockStorage[key] ?? null),
			setItem: vi.fn((key: string, value: string) => {
				mockStorage[key] = value;
			}),
			removeItem: vi.fn((key: string) => {
				delete mockStorage[key];
			}),
			// Mutate in place — never reassign `mockStorage`, otherwise the
			// other vi.fn closures keep their pre-clear reference and the
			// stub silently desyncs.
			clear: vi.fn(() => {
				for (const k of Object.keys(mockStorage)) delete mockStorage[k];
			}),
		});
		setScrollY(0);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		document.cookie =
			"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
	});

	function revealBar() {
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		return screen.getByRole("complementary", { name: /call to action/i });
	}

	it("signed out: Start free and the no-card trial line", () => {
		render(<StickyConversionCta scrollThresholdPx={500} />);
		const bar = revealBar();
		expect(bar).toHaveTextContent(
			"14-day free trial. No credit card required.",
		);
		expect(screen.getByRole("link", { name: /Start free/ })).toHaveAttribute(
			"href",
			"/pricing",
		);
	});

	it("signed in: Choose a plan, the card line, and no no-card or trial claim", () => {
		document.cookie = "sb-test-project-auth-token=stub-token; path=/";
		render(<StickyConversionCta scrollThresholdPx={500} />);
		const bar = revealBar();
		expect(bar).toHaveTextContent("Checkout takes a card.");
		expect(screen.getByRole("link", { name: /Choose a plan/ })).toHaveAttribute(
			"href",
			"/pricing",
		);
		expect(bar.textContent).not.toMatch(
			/no credit card|no card|free trial|start free/i,
		);
	});

	it("is hidden before the scroll threshold", () => {
		render(<StickyConversionCta scrollThresholdPx={500} />);
		expect(
			screen.queryByRole("complementary", { name: /call to action/i }),
		).not.toBeInTheDocument();
	});

	it("reveals after scrolling past the threshold", () => {
		render(<StickyConversionCta scrollThresholdPx={500} />);
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		expect(
			screen.getByRole("complementary", { name: /call to action/i }),
		).toBeInTheDocument();
	});

	it("writes a dismissal timestamp to localStorage on close", () => {
		render(
			<StickyConversionCta scrollThresholdPx={500} storageKey="test-dismiss" />,
		);
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));
		const raw = window.localStorage.getItem("test-dismiss");
		expect(raw).not.toBeNull();
		expect(Number(raw)).toBeGreaterThan(0);
		expect(
			screen.queryByRole("complementary", { name: /call to action/i }),
		).not.toBeInTheDocument();
	});

	it("stays hidden when a fresh dismissal timestamp is in storage", () => {
		window.localStorage.setItem("test-dismiss", String(Date.now()));
		render(
			<StickyConversionCta scrollThresholdPx={100} storageKey="test-dismiss" />,
		);
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		expect(
			screen.queryByRole("complementary", { name: /call to action/i }),
		).not.toBeInTheDocument();
	});

	it("re-shows after the 24h dismissal TTL expires", () => {
		// 25 hours ago — past the 24h TTL.
		const stale = Date.now() - 25 * 60 * 60 * 1000;
		window.localStorage.setItem("test-dismiss", String(stale));
		render(
			<StickyConversionCta scrollThresholdPx={500} storageKey="test-dismiss" />,
		);
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		expect(
			screen.getByRole("complementary", { name: /call to action/i }),
		).toBeInTheDocument();
	});

	it("renders the primary CTA link with the given href + label", () => {
		render(
			<StickyConversionCta
				scrollThresholdPx={500}
				primaryHref="/pricing?utm_source=sticky"
				primaryLabel="Start the trial"
			/>,
		);
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		const link = screen.getByRole("link", { name: /Start the trial/i });
		expect(link).toHaveAttribute("href", "/pricing?utm_source=sticky");
	});

	it("renders the optional secondary CTA when both href and label are provided", () => {
		render(
			<StickyConversionCta
				scrollThresholdPx={500}
				secondaryHref="#comparison"
				secondaryLabel="See comparison"
			/>,
		);
		act(() => {
			setScrollY(800);
			window.dispatchEvent(new Event("scroll"));
		});
		expect(
			screen.getByRole("link", { name: /See comparison/i }),
		).toHaveAttribute("href", "#comparison");
	});
});
