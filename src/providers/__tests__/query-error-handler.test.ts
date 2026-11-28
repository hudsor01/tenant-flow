import { describe, expect, it } from "vitest";
import { createLogger } from "#lib/frontend-logger";
import { createQueryErrorHandlers } from "../query-error-handler";

// The retry decision never logs; the logger is only its handlers' dependency.
const { retry } = createQueryErrorHandlers(
	createLogger({ component: "query-error-handler.test" }),
);

function postgrestError(code: string) {
	return { code, details: "", hint: "", message: "x" };
}

describe("query retry — PostgREST's own codes", () => {
	it("never retries a .single() read that found no row (PGRST116)", () => {
		expect(retry(0, postgrestError("PGRST116"))).toBe(false);
	});

	it("never retries request, schema-cache or JWT errors (PGRST1xx-3xx)", () => {
		for (const code of ["PGRST100", "PGRST202", "PGRST204", "PGRST301"]) {
			expect(retry(0, postgrestError(code)), code).toBe(false);
		}
	});

	it("retries a connection failure (PGRST0xx)", () => {
		expect(retry(0, postgrestError("PGRST000"))).toBe(true);
		expect(retry(0, postgrestError("PGRST003"))).toBe(true);
	});
});

describe("query retry — the rest of the decision", () => {
	it("stops after three failures", () => {
		expect(retry(3, postgrestError("PGRST000"))).toBe(false);
	});

	it("never retries client classes or an aborted request", () => {
		expect(retry(0, postgrestError("42703"))).toBe(false);
		expect(retry(0, postgrestError("404"))).toBe(false);
		expect(retry(0, new DOMException("aborted", "AbortError"))).toBe(false);
	});

	it("retries server-side codes and unknown errors", () => {
		expect(retry(0, postgrestError("57014"))).toBe(true);
		expect(retry(0, new Error("network"))).toBe(true);
	});
});
