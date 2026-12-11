/**
 * parseInput: the one mutationFn input check (66.4-22 review finding 10).
 * The expense, recurring expense and rent ledger factories each carried
 * their own copy; the scan below keeps a fourth from appearing.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseInput } from "../parse-input";

const schema = z.object({
	amount: z.number({ error: "Enter the amount" }),
	name: z.string({ error: "Enter a name" }),
});

describe("parseInput", () => {
	it("returns the parsed value", () => {
		expect(parseInput(schema, { amount: 12.5, name: "Roof" })).toEqual({
			amount: 12.5,
			name: "Roof",
		});
	});

	it("applies the schema's transforms", () => {
		expect(parseInput(z.string().trim(), "  Roof  ")).toBe("Roof");
	});

	it("throws one Error joining every issue's message", () => {
		expect(() => parseInput(schema, {})).toThrow(
			new Error("Enter the amount Enter a name"),
		);
	});

	it("is the only copy of the helper under src/", () => {
		const files = execFileSync(
			"git",
			["grep", "-l", "issues.map((issue) => issue.message).join", "--", "src"],
			{ encoding: "utf8" },
		)
			.trim()
			.split("\n")
			.filter((file) => !file.includes("__tests__"));
		expect(files).toEqual(["src/lib/validation/parse-input.ts"]);
		for (const file of [
			"src/hooks/api/query-keys/expense-mutation-options.ts",
			"src/hooks/api/query-keys/expense-recurrence-keys.ts",
			"src/hooks/api/query-keys/rent-ledger-mutation-options.ts",
		]) {
			expect(readFileSync(file, "utf8")).toContain(
				'import { parseInput } from "#lib/validation/parse-input";',
			);
		}
	});
});
