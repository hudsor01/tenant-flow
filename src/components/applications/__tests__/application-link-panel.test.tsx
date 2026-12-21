/**
 * `ApplicationLinkPanel` — the owner link surface (APPLY-01, UI-SPEC §C).
 *
 * WHAT THIS FILE DOES NOT PROVE. jsdom computes no layout and loads no
 * stylesheet, so nothing here decides geometry, computed style or the cascade.
 * E-19 — the URL field visible with a non-empty value on a SECOND real page load
 * — belongs to plan 66-17's Playwright spec. What this file proves is the
 * component-level half of the same property: the value survives an unmount and a
 * re-render against unchanged data, which is the assertion a `/sign`-style
 * reveal-once port is the only implementation to fail.
 *
 * EVERY ABSENCE ASSERTION CARRIES A POSITIVE CONTROL in the same test. "No
 * Create link button is present" and "the word Expired does not appear" both pass
 * against an empty render, a crashed render and a mistyped selector, so each is
 * paired with a query that must find something first — and the revoked-state test
 * renders the ACTIVE state first, in the same test, so a panel that renders
 * nothing at all cannot reach the assertion.
 *
 * THE URL IS ASSERTED AGAINST A LITERAL, never against a string this file
 * rebuilds the way the component does. `NEXT_PUBLIC_APP_URL` is forced to a host
 * jsdom does not serve, so a URL assembled from the browser's own origin fails
 * (66-RESEARCH Pitfall 1 / T-66-44): the submit Edge Function's CORS check is an
 * exact comparison against that variable, so an origin-derived link works for the
 * owner who copied it and fails for every applicant, silently.
 *
 * `useQuery` is mocked and dispatches on the query key's root, because the panel
 * issues two reads — the links and the units — and a blanket mock would answer
 * both with the same object. `useMutation` dispatches on the mutation key's leaf
 * so the create and revoke calls stay distinguishable. No Supabase mock is
 * needed: `createClient()` lives inside each factory's `queryFn`, and a mocked
 * `useQuery` never invokes it.
 */

import { readFileSync } from "node:fs";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ApplicationsPage from "#app/(owner)/applications/page";
import type { ApplicationLinkRow } from "#hooks/api/query-keys/application-link-keys";
import { computeListCascade } from "#test/utils/base-rule-cascade";
import { computeFontSizeAt } from "#test/utils/responsive-font-size-cascade";
import {
	GLOBALS_CSS_PATH,
	loadProjectDesignSystem,
} from "#test/utils/tailwind-engine";
import { ApplicationLinkPanel } from "../application-link-panel";

const {
	mockUseQuery,
	createMutate,
	revokeMutate,
	toastSuccess,
	toastError,
	writeText,
} = vi.hoisted(() => ({
	mockUseQuery: vi.fn(),
	createMutate: vi.fn(),
	revokeMutate: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
	writeText: vi.fn(() => Promise.resolve()),
}));

vi.mock("@tanstack/react-query", async () => {
	const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
		"@tanstack/react-query",
	);
	// A real client, so the mutation-option factories under test receive the type
	// they actually take rather than a stub that happens to typecheck.
	const client = new actual.QueryClient();
	return {
		...actual,
		useQuery: (options: { queryKey: readonly unknown[] }) =>
			mockUseQuery(options),
		useMutation: (options: { mutationKey?: readonly unknown[] }) => ({
			mutate:
				options.mutationKey?.[2] === "createLink" ? createMutate : revokeMutate,
			isPending: false,
		}),
		useQueryClient: () => client,
	};
});

vi.mock("sonner", () => ({
	toast: { success: toastSuccess, error: toastError },
}));

/**
 * A host jsdom does not serve. The whole point: `window.location.origin` here is
 * `http://localhost:3000`, so any URL built from it is a different string.
 */
const APP_URL = "https://tenantflow.app";
const RAW_TOKEN = "abc123";
/**
 * Written out in full, deliberately. A `${APP_URL}/apply/${RAW_TOKEN}` template
 * would rebuild the URL exactly the way the component does and would therefore
 * agree with it even when both are wrong.
 */
const EXPECTED_URL = "https://tenantflow.app/apply/abc123";

const LINK_ID = "00000000-0000-4000-8000-0000000000f1";
const UNIT_ID = "00000000-0000-4000-8000-0000000000c1";
const UNIT_LABEL = "Pecan Street Duplex · Unit A";

interface QueryResult {
	data: unknown;
	isPending: boolean;
	isLoading: boolean;
	isError: boolean;
	refetch: () => void;
}

/**
 * The unit shape the panel actually reads. Deliberately NOT the generated
 * `Property & { units: Unit[] }`: the panel touches exactly three fields, the
 * mocked `useQuery` erases the type on the way through regardless, and a
 * thirty-field literal would be noise that proves nothing. The real contract is
 * held by `propertyQueries.listWithDetails()`'s own return type at the call site.
 */
interface UnitFixture {
	id: string;
	unit_number: string;
	/** units.status; "available" (Vacant) unless a test says otherwise. */
	status?: string;
}

function propertiesState(
	units: UnitFixture[] = [{ id: UNIT_ID, unit_number: "A" }],
): QueryResult {
	return {
		data: {
			data: [
				{
					name: "Pecan Street Duplex",
					units: units.map((unit) => ({ status: "available", ...unit })),
				},
			],
		},
		isPending: false,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	};
}

/** `ApplicationLinkRow` is IMPORTED, never redeclared — a local duplicate would
 * be a ZT-3 violation and would stop tracking plan 66-09's `Pick` contract. */
function makeLink(
	overrides: Partial<ApplicationLinkRow> = {},
): ApplicationLinkRow {
	return {
		id: LINK_ID,
		unit_id: UNIT_ID,
		raw_token: RAW_TOKEN,
		// Far enough out that "active" holds whenever this suite runs, and a fixed
		// UTC date so the rendered expiry text is deterministic.
		expires_at: "2126-10-06T12:00:00.000Z",
		revoked_at: null,
		submission_count: 0,
		created_at: "2026-08-07T12:00:00.000Z",
		...overrides,
	};
}

function linksState(rows: ApplicationLinkRow[]): QueryResult {
	return {
		data: rows,
		isPending: false,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	};
}

// The panel branches on `isPending`, not on the flag derived from it. These
// fixtures carry BOTH with the real TanStack v5 relationship
// (`isLoading === isPending && isFetching`) so they stay honest if the
// component's predicate is ever changed back.
function loadingState(): QueryResult {
	return {
		data: undefined,
		isPending: true,
		isLoading: true,
		isError: false,
		refetch: vi.fn(),
	};
}

/** Pending but NOT fetching — the state the derived flag cannot see. */
function pausedState(): QueryResult {
	return {
		data: undefined,
		isPending: true,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	};
}

function errorState(refetch: () => void): QueryResult {
	return {
		data: undefined,
		isPending: false,
		isLoading: false,
		isError: true,
		refetch,
	};
}

/**
 * `applicationLinkKeys.all` is `["application-links"]` and
 * `propertyQueries.lists()` starts at `"properties"`, so the root segment is a
 * sufficient discriminator.
 */
function mockQueries(
	links: QueryResult,
	properties: QueryResult,
	endingSoon: QueryResult = endingSoonState([]),
) {
	mockUseQuery.mockImplementation(
		(options: { queryKey: readonly unknown[] }) => {
			const root = options.queryKey[0];
			if (root === "application-links") return links;
			// leaseQueries.endingSoonUnitIds, rooted at "leases" (P1-5).
			if (root === "leases") return endingSoon;
			return properties;
		},
	);
}

/** The ids of the units whose active lease ends inside the window. */
function endingSoonState(unitIds: string[]): QueryResult {
	return {
		data: unitIds,
		isPending: false,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	};
}

/**
 * The three-way dispatcher the whole-page test needs: `/applications` mounts the
 * queue as well, and its list read is rooted at `"applications"`, which is a
 * different key from the links' `"application-links"`.
 */
function mockPageQueries(
	links: QueryResult,
	properties: QueryResult,
	applications: QueryResult,
) {
	mockUseQuery.mockImplementation(
		(options: { queryKey: readonly unknown[] }) => {
			const root = options.queryKey[0];
			if (root === "application-links") return links;
			if (root === "applications") return applications;
			if (root === "leases") return endingSoonState([]);
			return properties;
		},
	);
}

/** An owner with zero applications — the branch that carries the CTA. */
function applicationsEmptyState(): QueryResult {
	return {
		data: { rows: [], total: 0 },
		isPending: false,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	};
}

/** The whole panel as one string, for absence assertions that must not be
 * satisfied by a selector typo. */
function panelText(container: HTMLElement): string {
	return container.textContent ?? "";
}

const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;
/** jsdom implements no scrolling at all, so this is a definition, not a spy. */
const scrollIntoView = vi.fn<Element["scrollIntoView"]>();

beforeEach(() => {
	vi.clearAllMocks();
	Element.prototype.scrollIntoView = scrollIntoView;
	process.env.NEXT_PUBLIC_APP_URL = APP_URL;
	// jsdom ships no clipboard at all, so this is a definition rather than a
	// replacement. `configurable` so repeated definitions across files are safe.
	Object.defineProperty(globalThis.navigator, "clipboard", {
		value: { writeText },
		configurable: true,
	});
});

afterEach(() => {
	cleanup();
	process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL;
});

describe("ApplicationLinkPanel — a unit with no link", () => {
	it("offers Create link and renders no URL field", () => {
		mockQueries(linksState([]), propertiesState());
		render(<ApplicationLinkPanel />);

		// Positive control: the row really rendered, so the absence below is being
		// read out of a populated tree rather than an empty one.
		expect(screen.getByText(UNIT_LABEL)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Create link" }),
		).toBeInTheDocument();

		expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Copy application link" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Revoke" }),
		).not.toBeInTheDocument();
	});

	it("asks for a link for the unit that was clicked", () => {
		mockQueries(
			linksState([]),
			propertiesState([
				{ id: UNIT_ID, unit_number: "A" },
				{ id: "unit-b", unit_number: "B" },
			]),
		);
		render(<ApplicationLinkPanel />);

		const buttons = screen.getAllByRole("button", { name: "Create link" });
		expect(buttons).toHaveLength(2);

		fireEvent.click(buttons[1] as HTMLElement);

		// The second row's unit id, not the first — a panel that closes over the
		// wrong row mints a link for the wrong unit and nothing on screen says so.
		expect(createMutate).toHaveBeenCalledTimes(1);
		expect(createMutate).toHaveBeenCalledWith({ unitId: "unit-b" });
	});
});

describe("ApplicationLinkPanel — the URL comes from the canonical origin", () => {
	it("renders the full env-derived URL in a readonly field", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		const field = screen.getByRole("textbox");
		// A literal, not a template this file rebuilds the component's way.
		expect(field).toHaveValue(EXPECTED_URL);
		expect(field).toHaveAttribute("readonly");

		// T-66-44 stated as an assertion rather than a comment: the browser's own
		// origin is a DIFFERENT string here, so an origin-derived URL cannot pass
		// the equality above. That failure is asymmetric in production — it works
		// for the owner who copied it and fails CORS for every applicant.
		expect(window.location.origin).not.toBe(APP_URL);
		expect(EXPECTED_URL).not.toContain(window.location.origin);
	});

	it("selects the whole URL on focus so it is copyable without the button", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		const field = screen.getByRole("textbox");
		expect(field).toHaveValue(EXPECTED_URL);

		fireEvent.focus(field);

		expect((field as HTMLInputElement).selectionStart).toBe(0);
		expect((field as HTMLInputElement).selectionEnd).toBe(EXPECTED_URL.length);
	});
});

describe("ApplicationLinkPanel — the link is re-copyable, not shown once (D-03a)", () => {
	it("still holds the URL after a copy, an unmount and a fresh render", async () => {
		mockQueries(linksState([makeLink()]), propertiesState());

		const first = render(<ApplicationLinkPanel />);
		expect(screen.getByRole("textbox")).toHaveValue(EXPECTED_URL);

		await act(async () => {
			fireEvent.click(
				screen.getByRole("button", { name: "Copy application link" }),
			);
		});
		expect(writeText).toHaveBeenCalledWith(EXPECTED_URL);

		// The owner comes back a week later. The mocked data is UNCHANGED, which is
		// the point: nothing about the second visit differs except that the copy
		// already happened once. A reveal-once port passes every assertion above
		// and fails here, because its value lives in mutation state that a remount
		// discards rather than in a stored column that a query re-reads.
		first.unmount();
		render(<ApplicationLinkPanel />);

		const second = screen.getByRole("textbox");
		expect(second).toHaveValue(EXPECTED_URL);
		expect((second as HTMLInputElement).value).not.toBe("");
		expect(
			screen.getByRole("button", { name: "Copy application link" }),
		).toBeInTheDocument();
	});

	it("offers no affordance that would rotate the token", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		const { container } = render(<ApplicationLinkPanel />);

		// Positive control first.
		expect(screen.getByRole("textbox")).toHaveValue(EXPECTED_URL);

		// Rotating an active link's token silently breaks every listing already
		// posted, which is the failure D-03a exists to avoid.
		expect(panelText(container)).not.toContain("Regenerate");
		expect(panelText(container)).not.toContain("Create a new link");
		expect(screen.queryByRole("button", { name: "Create link" })).toBeNull();
	});
});

describe("ApplicationLinkPanel — copy announces as well as shows", () => {
	it("writes the exact URL and swaps the accessible name", async () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		const button = screen.getByRole("button", {
			name: "Copy application link",
		});

		await act(async () => {
			fireEvent.click(button);
		});

		// A test that only asserts the button is present passes against an inert
		// button. This asserts the clipboard received the right value.
		expect(writeText).toHaveBeenCalledTimes(1);
		expect(writeText).toHaveBeenCalledWith(EXPECTED_URL);
		expect(toastSuccess).toHaveBeenCalledWith("Application link copied");

		// An icon swap alone is invisible to a screen reader, and this is the only
		// icon-only control in the phase.
		expect(
			screen.getByRole("button", { name: "Application link copied" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Copy application link" }),
		).toBeNull();
	});

	it("tells the owner to copy manually when the clipboard refuses", async () => {
		writeText.mockRejectedValueOnce(new Error("NotAllowedError"));
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		await act(async () => {
			fireEvent.click(
				screen.getByRole("button", { name: "Copy application link" }),
			);
		});

		expect(toastError).toHaveBeenCalledWith(
			"Couldn't copy the link. Select the field and copy it.",
		);
		expect(toastSuccess).not.toHaveBeenCalled();
		// The name must NOT claim a copy that did not happen.
		expect(
			screen.getByRole("button", { name: "Copy application link" }),
		).toBeInTheDocument();
	});
});

describe("ApplicationLinkPanel — revoked beats expired", () => {
	it("labels a revoked-and-lapsed link Revoked, and dates it from the revocation", () => {
		// POSITIVE CONTROL: the active state renders first, in this same test, so
		// the chip assertion below cannot be satisfied by a panel that renders
		// nothing at all.
		mockQueries(linksState([makeLink()]), propertiesState());
		const active = render(<ApplicationLinkPanel />);
		expect(screen.getByText("Active")).toBeInTheDocument();
		expect(panelText(active.container)).toMatch(
			/^.*Expires Oct 6, 2126 \(\d+ days\)/s,
		);
		active.unmount();

		mockQueries(
			linksState([
				makeLink({
					revoked_at: "2026-07-20T12:00:00.000Z",
					expires_at: "2026-08-01T12:00:00.000Z",
				}),
			]),
			propertiesState(),
		);
		const { container } = render(<ApplicationLinkPanel />);

		expect(screen.getByText("Revoked")).toBeInTheDocument();
		// The owner needs to see that they took it down deliberately, and WHEN —
		// not the unrelated date on which the 60 days happened to lapse.
		expect(screen.getByText("Revoked Jul 20, 2026")).toBeInTheDocument();
		expect(panelText(container)).not.toContain("Expired");
		expect(
			screen.getByRole("button", { name: "Create a new link" }),
		).toBeInTheDocument();
	});

	it("labels a merely lapsed link Expired and still offers a new one", () => {
		mockQueries(
			linksState([makeLink({ expires_at: "2026-01-05T12:00:00.000Z" })]),
			propertiesState(),
		);
		const { container } = render(<ApplicationLinkPanel />);

		expect(screen.getByText("Expired")).toBeInTheDocument();
		expect(screen.getByText("Expired Jan 5, 2026")).toBeInTheDocument();
		expect(panelText(container)).not.toContain("Revoked");

		// The RPC refuses only while an ACTIVE link exists; expired and revoked
		// links deliberately do not block, which is what makes a lapsed listing
		// re-listable instead of permanently dead.
		expect(
			screen.getByRole("button", { name: "Create a new link" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
	});
});

describe("ApplicationLinkPanel — revoke is gated behind the confirmation", () => {
	it("does not call the mutation until the confirm button is clicked", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		// Nothing confirm-shaped exists before the trigger is used.
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(screen.queryByRole("button", { name: "Revoke link" })).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

		// A ConfirmDialog wired to fire its action on open looks identical in a
		// screenshot and destroys a live listing on the first click.
		expect(revokeMutate).not.toHaveBeenCalled();
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Revoke link" }));

		expect(revokeMutate).toHaveBeenCalledTimes(1);
		expect(revokeMutate.mock.calls[0]?.[0]).toEqual({ linkId: LINK_ID });
	});

	it("states that applications already received are untouched", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

		// T-66-46. Without this sentence an owner reasonably believes revoking
		// destroys the applications they have collected, and leaves a link live
		// that they meant to take down.
		expect(
			screen.getByText(
				/Applications you have already received are not affected/,
			),
		).toBeInTheDocument();
		expect(screen.getByText("Revoke this link?")).toBeInTheDocument();
	});

	it("closes without calling the mutation when the owner cancels", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

		expect(revokeMutate).not.toHaveBeenCalled();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});
});

/**
 * F-1. A LINK WHOSE UNIT WAS SOFT-DELETED HAD NO REVOKE BUTTON ANYWHERE.
 *
 * The rows come from `propertyQueries.listWithDetails()`, which filters
 * `.neq('units.status','inactive')`. Both deletes in this product are soft
 * (`update({ status: 'inactive' })`), so removing a unit removes its row from
 * this panel — and `revoke_application_link` has exactly ONE call site, the
 * button inside that row. The link itself was untouched: `revoked_at` stayed
 * null and the 60-day expiry kept running, so the owner had a live public form
 * they could neither see nor stop.
 *
 * The unit-list fixture is the thing under test. `linksState([...])` carries a
 * link and `propertiesState([])` carries no unit for it, which is exactly the
 * shape the query returns the moment `unitMutations.delete` runs.
 */
describe("ApplicationLinkPanel — a link whose unit is no longer listed", () => {
	/** A link for a unit the properties query does not return. */
	const ORPHANED_ID = "00000000-0000-4000-8000-0000000000f9";
	function orphanedLink(
		overrides: Partial<ApplicationLinkRow> = {},
	): ApplicationLinkRow {
		return makeLink({
			id: ORPHANED_ID,
			unit_id: "00000000-0000-4000-8000-0000000000c9",
			...overrides,
		});
	}

	it("surfaces it with a working Revoke, instead of dropping it", () => {
		mockQueries(linksState([orphanedLink()]), propertiesState([]));
		render(<ApplicationLinkPanel />);

		// The region is named, so a keyboard or screen-reader user lands on
		// something that says what these rows are rather than an anonymous group.
		const region = screen.getByRole("region", {
			name: "Links not attached to a listed unit",
		});
		// The URL is the only identifier available — the unit's own label lives
		// behind the query that filtered it out — and it is the string the owner
		// pasted into the listing, so it is the one they will recognize.
		expect(within(region).getByText(EXPECTED_URL)).toBeInTheDocument();

		// THE WHOLE POINT. Before the fix this button did not exist on any surface
		// in the application for this link.
		fireEvent.click(within(region).getByRole("button", { name: "Revoke" }));
		expect(revokeMutate).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Revoke link" }));
		expect(revokeMutate).toHaveBeenCalledTimes(1);
		expect(revokeMutate.mock.calls[0]?.[0]).toEqual({ linkId: ORPHANED_ID });
	});

	it("shows it even when the removed unit was the owner's only one", () => {
		mockQueries(linksState([orphanedLink()]), propertiesState([]));
		const { container } = render(<ApplicationLinkPanel />);

		// `rows.length === 0` is true here, so an empty-state branch gated on the
		// units alone renders "No units yet" over the top of the one control that
		// can close this link — the same disappearance, one branch higher.
		expect(screen.queryByText("No units yet")).not.toBeInTheDocument();
		expect(panelText(container)).toContain(EXPECTED_URL);
	});

	it("promises no replacement link, because there is no row to create one on", () => {
		mockQueries(linksState([orphanedLink()]), propertiesState([]));
		render(<ApplicationLinkPanel />);

		fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
		const dialog = screen.getByRole("alertdialog");

		// Positive control: the shared promise really is on this dialog, so the
		// absence below is a claim about one sentence and not about an empty node.
		expect(
			within(dialog).getByText(
				/Applications you have already received are not affected/,
			),
		).toBeInTheDocument();
		expect(dialog.textContent ?? "").not.toContain("create a new link");
	});

	it("lists only the orphans an owner can still act on", () => {
		mockQueries(
			linksState([
				orphanedLink({ id: ORPHANED_ID, revoked_at: "2026-08-07T12:00:00Z" }),
				orphanedLink({
					id: "00000000-0000-4000-8000-0000000000fa",
					unit_id: "00000000-0000-4000-8000-0000000000ca",
					expires_at: "2020-01-01T00:00:00.000Z",
				}),
			]),
			propertiesState(),
		);
		const { container } = render(<ApplicationLinkPanel />);

		// Positive control: the listed unit's own row rendered, so the absence
		// below is read out of a populated tree.
		expect(screen.getByText(UNIT_LABEL)).toBeInTheDocument();
		// A revoked orphan and an expired orphan are both already closed. Listing
		// rows whose only control would do nothing turns a recovery surface into a
		// graveyard.
		expect(
			screen.queryByRole("region", {
				name: "Links not attached to a listed unit",
			}),
		).toBeNull();
		expect(panelText(container)).not.toContain(EXPECTED_URL);
	});

	it("leaves a link alone while its unit is still listed", () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		// Positive control: the ordinary active row rendered with its URL field.
		expect(screen.getByRole("textbox")).toHaveValue(EXPECTED_URL);
		// The orphan filter keys on the unit being absent from the list, so a
		// filter that keyed on anything else would double every active link into
		// both surfaces.
		expect(
			screen.queryByRole("region", {
				name: "Links not attached to a listed unit",
			}),
		).toBeNull();
	});
});

/**
 * THE COMPUTED VALUE, NOT THE CLASS STRING. This band renders TWO `<ul>`s — the
 * listed-unit rows and the orphaned-link rows — and both shipped
 * `pl-0 mt-0 [&>li]:mb-0`, every class present and correct, while both still
 * carried a 16px bottom margin: `margin: 1rem 0` in the `@layer base`
 * `ul, ol` / `li` rules in globals.css is a
 * SHORTHAND writing both vertical margins, `mt-0` cancels only the top, and
 * `[&>li]:mb-0` targets the child `<li>` rather than the list. A class-presence
 * assertion passes against that build, which is precisely why this one reads
 * `getComputedStyle`. See `#test/utils/base-rule-cascade` for what the harness
 * does and does not prove.
 */
describe("ApplicationLinkPanel — the lists defeat the ul/ol base rules", () => {
	const ORPHAN_ID = "00000000-0000-4000-8000-0000000000fa";

	it("zeroes padding-left and BOTH vertical margins on each of the two lists", () => {
		// Both lists at once, so neither can be fixed while the other regresses.
		mockQueries(
			linksState([
				makeLink(),
				makeLink({
					id: ORPHAN_ID,
					unit_id: "00000000-0000-4000-8000-0000000000c9",
					raw_token: "orphan-token",
				}),
			]),
			propertiesState(),
		);
		const { container } = render(<ApplicationLinkPanel />);

		const lists = [...container.querySelectorAll("ul")];
		// Positive control on the fixture itself: one list for the listed unit and
		// one for the orphan. With a single list the loop below would silently
		// assert half of what this test claims.
		expect(lists).toHaveLength(2);

		for (const list of lists) {
			const { neutralized, baseline } = computeListCascade(list);

			// Positive control on the harness: an unclassed <ul> in the same document
			// under the same stylesheet. If globals.css never reached the document
			// these would read "0px" and every assertion below would prove nothing.
			expect(baseline.paddingLeft).toBe("24px");
			expect(baseline.marginTop).toBe("16px");
			expect(baseline.marginBottom).toBe("16px");
			expect(baseline.firstChildMarginBottom).toBe("4px");

			expect(neutralized.paddingLeft).toBe("0px");
			expect(neutralized.marginTop).toBe("0px");
			expect(neutralized.marginBottom).toBe("0px");
			expect(neutralized.firstChildTag).toBe("li");
			expect(neutralized.firstChildMarginBottom).toBe("0px");
		}
	});
});

/**
 * THE URL FIELD IS 12px AT EVERY WIDTH, AND `text-xs` ALONE DOES NOT DELIVER IT.
 *
 * `Input`'s cva base (`inputVariants`, `ui/input.tsx`) holds `… text-base …
 * md:text-sm …` — the shadcn 16px-on-mobile / 14px-on-desktop pattern that
 * stops iOS zooming on focus. The panel passes `font-mono text-xs` for §C row
 * "Active", and `tailwind-merge` puts an unmodified utility and a
 * variant-modified one in DIFFERENT buckets: running the real strings through
 * the repo's own `cn()` yields `… md:text-sm … font-mono text-xs`. `text-base`
 * was dropped; `md:text-sm` was not. Above 768px the variant wins and the
 * field renders 14px, not the 12px that row declares (66-UI-SPEC.md §C, the
 * link-state table).
 *
 * NO ASSERTION IN THIS REPO COULD SEE THAT. E-19 reads `inputValue()` at 1280px
 * and never a computed size, and every other check here is about text or roles.
 * A `toContain("text-xs")` check would have been worse than nothing: the broken
 * build contains `text-xs`, so the assertion passes and certifies the defect.
 * That is the failure this whole describe block exists to not repeat — see
 * `#test/utils/responsive-font-size-cascade` for what the harness does and does
 * not prove.
 */
describe("ApplicationLinkPanel — the link URL is 12px at every viewport", () => {
	it("models the defect it is checking for, on a probe with the broken classes", async () => {
		// POSITIVE CONTROL ON THE HARNESS, and it is the load-bearing one. Without
		// it, a harness that always answered "12px" would pass the real assertion
		// below while being unable to detect anything. This probe carries EXACTLY
		// the class set the panel shipped, and the harness must report the broken
		// 14px for it — proving it can tell the two builds apart.
		const probe = document.createElement("input");
		probe.className = "font-mono text-xs md:text-sm";
		document.body.appendChild(probe);

		try {
			expect((await computeFontSizeAt(probe, 375)).computed).toBe("12px");
			expect((await computeFontSizeAt(probe, 1280)).computed).toBe("14px");
		} finally {
			probe.remove();
		}
	});

	it("renders 12px at 375px AND at 1280px, not 14px above the md breakpoint", async () => {
		mockQueries(linksState([makeLink()]), propertiesState());
		render(<ApplicationLinkPanel />);

		const field = screen.getByRole("textbox");
		// Positive control: this is the field that holds the published URL, not some
		// other textbox that happened to render.
		expect(field).toHaveValue(EXPECTED_URL);

		const mobile = await computeFontSizeAt(field, 375);
		const desktop = await computeFontSizeAt(field, 1280);

		// Positive control on the stylesheet: an unclassed <input> in the same
		// document reads the UA default. If the harness had failed to attach its
		// rules, both `computed` values below would equal this and the assertions
		// would be measuring nothing.
		expect(mobile.baseline).toBe("16px");
		expect(desktop.baseline).toBe("16px");
		expect(mobile.computed).not.toBe(mobile.baseline);

		// `--text-xs: 0.75rem` = 12px. BOTH widths, because one width is exactly
		// what the broken build satisfied.
		expect(mobile.computed).toBe("12px");
		expect(desktop.computed).toBe("12px");

		// And the mechanism, named. A future `Input` base that reintroduces a
		// responsive size on this field fails here with the offending class in the
		// message rather than as an unexplained pixel count.
		expect(desktop.applied).not.toContain("md:text-sm");
	});

	it("resolves sizes and breakpoints through Tailwind's design system, defaults included", async () => {
		const designSystem = await loadProjectDesignSystem();
		expect(designSystem.resolveThemeValue("--text-xs")).toBe("0.75rem");
		expect(designSystem.resolveThemeValue("--text-sm")).toBe("0.875rem");
		expect(designSystem.resolveThemeValue("--text-caption")).toMatch(
			/^\d*\.?\d+rem$/,
		);
		expect(designSystem.resolveThemeValue("--breakpoint-md")).toBe("48rem");
		// Not sizes: a colour and an alignment share the `text-` prefix.
		expect(designSystem.resolveThemeValue("--text-foreground")).toBeUndefined();
		expect(designSystem.resolveThemeValue("--text-center")).toBeUndefined();

		// The property that lets a project copy of a default size go: with every
		// default-valued size line removed, Tailwind's own default theme still
		// supplies the value. The stripped text provably declares no `--text-xs`,
		// so the answer cannot be coming from the project stylesheet.
		const css = readFileSync(GLOBALS_CSS_PATH, "utf8");
		const stripped = css
			.split("\n")
			.filter(
				(line) => /^\s*--text-(xs|sm|base|lg|xl|[2-6]xl):/.test(line) === false,
			)
			.join("\n");
		expect(stripped).not.toMatch(/^\s*--text-xs:/m);
		const defaultsOnly = await loadProjectDesignSystem(stripped);
		expect(defaultsOnly.resolveThemeValue("--text-xs")).toBe("0.75rem");

		// A responsive variant the design system has no breakpoint for is refused,
		// naming the missing token, rather than modelled as some other width.
		const probe = document.createElement("input");
		probe.className = "3xl:text-sm";
		document.body.appendChild(probe);
		try {
			await expect(computeFontSizeAt(probe, 1280)).rejects.toMatchObject({
				message: expect.stringContaining("--breakpoint-3xl"),
			});
		} finally {
			probe.remove();
		}
	}, 30_000);
});

/**
 * Fix list P1-5. The band listed every unit the owner has (17 on the demo
 * account) under copy that said "one link per vacant unit" (one was vacant).
 * It lists the units an owner takes applications for: a vacant one, and one
 * whose active lease ends within 60 days (the dashboard's ending-soon window,
 * leaseQueries.endingSoonUnitIds). A unit that already has a link stays
 * listed whatever its state, so no link is ever hidden.
 */
describe("ApplicationLinkPanel — which units are listed (fix list P1-5)", () => {
	const VACANT = "00000000-0000-4000-8000-0000000000d1";
	const ENDING = "00000000-0000-4000-8000-0000000000d2";
	const OCCUPIED = "00000000-0000-4000-8000-0000000000d3";
	const UNITS: UnitFixture[] = [
		{ id: VACANT, unit_number: "106", status: "available" },
		{ id: ENDING, unit_number: "A", status: "occupied" },
		{ id: OCCUPIED, unit_number: "B", status: "occupied" },
	];

	/** The listed units' labels, in order. */
	function listed(container: HTMLElement): string[] {
		return [...container.querySelectorAll("li span.truncate")].map(
			(node) => node.textContent ?? "",
		);
	}

	it("lists the vacant unit and the one whose lease ends soon, no other", () => {
		mockQueries(
			linksState([]),
			propertiesState(UNITS),
			endingSoonState([ENDING]),
		);
		const { container } = render(<ApplicationLinkPanel />);

		expect(listed(container)).toEqual([
			"Pecan Street Duplex · Unit 106",
			"Pecan Street Duplex · Unit A",
		]);
		expect(panelText(container)).not.toContain("Unit B");
		expect(screen.getAllByRole("button", { name: "Create link" })).toHaveLength(
			2,
		);
	});

	it("asks for the leases ending in the dashboard's 60-day window", () => {
		mockQueries(linksState([]), propertiesState(UNITS));
		render(<ApplicationLinkPanel />);

		const leaseKeys = mockUseQuery.mock.calls
			.map(([options]) => (options as { queryKey: unknown[] }).queryKey)
			.filter((key) => key[0] === "leases");
		expect(leaseKeys.length).toBeGreaterThan(0);
		for (const key of leaseKeys) {
			expect(key.slice(0, 4)).toEqual(["leases", "expiring", "unit-ids", 60]);
			expect(key[4]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		}
	});

	it.each([
		["active", {}, "Active"],
		["expired", { expires_at: "2020-01-01T00:00:00.000Z" }, "Expired"],
		["revoked", { revoked_at: "2026-09-01T12:00:00.000Z" }, "Revoked"],
	] as const)(
		"keeps an occupied unit whose link is %s",
		(_state, overrides, chip) => {
			mockQueries(
				linksState([makeLink({ unit_id: OCCUPIED, ...overrides })]),
				propertiesState(UNITS),
			);
			const { container } = render(<ApplicationLinkPanel />);

			expect(listed(container)).toEqual([
				"Pecan Street Duplex · Unit 106",
				"Pecan Street Duplex · Unit B",
			]);
			expect(screen.getByText(chip)).toBeInTheDocument();
			// Listed, so never moved under the unlisted-links heading.
			expect(
				screen.queryByText("Links not attached to a listed unit"),
			).not.toBeInTheDocument();
		},
	);

	it("says nothing is listable, never No units yet, when every unit is let", () => {
		mockQueries(
			linksState([]),
			propertiesState([{ id: OCCUPIED, unit_number: "B", status: "occupied" }]),
		);
		render(<ApplicationLinkPanel />);

		expect(screen.getByText("No units to list right now")).toBeInTheDocument();
		expect(
			screen.getByText(
				"A unit appears here when it is vacant or its lease ends within 60 days.",
			),
		).toBeInTheDocument();
		expect(screen.queryByText("No units yet")).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Create link" })).toBeNull();
	});

	it("holds the skeletons until the ending-soon leases have loaded", () => {
		mockQueries(linksState([]), propertiesState(UNITS), loadingState());
		const { container } = render(<ApplicationLinkPanel />);

		expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
			3,
		);
		expect(listed(container)).toEqual([]);
	});

	it("describes the list it shows, not one link per vacant unit", () => {
		mockPageQueries(
			linksState([]),
			propertiesState(UNITS),
			applicationsEmptyState(),
		);
		render(<ApplicationsPage />);

		const band = document.getElementById("application-links");
		expect(band?.textContent).toContain(
			"Post one link per unit. Vacant units and units whose lease ends within 60 days are listed, along with any unit that already has a link.",
		);
		expect(band?.textContent).not.toContain("one link per vacant unit");
	});
});

describe("ApplicationLinkPanel — the owner has no units", () => {
	it("says so and offers no link to create", () => {
		mockQueries(linksState([]), propertiesState([]));
		const { container } = render(<ApplicationLinkPanel />);

		expect(screen.getByText("No units yet")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Add a unit to a property before you can accept applications for it.",
			),
		).toBeInTheDocument();

		expect(screen.queryByRole("button", { name: "Create link" })).toBeNull();
		expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
		expect(panelText(container)).not.toContain(UNIT_LABEL);
	});

	// QA 2026-11-28 L-17: the empty state names the way out.
	it("links to the properties page to add a unit first", () => {
		mockQueries(linksState([]), propertiesState([]));
		render(<ApplicationLinkPanel />);

		expect(
			screen.getByRole("link", { name: "Add a unit first" }),
		).toHaveAttribute("href", "/properties");
	});
});

describe("ApplicationLinkPanel — loading and failure", () => {
	it("renders three skeleton rows while loading, never a spinner", () => {
		mockQueries(loadingState(), loadingState());
		const { container } = render(<ApplicationLinkPanel />);

		expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
			3,
		);
		expect(container.querySelectorAll(".animate-spin")).toHaveLength(0);
		expect(screen.queryByText("No units yet")).not.toBeInTheDocument();
	});

	// "You have no units" is a positive claim about the owner's data, and a query
	// that is pending but not in flight has not earned it. Reachable twice in this
	// app: `networkMode: "online"` parks an offline query at a paused fetch status,
	// and PersistQueryClientProvider mounts from an async effect.
	it("shows skeletons, never the empty copy, while pending but not fetching", () => {
		mockQueries(linksState([]), pausedState());
		const { container } = render(<ApplicationLinkPanel />);

		expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
			3,
		);
		expect(screen.queryByText("No units yet")).not.toBeInTheDocument();
	});

	it("degrades to an inline retry rather than removing the band", () => {
		const refetch = vi.fn();
		mockQueries(errorState(refetch), propertiesState());
		render(<ApplicationLinkPanel />);

		expect(
			screen.getByText("Couldn't load application links."),
		).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalledTimes(1);
	});
});

/**
 * §B-2. The queue is Band 1 and the links are Band 2 precisely because the
 * queue's zero-applications state is the bridge to this band. That bridge is an
 * id lookup, and the handler no-ops on a miss rather than throwing, so renaming
 * the id turns the primary first-run action into a silent dead button with
 * nothing failing anywhere. This is the assertion that stops that.
 */
describe("/applications — the queue's empty state bridges to the links band", () => {
	it("scrolls to and focuses the links band when the CTA is used", () => {
		mockPageQueries(
			linksState([]),
			propertiesState(),
			applicationsEmptyState(),
		);
		render(<ApplicationsPage />);

		const band = document.getElementById("application-links");
		expect(band).not.toBeNull();
		// Positive controls: the band really is the section the panel mounted
		// inside, so the focus assertion below is about the right element.
		expect(band?.tagName).toBe("SECTION");
		expect(band?.textContent).toContain("Application links");
		expect(band?.textContent).toContain(UNIT_LABEL);

		fireEvent.click(
			screen.getByRole("button", { name: "Create an application link" }),
		);

		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		// A `<section>` is not focusable by default, so `.focus()` on it is a
		// silent no-op: without `tabIndex={-1}` a mouse user sees the scroll while
		// a keyboard user is left at the top of the page with focus unmoved.
		expect(document.activeElement).toBe(band);
	});
});
