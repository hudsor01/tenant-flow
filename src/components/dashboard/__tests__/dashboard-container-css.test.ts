// @vitest-environment node
/**
 * Compile proof for the dashboard's container-keyed trends grid (CP-4
 * follow-up).
 *
 * The Revenue / Occupancy / Needs attention row (Quick Actions until the
 * 2026-12-12 dashboard audit) used to switch to four columns
 * at the `lg` viewport breakpoint. The dashboard's content width also depends
 * on the sidebar, so at 1024px with the rail expanded a quarter column was
 * 158px and the quick actions overflowed their card. The row now keys on the
 * dashboard's own width through the named `dashboard` container. This file
 * compiles the real `src/app/globals.css` with Tailwind's engine, like
 * quick-actions-dock-css.test.ts, and proves every class is extracted from the
 * dashboard sources, compiles to the container query and is canonical.
 */
import { describe, expect, it } from "vitest";
import {
	loadProjectTailwindEngine,
	type TailwindEngine,
} from "#test/utils/tailwind-engine";

const ENGINE_TIMEOUT_MS = 30_000;

let projectEnginePromise: Promise<TailwindEngine> | undefined;

function projectEngine(): Promise<TailwindEngine> {
	if (projectEnginePromise === undefined) {
		projectEnginePromise = loadProjectTailwindEngine();
	}
	return projectEnginePromise;
}

const CONTAINER_QUERY_CANDIDATES = [
	"@4xl/dashboard:grid-cols-4",
	"@4xl/dashboard:col-span-1",
	"@4xl/dashboard:col-span-2",
] as const;

describe("dashboard trends grid keys on the dashboard container", () => {
	it(
		"extracts, compiles and keeps every container class canonical",
		async () => {
			const engine = await projectEngine();
			for (const candidate of [
				"@container/dashboard",
				...CONTAINER_QUERY_CANDIDATES,
			]) {
				expect(engine.candidates).toContain(candidate);
				expect(
					engine.designSystem.candidatesToCss([candidate])[0] ?? null,
				).not.toBeNull();
				expect(
					engine.designSystem.canonicalizeCandidates([candidate], {
						rem: 16,
					})[0],
				).toBe(candidate);
			}
		},
		ENGINE_TIMEOUT_MS,
	);

	it(
		"declares the named inline-size container and the 56rem query",
		async () => {
			const engine = await projectEngine();
			const [container] = engine.designSystem.candidatesToCss([
				"@container/dashboard",
			]);
			expect(container).toContain("container-type: inline-size");
			expect(container).toContain("container-name: dashboard");
			for (const candidate of CONTAINER_QUERY_CANDIDATES) {
				const [css] = engine.designSystem.candidatesToCss([candidate]);
				expect(css).toContain("@container dashboard (width >= 56rem)");
			}
			const [grid] = engine.designSystem.candidatesToCss([
				"@4xl/dashboard:grid-cols-4",
			]);
			expect(grid).toContain(
				"grid-template-columns: repeat(4, minmax(0, 1fr))",
			);
		},
		ENGINE_TIMEOUT_MS,
	);
});

describe("KPI grid declares its container through a utility", () => {
	it(
		"compiles @container/kpi-bento to the named inline-size container",
		async () => {
			const engine = await projectEngine();
			expect(engine.candidates).toContain("@container/kpi-bento");
			expect(
				engine.designSystem.canonicalizeCandidates(["@container/kpi-bento"], {
					rem: 16,
				})[0],
			).toBe("@container/kpi-bento");
			const [container] = engine.designSystem.candidatesToCss([
				"@container/kpi-bento",
			]);
			expect(container).toContain("container-type: inline-size");
			expect(container).toContain("container-name: kpi-bento");
		},
		ENGINE_TIMEOUT_MS,
	);
});

// QA 2026-11-29 F43, 2026-12-12 audit and visual QA: the bento row holds
// four tiles in one, two or four columns (an auto-fit track left the fourth
// alone under three at 1280px), and once two sit side by side every row is the
// tallest tile's height. The tile's p-6 waits for 60rem of the grid, where a
// quarter still holds a seven-figure value.
describe("KPI grid steps 1, 2, 4 columns and gives its rows one height", () => {
	const CASES = [
		[
			"@min-[30rem]/kpi-row:grid-cols-2",
			/@container kpi-row \(width >= 30rem\)/,
			"grid-template-columns: repeat(2, minmax(0, 1fr))",
		],
		[
			"@4xl/kpi-row:grid-cols-4",
			/@container kpi-row \(width >= 56rem\)/,
			"grid-template-columns: repeat(4, minmax(0, 1fr))",
		],
		[
			"@min-[30rem]/kpi-row:auto-rows-fr",
			/@container kpi-row \(width >= 30rem\)/,
			"grid-auto-rows: minmax(0, 1fr)",
		],
		[
			"@min-[60rem]/kpi-bento:p-6",
			/@container kpi-bento \(width >= 60rem\)/,
			"padding: calc(var(--spacing) * 6)",
		],
	] as const;

	it(
		"extracts, compiles and keeps every class canonical",
		async () => {
			const engine = await projectEngine();
			for (const [candidate, query, declaration] of CASES) {
				expect(engine.candidates).toContain(candidate);
				expect(
					engine.designSystem.canonicalizeCandidates([candidate], {
						rem: 16,
					})[0],
				).toBe(candidate);
				const [css] = engine.designSystem.candidatesToCss([candidate]);
				expect(css, candidate).toMatch(query);
				expect(css, candidate).toContain(declaration);
			}
		},
		ENGINE_TIMEOUT_MS,
	);
});
