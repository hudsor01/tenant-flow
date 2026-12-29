/**
 * The storage-metering RLS test runs against production and flips the live
 * storage limits switch. Its hooks used to leave the switch off, so every CI
 * run turned the limits off for every owner (found 2026-12-29). Each hook must
 * end with the switch on, and only the flag-off case may turn it off.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(
	join(process.cwd(), "tests/integration/rls/storage-metering.rls.test.ts"),
	"utf8",
);

/** What is wrong with how the source leaves the switch; empty when nothing. */
function problems(source: string): string[] {
	const suite = source.slice(source.indexOf("async function setFlag"));
	const found: string[] = [];
	for (const hook of ["beforeAll", "afterEach", "afterAll"]) {
		const body = suite.match(
			new RegExp(
				`\\n\\t\\t${hook}\\(async \\(\\) => \\{\\n([\\s\\S]*?)\\n\\t\\t\\}\\);`,
			),
		)?.[1];
		const last = [...(body ?? "").matchAll(/setFlag\("(\w+)"\)/g)].at(-1)?.[1];
		if (last !== "true") found.push(`${hook} leaves ${last ?? "nothing"}`);
	}
	const off = suite.match(/setFlag\("false"\)/g)?.length ?? 0;
	if (off !== 1) found.push(`${off} calls turn it off`);
	return found;
}

describe("the storage-metering test leaves the live limits on", () => {
	it("ends every hook with the switch on", () => {
		expect(problems(SOURCE)).toEqual([]);
	});

	it.each(["beforeAll", "afterEach", "afterAll"])(
		"fails when %s leaves it off (negative control)",
		(hook) => {
			const start = SOURCE.indexOf(
				`\n\t\t${hook}(async`,
				SOURCE.indexOf("async function setFlag"),
			);
			const broken =
				SOURCE.slice(0, start) +
				SOURCE.slice(start).replace('setFlag("true")', 'setFlag("false")');
			expect(problems(broken)).toContain(`${hook} leaves false`);
		},
	);
});
