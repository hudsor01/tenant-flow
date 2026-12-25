/**
 * Which states get a due date, and how it is counted (66.6 DEP-03, D-11). The
 * list is pinned: a state joins it only after its statute is read and its
 * count found to start at move-out or later.
 */
import { describe, expect, it } from "vitest";
import {
	type StateDeposit,
	stateData,
} from "#app/resources/security-deposit-reference-card/deposit-data";
import { depositDueDate, stateDepositRule } from "../state-deposit-rule";

const rule = (code: string): StateDeposit => {
	const found = stateDepositRule(code);
	if (!found) throw new Error(`no rule for ${code}`);
	return found;
};

describe("the states with a due date", () => {
	it("are the fifteen whose count starts at move-out or later", () => {
		expect(
			Object.fromEntries(
				stateData
					.filter((state) => state.daysFromMoveOut !== undefined)
					.map((state) => [state.abbr, state.daysFromMoveOut]),
			),
		).toEqual({
			AL: 60,
			CA: 21,
			GA: 30,
			MI: 30,
			NY: 14,
			ND: 30,
			OH: 30,
			OR: 31,
			RI: 20,
			TX: 30,
			UT: 30,
			VT: 14,
			VA: 45,
			WA: 30,
			WI: 21,
		});
	});

	it("count the same days the rule prints, and that is all it prints", () => {
		for (const state of stateData)
			if (state.daysFromMoveOut !== undefined)
				expect(state.returnDeadline, state.abbr).toBe(
					`${state.daysFromMoveOut} days`,
				);
	});
});

describe("stateDepositRule", () => {
	it("finds a state by its code, and nothing for an unknown one", () => {
		expect(rule(" tx ").state).toBe("Texas");
		expect(stateDepositRule("SY")).toBeNull();
		expect(stateDepositRule("")).toBeNull();
		expect(stateDepositRule(null)).toBeNull();
	});
});

describe("depositDueDate", () => {
	it("counts calendar days with move-out as day zero", () => {
		expect(depositDueDate(rule("CA"), "2026-12-20")).toBe("2027-01-10");
		expect(depositDueDate(rule("TX"), "2028-01-31")).toBe("2028-03-01");
		// Across the clock change on 2026-03-08.
		expect(depositDueDate(rule("NY"), "2026-03-01")).toBe("2026-03-15");
	});

	it("gives none without a day, or where the count can start sooner", () => {
		expect(depositDueDate(rule("TX"), null)).toBeNull();
		for (const code of ["PA", "MA", "AZ", "FL", "TN"])
			expect(depositDueDate(rule(code), "2026-12-01"), code).toBeNull();
	});
});
