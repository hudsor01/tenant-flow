import { PostgrestError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("#lib/sentry-lazy", () => ({ captureException }));

import {
	handlePostgrestError,
	isPostgrestNotFound,
} from "#lib/postgrest-error-handler";

/** A PostgrestError as supabase-js returns it. */
function postgrestError(code: string, details: string) {
	return new PostgrestError({
		code,
		details,
		hint: "",
		message: "Cannot coerce the result to a single JSON object",
	});
}

const NO_ROW = postgrestError("PGRST116", "The result contains 0 rows");
const TWO_ROWS = postgrestError("PGRST116", "The result contains 2 rows");

describe("isPostgrestNotFound", () => {
	it("is true for a .single() read that found no row", () => {
		expect(isPostgrestNotFound(NO_ROW)).toBe(true);
	});

	it("is false for a .single() read that found more than one row (a query bug)", () => {
		expect(isPostgrestNotFound(TWO_ROWS)).toBe(false);
		expect(
			isPostgrestNotFound(
				postgrestError("PGRST116", "The result contains 10 rows"),
			),
		).toBe(false);
	});

	it("is false for every other error and non-error", () => {
		for (const value of [
			postgrestError("42703", "column i.amount_due does not exist"),
			postgrestError("PGRST301", "JWT expired"),
			{ code: "PGRST116", details: null },
			new Error("The result contains 0 rows"),
			null,
			undefined,
			"PGRST116",
		]) {
			expect(isPostgrestNotFound(value)).toBe(false);
		}
	});
});

describe("handlePostgrestError", () => {
	beforeEach(() => captureException.mockClear());

	it("throws a not-found error without reporting it", () => {
		expect(() => handlePostgrestError(NO_ROW, "properties")).toThrow(
			expect.objectContaining({ code: "PGRST116" }),
		);
		expect(captureException).not.toHaveBeenCalled();
	});

	it("reports and throws every other PostgREST error", () => {
		const error = postgrestError("42703", "column i.amount_due does not exist");
		expect(() => handlePostgrestError(error, "billing.history")).toThrow(
			expect.objectContaining({ code: "42703" }),
		);
		expect(captureException).toHaveBeenCalledWith(
			expect.objectContaining({
				message: expect.stringContaining("PostgREST error in billing.history"),
			}),
			expect.objectContaining({
				extra: expect.objectContaining({ code: "42703" }),
			}),
		);
	});

	it("still reports a .single() read that found several rows", () => {
		expect(() => handlePostgrestError(TWO_ROWS, "properties")).toThrow();
		expect(captureException).toHaveBeenCalledTimes(1);
	});
});
