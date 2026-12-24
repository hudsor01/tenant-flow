/**
 * @vitest-environment jsdom
 * 66.5 D-10a, UI-15: the lease detail tabs live in `?tab=`.
 *
 * The rent roll's unit and Start tracking links, the rent_late notification's
 * action URL and the late-rent alert email's Open the ledger button all open
 * `/leases/{id}?tab=ledger`, so the page selects the tab the URL names (an
 * unknown one reads as Details), a click writes the tab back, and a page
 * opened on a non-default tab scrolls the tab list into view once, instantly,
 * so the ledger is not below the fold at 320px. A click never scrolls.
 *
 * nuqs is replaced by an in-memory URL so a write re-renders the page with
 * the new value, as the real adapter does.
 *
 * The scrolled list must clear the app header (66.5-24): the header is
 * sticky at the top of the viewport, and with no scroll margin Chrome parked
 * the tabs 0.4px above the viewport's top, under it. jsdom lays nothing out,
 * so the list's scroll-margin-top and the header's top and height are read
 * off the project's compiled utilities, from each element's own classes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { compileCandidates, parseCss } from "#test/utils/tailwind-engine";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import { LeaseDetails } from "../lease-details.client";

const mocks = vi.hoisted(() => {
	const url = new Map<string, string>();
	const listeners = new Set<() => void>();
	return {
		url,
		listeners,
		notify: () => {
			for (const listener of listeners) listener();
		},
		from: vi.fn(),
	};
});

vi.mock("nuqs", async () => {
	const actual = await vi.importActual<typeof import("nuqs")>("nuqs");
	const { useSyncExternalStore } =
		await vi.importActual<typeof import("react")>("react");
	type Parser = {
		parse: (value: string) => unknown;
		serialize?: (value: unknown) => string;
		defaultValue?: unknown;
	};
	const subscribe = (listener: () => void) => {
		mocks.listeners.add(listener);
		return () => mocks.listeners.delete(listener);
	};
	return {
		...actual,
		useQueryState: (key: string, parser: Parser) => {
			const raw = useSyncExternalStore(
				subscribe,
				() => mocks.url.get(key) ?? null,
			);
			const parsed = raw === null ? null : parser.parse(raw);
			const value = parsed ?? parser.defaultValue ?? null;
			const setValue = async (next: unknown) => {
				// nuqs clears a param set to its default (clearOnDefault).
				if (next === null || next === parser.defaultValue) {
					mocks.url.delete(key);
				} else {
					mocks.url.set(
						key,
						parser.serialize ? parser.serialize(next) : String(next),
					);
				}
				mocks.notify();
				return new URLSearchParams();
			};
			return [value, setValue];
		},
	};
});

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));
vi.mock("#hooks/api/use-lease-signature-mutations", () => ({
	useCancelSignatureRequestMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
}));
// Each panel by a marker, so a test reads which one is mounted.
vi.mock("#components/deposits/deposit-card", () => ({
	DepositCard: () => null,
}));
vi.mock("#components/ledger/ledger-tab", () => ({
	LedgerTab: () => <div data-testid="ledger-panel" />,
}));
vi.mock("../lease-timeline-tab", () => ({
	LeaseTimelineTab: () => <div data-testid="timeline-panel" />,
}));
vi.mock("../lease-terms-tab", () => ({
	LeaseTermsTab: () => <div data-testid="terms-panel" />,
}));
vi.mock("../lease-details-tab", () => ({
	LeaseDetailsTab: () => <div data-testid="details-panel" />,
}));
vi.mock("#components/documents/documents-section", () => ({
	DocumentsSection: () => null,
}));
vi.mock("#components/leases/send-for-signature-button", () => ({
	SendForSignatureButton: () => null,
}));
vi.mock("#components/leases/lease-signature-status", () => ({
	LeaseSignatureStatus: () => null,
}));
vi.mock("#components/leases/download-signed-lease-button", () => ({
	DownloadSignedLeaseButton: () => null,
}));
vi.mock("#components/leases/rent-increase-notice-dialog", () => ({
	RentIncreaseNoticeDialog: () => null,
}));
vi.mock("#components/leases/sign-lease-button", () => ({
	SignLeaseButton: () => null,
}));

const LEASE_ID = "00000000-0000-4000-8000-0000000000b1";

function answer() {
	mocks.from.mockImplementation((table: string) => {
		if (table === "leases") {
			return createQueryChain({
				data: {
					...DEFAULT_LEASE,
					id: LEASE_ID,
					tenants: {
						id: "tenant-1",
						name: null,
						first_name: "Sam",
						last_name: "Lee",
						email: "sam@example.com",
					},
					units: {
						id: "unit-1",
						unit_number: "4B",
						bedrooms: 2,
						bathrooms: 1,
						square_feet: 900,
						property_id: "property-1",
						properties: {
							name: "Maple Court",
							address_line1: "1 Maple Ave",
							city: "Austin",
							state: "TX",
						},
					},
				},
				error: null,
			});
		}
		return createQueryChain({ data: [], error: null, count: 0 });
	});
}

let scrollIntoView: ReturnType<typeof vi.spyOn>;

const ENGINE_TIMEOUT_MS = 60_000;
const ROOT_FONT_PX = 16;
/** The least gap between the header's bottom edge and the scrolled tabs. */
const MIN_HEADER_GAP_PX = 8;

/** The owner shell's sticky header, carrying the classes its source gives it. */
function appShellHeader(): HTMLElement {
	const source = readFileSync(
		join(process.cwd(), "src/components/shell/app-shell-header.tsx"),
		"utf8",
	);
	const headers = [...source.matchAll(/<header className="([^"]+)"/g)];
	expect(headers).toHaveLength(1);
	const header = document.createElement("header");
	header.className = headers[0]?.[1] ?? "";
	return header;
}

/**
 * The px `prop` the compiled utilities give `element` at every width: the
 * last unconditioned `@layer utilities` rule that matches it (utilities share
 * one specificity, so source order decides). A rule under a media query or a
 * variant is not read, so a value that holds only at some widths reads 0.
 */
async function utilityPx(element: Element, prop: string): Promise<number> {
	const root = parseCss(await compileCandidates([...element.classList]));
	let spacing: string | undefined;
	root.walkDecls("--spacing", (decl) => {
		spacing ??= decl.value;
	});
	let value: string | undefined;
	root.each((layer) => {
		if (
			layer.type !== "atrule" ||
			layer.name !== "layer" ||
			layer.params !== "utilities"
		) {
			return;
		}
		layer.each((rule) => {
			if (rule.type !== "rule" || !element.matches(rule.selector)) return;
			rule.walkDecls(prop, (decl) => {
				value = decl.value;
			});
		});
	});
	const px = (length: string): number => {
		if (length === "0") return 0;
		const unit = /^(-?[\d.]+)(px|rem)$/.exec(length);
		if (unit) return Number(unit[1]) * (unit[2] === "rem" ? ROOT_FONT_PX : 1);
		const step = /^calc\(var\(--spacing\) \* (-?[\d.]+)\)$/.exec(length);
		if (step && spacing !== undefined) return Number(step[1]) * px(spacing);
		throw new Error(`unread length for ${prop}: ${length}`);
	};
	return value === undefined ? 0 : px(value);
}

/** How far below the header's bottom edge a list scrolled to the top stops. */
async function gapBelowHeader(list: Element): Promise<number> {
	const header = appShellHeader();
	const covered =
		(await utilityPx(header, "top")) + (await utilityPx(header, "height"));
	return (await utilityPx(list, "scroll-margin-top")) - covered;
}

/** Renders the page and waits for the lease (the tab list) to load. */
/** The page with its tab list, one frame on: the deep-link scroll waits a frame. */
async function openPage({ strict = false } = {}) {
	const page = <LeaseDetails id={LEASE_ID} />;
	render(strict ? <StrictMode>{page}</StrictMode> : page);
	const tablist = await screen.findByRole("tablist");
	await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
	return tablist;
}

function selectedTab(): string | null {
	return (
		screen
			.getAllByRole("tab")
			.find((tab) => tab.getAttribute("aria-selected") === "true")
			?.textContent ?? null
	);
}

describe("the lease detail tabs (66.5 D-10a, UI-15)", () => {
	beforeEach(() => {
		mocks.url.clear();
		mocks.from.mockReset();
		answer();
		scrollIntoView = vi
			.spyOn(Element.prototype, "scrollIntoView")
			.mockImplementation(() => {});
	});

	afterEach(() => {
		scrollIntoView.mockRestore();
	});

	it("opens ?tab=ledger on the Ledger tab and scrolls the tab list into view once", async () => {
		mocks.url.set("tab", "ledger");
		const tablist = await openPage();
		expect(selectedTab()).toBe("Ledger");
		expect(screen.getByTestId("ledger-panel")).toBeInTheDocument();
		expect(screen.queryByTestId("details-panel")).toBeNull();
		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		// Instant: the page's html is scroll-behavior: smooth (UI-15).
		expect(scrollIntoView).toHaveBeenCalledWith({
			block: "start",
			behavior: "instant",
		});
		expect(scrollIntoView.mock.contexts[0]).toBe(tablist);
	});

	it(
		"stops the scrolled tab list clear of the sticky app header",
		async () => {
			mocks.url.set("tab", "ledger");
			const tablist = await openPage();
			expect(scrollIntoView.mock.contexts[0]).toBe(tablist);
			const header = appShellHeader();
			expect(header).toHaveClass("sticky");
			expect(await utilityPx(header, "height")).toBe(56);
			expect(await gapBelowHeader(tablist)).toBeGreaterThanOrEqual(
				MIN_HEADER_GAP_PX,
			);
			// Planted negative: the list without its scroll margin stops under
			// the header, as Chrome measured (66.5-24).
			const bare = tablist.cloneNode(false);
			if (!(bare instanceof Element)) throw new Error("not an element");
			for (const token of [...bare.classList]) {
				if (token.startsWith("scroll-m")) bare.classList.remove(token);
			}
			expect(await gapBelowHeader(bare)).toBe(-56);
		},
		ENGINE_TIMEOUT_MS,
	);

	it("scrolls once under React's dev double-invoke of the tab list's ref", async () => {
		mocks.url.set("tab", "ledger");
		await openPage({ strict: true });
		expect(selectedTab()).toBe("Ledger");
		expect(scrollIntoView).toHaveBeenCalledTimes(1);
	});

	it("opens on Details with no ?tab= and does not scroll", async () => {
		await openPage();
		expect(selectedTab()).toBe("Details");
		expect(screen.getByTestId("details-panel")).toBeInTheDocument();
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("does not scroll when the URL names the default tab", async () => {
		mocks.url.set("tab", "details");
		await openPage();
		expect(selectedTab()).toBe("Details");
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("reads an unknown ?tab= as Details", async () => {
		mocks.url.set("tab", "garbage");
		await openPage();
		expect(selectedTab()).toBe("Details");
		expect(screen.getByTestId("details-panel")).toBeInTheDocument();
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("writes a clicked tab to the URL without scrolling", async () => {
		const user = userEvent.setup();
		await openPage();
		await user.click(screen.getByRole("tab", { name: "Timeline" }));
		await waitFor(() => expect(selectedTab()).toBe("Timeline"));
		expect(mocks.url.get("tab")).toBe("timeline");
		expect(screen.getByTestId("timeline-panel")).toBeInTheDocument();
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("clears ?tab= on a click back to Details and never scrolls again", async () => {
		const user = userEvent.setup();
		mocks.url.set("tab", "ledger");
		await openPage();
		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		await user.click(screen.getByRole("tab", { name: "Terms" }));
		await waitFor(() => expect(selectedTab()).toBe("Terms"));
		expect(mocks.url.get("tab")).toBe("terms");
		await user.click(screen.getByRole("tab", { name: "Details" }));
		await waitFor(() => expect(selectedTab()).toBe("Details"));
		expect(mocks.url.has("tab")).toBe(false);
		expect(scrollIntoView).toHaveBeenCalledTimes(1);
	});
});
