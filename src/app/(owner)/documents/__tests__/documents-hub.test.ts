/**
 * `/documents` landing composition pins + RSC purity guard (DOCS-01, D-04, D-06).
 *
 * `page.tsx` is a Server Component that is pure composition over
 * `DOCUMENTS_HUB_ENTRIES` and `DOCUMENTS_HUB_BANDS` — it filters by band and
 * renders one tile per entry, and hand-lists nothing. So pinning the data pins
 * the rendered structure, which is the same reasoning
 * `../../reports/__tests__/reports-hub.test.tsx` states for the same shape.
 * Nothing is rendered here, so this is a plain `.ts` file with no JSX.
 *
 * The source scan in Group C is the ENFORCEMENT of D-04 (server shell, one
 * client island) and D-06 (the 308 is gone and may not come back). Every
 * content assertion runs on comment-stripped source, and that is load-bearing
 * in both directions: `page.tsx`'s doc block names the island and describes the
 * reversed 308, so a raw-source scan would be self-satisfying on the positives
 * and self-failing on the negatives.
 *
 * Plan 65-02 added the `<RecentDocumentsPanel` pin below. It is deliberately
 * TWO needles — the usage and the import — because `page.tsx`'s doc block names
 * the component, so a raw-source scan of the usage alone would let someone
 * delete both the import and the island and still pass. That exact failure was
 * found and fixed in Phase 56 (`reports-hub-purity.test.ts`, "composes the
 * strip, which owns the index's one data dependency").
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPORTING_REDIRECTS } from "#lib/seo/reporting-redirects";
import {
	DOCUMENTS_HUB_BANDS,
	DOCUMENTS_HUB_ENTRIES,
	DOCUMENTS_VAULT_ENTRY,
	type DocumentsHubBandId,
} from "../documents-hub-entries";

const cwd = process.cwd();
const OWNER_ROOT = "src/app/(owner)";
const HUB_INDEX = `${OWNER_ROOT}/documents/page.tsx`;

/**
 * Strip block and line comments so documentation cannot satisfy — or trip — the
 * guard it documents. Copied verbatim from `reports-hub-purity.test.ts`.
 */
function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/.*$/gm, "");
}

function matchNames(
	source: string,
	patterns: readonly { name: string; pattern: RegExp }[],
): string[] {
	return patterns
		.filter(({ pattern }) => pattern.test(source))
		.map(({ name }) => name);
}

function entriesInBand(band: DocumentsHubBandId) {
	return DOCUMENTS_HUB_ENTRIES.filter((entry) => entry.band === band);
}

describe("documents hub directory", () => {
	it("holds exactly 6 entries", () => {
		expect(DOCUMENTS_HUB_ENTRIES).toHaveLength(6);
	});

	it("holds exactly 3 bands, ordered vault then build then printables", () => {
		// EQUALITY, never toContain: the order IS the descending-weight ladder
		// (65-UI-SPEC I-1), and exhaustiveness is what stops a fourth band being
		// appended without a decision.
		expect(DOCUMENTS_HUB_BANDS.map((band) => band.id)).toEqual([
			"vault",
			"build",
			"printables",
		]);
	});

	it("puts 1 entry in vault, 1 in build and 4 in printables", () => {
		expect(entriesInBand("vault")).toHaveLength(1);
		expect(entriesInBand("build")).toHaveLength(1);
		expect(entriesInBand("printables")).toHaveLength(4);
	});

	it("assigns every entry to a declared band", () => {
		const bandIds = new Set(DOCUMENTS_HUB_BANDS.map((band) => band.id));
		const unassigned = DOCUMENTS_HUB_ENTRIES.filter(
			(entry) => !bandIds.has(entry.band),
		).map((entry) => entry.id);
		expect(unassigned).toEqual([]);
	});

	it("carries DOCUMENTS_VAULT_ENTRY by reference as the only vault entry", () => {
		// Both halves are required. The filter alone passes on a structural clone
		// declared alongside the export, which `page.tsx` would then render twice —
		// once from the export it imports and once from the array it maps.
		expect(DOCUMENTS_HUB_ENTRIES).toContain(DOCUMENTS_VAULT_ENTRY);
		expect(entriesInBand("vault")).toEqual([DOCUMENTS_VAULT_ENTRY]);
	});

	it("gives every entry a unique id", () => {
		const ids = DOCUMENTS_HUB_ENTRIES.map((entry) => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("gives every entry a non-empty title and description", () => {
		const incomplete = DOCUMENTS_HUB_ENTRIES.filter(
			(entry) =>
				entry.title.trim().length === 0 ||
				entry.description.trim().length === 0,
		).map((entry) => entry.id);
		expect(incomplete).toEqual([]);
	});

	it("describes the rental application by what it collects", () => {
		// 66.3 FIX-06: TenantFlow runs no screening, so the printable application
		// promises applicant details, employment and references, and nothing else.
		const application = DOCUMENTS_HUB_ENTRIES.find(
			(entry) => entry.id === "rental-application",
		);
		expect(application?.description).toBe(
			"Collect applicant details, employment and references.",
		);
		const screening = DOCUMENTS_HUB_ENTRIES.filter((entry) =>
			/background/i.test(`${entry.title} ${entry.description}`),
		).map((entry) => entry.id);
		expect(screening).toEqual([]);
	});

	it("uses 6 distinct lucide icons", () => {
		// 65-UI-SPEC I-5: the four printables must be visually distinct. All four
		// template pages ship `FileText` today, so reusing one glyph across two
		// tiles is the live regression this pins against.
		const icons = DOCUMENTS_HUB_ENTRIES.map((entry) => entry.icon);
		expect(new Set(icons).size).toBe(6);
	});
});

describe("documents hub bands", () => {
	it("leaves the vault band untitled, because its heading is the vault entry", () => {
		// I-4: Band 1's <h2> renders DOCUMENTS_VAULT_ENTRY.title. A band title here
		// would be a second heading competing with it.
		const vaultBand = DOCUMENTS_HUB_BANDS.find((band) => band.id === "vault");
		expect(vaultBand).toBeDefined();
		expect(vaultBand?.title).toBeNull();
		expect(vaultBand?.description).toBeNull();
	});

	it("gives the build and printables bands a non-empty title", () => {
		const untitled = DOCUMENTS_HUB_BANDS.filter(
			(band) => band.id !== "vault" && (band.title ?? "").trim().length === 0,
		).map((band) => band.id);
		expect(untitled).toEqual([]);
	});

	it("gives every band a unique, non-empty heading id", () => {
		const missing = DOCUMENTS_HUB_BANDS.filter(
			(band) => band.headingId.trim().length === 0,
		).map((band) => band.id);
		expect(missing).toEqual([]);
		expect(new Set(DOCUMENTS_HUB_BANDS.map((b) => b.headingId)).size).toBe(
			DOCUMENTS_HUB_BANDS.length,
		);
	});
});

describe("documents hub hrefs reach real routes", () => {
	it.each(DOCUMENTS_HUB_ENTRIES.map((entry) => [entry.id, entry.href]))(
		"%s -> %s has a page.tsx on disk",
		(_id, href) => {
			// This is what refuses `/documents/templates`: that path holds only a
			// `components/` directory, has no page.tsx, and 404s in production
			// today. A tile pointing at it would be a dead door reading as a
			// shipped feature.
			expect(existsSync(join(cwd, OWNER_ROOT + href, "page.tsx"))).toBe(true);
		},
	);

	it("points no entry at the index itself", () => {
		const selfLinks = DOCUMENTS_HUB_ENTRIES.filter(
			(entry) => entry.href === "/documents",
		).map((entry) => entry.id);
		expect(selfLinks).toEqual([]);
	});

	it("keeps every href under /documents/", () => {
		const strays = DOCUMENTS_HUB_ENTRIES.filter(
			(entry) => !entry.href.startsWith("/documents/"),
		).map((entry) => `${entry.id} -> ${entry.href}`);
		expect(strays).toEqual([]);
	});
});

// Perfect-PR cycle 1 (fifth frozen state). globals.css @layer base carries
// `a:not([role="button"]):not(.button):not([class*="button"])
// :not([data-slot="button"])` with `text-decoration: underline #0000`, which
// turns visible on :hover via `text-decoration-color: currentColor` and
// propagates to in-flow block descendants. The tile, a plain Link with no role
// and no "button" substring, satisfies all four :not() guards, so it needs an
// explicit opt-out; the "Open the vault" CTA is a `Button asChild` link, whose
// `data-slot="button"` the rule skips (66.2-39 fix round 3, OD-3; pinned in
// button-link-base-rule.test.tsx), so it needs none.
//
// Source-scanned rather than rendered because that is this file's established
// idiom, and because the defect is a missing class rather than a wrong tree.
// Comment-stripped: both files EXPLAIN these base rules in prose, so a raw
// substring scan would match the explanation instead of the class. Module-scoped
// because two describe blocks below both read them.
const tileSource = stripComments(
	readFileSync(
		join(cwd, `${OWNER_ROOT}/documents/document-hub-tile.tsx`),
		"utf8",
	),
);
const pageSource = stripComments(readFileSync(join(cwd, HUB_INDEX), "utf8"));

describe("the phase's anchors and the global underline", () => {
	it("the whole-card tile link carries no-underline", () => {
		expect(tileSource).toContain("no-underline");
	});

	it("the Open the vault CTA is a Button-styled link, which the rule skips", () => {
		expect(pageSource).toMatch(
			/<Button asChild>\s*<Link href=\{DOCUMENTS_VAULT_ENTRY\.href\}>Open the vault<\/Link>/,
		);
	});

	// Non-vacuity: the tile meets the base rule's :not() guards, so the rule
	// really does match it and its opt-out is load-bearing rather than
	// belt-and-braces.
	it("the tile does not evade the base rule some other way", () => {
		expect(tileSource).not.toContain('role="button"');
		expect(tileSource).not.toContain("className={buttonVariants");
		expect(tileSource).not.toContain("data-slot");
	});
});

// The `@layer base` `p` rule in globals.css gives every bare `<p>` a 1rem
// bottom margin.
// Whether that is a defect depends entirely on the parent's box, so this is
// asserted per element rather than blanket-applied:
//
//   trapped (needs mb-0)   flex item, or last child of a padded box — the margin
//                          cannot collapse out, so it adds height
//   absorbed (must not)    plain block parent — the margin collapses out and an
//                          equal-or-larger space-y-* rung swallows it, so mb-0
//                          would be inert noise
//
// Both directions are pinned so a later "consistency" pass cannot flatten the
// distinction in either direction.
describe("the base p margin is zeroed exactly where the box traps it", () => {
	it("zeroes it on the printables band description (flex item wrapper)", () => {
		expect(pageSource).toMatch(
			/<p className="text-sm text-muted-foreground mb-0">\s*\{band\.description\}/,
		);
	});

	it("zeroes it on the tile description (last child of a padded anchor)", () => {
		expect(tileSource).toMatch(
			/<p className="text-sm text-muted-foreground mb-0">\{entry\.description\}<\/p>/,
		);
	});

	it("leaves it alone where a block parent lets it collapse", () => {
		// VaultBand's description and the page header's subtitle. Both sit in plain
		// block parents inside space-y-4 / space-y-8 respectively.
		expect(pageSource).toContain(
			'<p className="text-sm text-muted-foreground">',
		);
		expect(pageSource).toMatch(
			/<p className="text-sm text-muted-foreground">\{PAGE_SUBTITLE\}<\/p>/,
		);
	});
});

/** D-04 / D-06: the landing stays a data-free Server Component. */
const HUB_INDEX_FORBIDDEN: readonly { name: string; pattern: RegExp }[] = [
	{ name: 'client directive ("use client")', pattern: /["']use client["']/ },
	{ name: "useQuery", pattern: /\buseQuery\b/ },
	{ name: "useState", pattern: /\buseState\b/ },
	{ name: "useEffect", pattern: /\buseEffect\b/ },
	{ name: "createClient", pattern: /\bcreateClient\b/ },
	{ name: "supabase import", pattern: /from\s+["'][^"']*supabase[^"']*["']/ },
	{ name: "permanentRedirect", pattern: /\bpermanentRedirect\b/ },
	{ name: "redirect", pattern: /\bredirect\b/ },
	{
		name: "next/navigation import",
		pattern: /from\s+["']next\/navigation["']/,
	},
];

/**
 * Paired positives. Without them the whole group passes against an empty file:
 * every absence assertion is vacuously true on zero bytes.
 */
const HUB_INDEX_REQUIRED: readonly string[] = [
	"export default function",
	"<h1",
	'from "./documents-hub-entries"',
	"<DocumentHubTile",
	"Open the vault",
	// 65-02: the single client island, pinned as usage AND import. Both halves
	// are load-bearing, and both are checked against COMMENT-STRIPPED source —
	// the doc block above `DocumentsPage` names the component in prose.
	"<RecentDocumentsPanel",
	'from "./recent-documents-panel"',
];

const strippedHubIndex = stripComments(
	readFileSync(join(cwd, HUB_INDEX), "utf8"),
);

describe("D-04/D-06 the /documents landing is a Server Component", () => {
	it("actually scanned a non-empty file", () => {
		// Guards against a silently-empty or comment-only scan, which is how this
		// class of test goes vacuous. `reports-hub-purity.test.ts` carries the
		// equivalent self-check for the same reason.
		expect(strippedHubIndex.length).toBeGreaterThan(200);
	});

	it("carries no client directive, hook, database client or navigation redirect", () => {
		expect(matchNames(strippedHubIndex, HUB_INDEX_FORBIDDEN)).toEqual([]);
	});

	it.each(HUB_INDEX_REQUIRED)(
		"still composes the hub: contains %s",
		(needle) => {
			expect(strippedHubIndex).toContain(needle);
		},
	);
});

describe("the purity detector itself fires", () => {
	it.each([
		["client directive", '"use client";'],
		["query hook", "const { data } = useQuery(opts);"],
		["local state", "const [x, setX] = useState(0);"],
		["effect hook", "useEffect(() => {}, []);"],
		["database client", "const supabase = createClient();"],
		[
			"supabase import",
			'import { createBrowserClient } from "#lib/supabase/client";',
		],
		["the reinstated 308", 'permanentRedirect("/documents/vault");'],
		["a soft redirect", 'redirect("/documents/vault");'],
		["navigation import", 'import { redirect } from "next/navigation";'],
	])("flags %s", (_label, source) => {
		expect(matchNames(source, HUB_INDEX_FORBIDDEN).length).toBeGreaterThan(0);
	});

	it("does not flag a comment that merely documents the reversal", () => {
		const source = [
			"// The old file answered with a 308 and named permanentRedirect.",
			"/* It imported redirect from next/navigation and called useState. */",
			"export default function DocumentsPage() {}",
		].join("\n");
		expect(matchNames(stripComments(source), HUB_INDEX_FORBIDDEN)).toEqual([]);
	});
});

describe("SC-2 reversing the 308 adds no redirect anywhere", () => {
	it("leaves the Phase 56 reporting map at exactly 7 entries", () => {
		// The length pin is what stops the /documents assertion below passing on an
		// emptied array. It must be asserted against the array in TypeScript and
		// never against a grep: `grep -c "source:"` over reporting-redirects.ts
		// returns 9, because the `readonly source: string` interface field and a
		// prose "as a source:" in the header both match.
		expect(REPORTING_REDIRECTS).toHaveLength(7);
	});

	it("adds no /documents source or destination", () => {
		const touchesDocuments = REPORTING_REDIRECTS.filter(
			(rule) =>
				rule.source === "/documents" ||
				rule.source.startsWith("/documents/") ||
				rule.destination === "/documents" ||
				rule.destination.startsWith("/documents/"),
		).map((rule) => `${rule.source} -> ${rule.destination}`);
		expect(touchesDocuments).toEqual([]);
	});
});
