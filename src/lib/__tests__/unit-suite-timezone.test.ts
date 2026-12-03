/**
 * vitest.config.ts pins the suite to America/Chicago in the main process, so
 * every worker shares it. The owner-local-day tests (66.3.1) set the clock to
 * 23:30 CST, when the UTC date is already tomorrow: on a UTC host they would
 * assert nothing about the owner's day. This fails if the zone stops applying.
 */
import { describe, expect, it } from "vitest";

describe("the unit suite's time zone", () => {
	it("is America/Chicago in every worker", () => {
		expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
			"America/Chicago",
		);
		// 03:30 UTC on Dec 2 is 21:30 on Dec 1 in Chicago.
		const instant = new Date(Date.UTC(2026, 11, 2, 3, 30));
		expect(instant.getDate()).toBe(1);
		expect(instant.getHours()).toBe(21);
	});
});
