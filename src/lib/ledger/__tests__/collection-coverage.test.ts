/**
 * The Dashboard grades its collection rate only when at least 80% of the
 * month's leases track rent (fix list P0-2), so one tracked lease of six
 * never grades a portfolio "Excellent".
 */
import { describe, expect, it } from "vitest";
import { hasEnoughTrackedLeases } from "#lib/ledger/collection-coverage";

describe("hasEnoughTrackedLeases", () => {
	it.each([
		[0, 0, false],
		[1, 0, true],
		[4, 1, true],
		[3, 1, false],
		[13, 3, true],
		[12, 4, false],
		[5, 1, true],
		[1, 5, false],
		[16, 0, true],
	])(
		"%i tracked and %i untracked is enough: %s",
		(tracked, untracked, enough) => {
			expect(hasEnoughTrackedLeases(tracked, untracked)).toBe(enough);
		},
	);
});
