import { describe, expect, it } from "vitest";
import type { ConditionRating } from "#types/sections/inspections";
import {
	canTurnOver,
	flaggedRooms,
	openSteps,
	type TurnoverInspection,
	type TurnoverRoom,
	turnoverProgress,
} from "../turnover-steps";

const room = (
	condition: ConditionRating,
	repairStatus?: string,
): TurnoverRoom => ({
	id: condition,
	name: condition,
	condition,
	notes: null,
	repair: repairStatus ? { id: "r", status: repairStatus } : null,
});
const inspection = (
	status: TurnoverInspection["status"],
	...rooms: TurnoverRoom[]
): TurnoverInspection => ({ id: "i", status, rooms });
const progress = (over: Partial<Parameters<typeof turnoverProgress>[0]> = {}) =>
	turnoverProgress({
		inspection: null,
		movedOutOn: null,
		depositAgreed: 1000,
		depositEntries: 0,
		depositHeld: 0,
		...over,
	});

describe("turnover steps", () => {
	it("is for a lease a tenant can move out of", () => {
		expect(
			["active", "ended", "terminated", "expired"].every(canTurnOver),
		).toBe(true);
		expect(["draft", "pending_signature", "inactive"].some(canTurnOver)).toBe(
			false,
		);
	});

	it("lists fair, poor and damaged rooms, and any with a repair", () => {
		const rooms = flaggedRooms(
			inspection(
				"completed",
				room("excellent"),
				room("good", "open"),
				room("fair"),
				room("poor"),
				room("damaged"),
			),
		);
		expect(rooms.map((r) => r.condition)).toEqual([
			"good",
			"fair",
			"poor",
			"damaged",
		]);
	});

	it("counts repairs done once every poor or damaged room's is closed", () => {
		const repaired = (...rooms: TurnoverRoom[]) =>
			progress({ inspection: inspection("completed", ...rooms) }).repaired;
		expect(repaired()).toBe(true);
		expect(repaired(room("fair"))).toBe(true);
		expect(repaired(room("poor"))).toBe(false);
		expect(repaired(room("damaged", "in_progress"))).toBe(false);
		expect(
			repaired(room("damaged", "completed"), room("poor", "cancelled")),
		).toBe(true);
		expect(progress({ inspection: inspection("in_progress") })).toMatchObject({
			inspected: false,
			repaired: false,
		});
	});

	it("settles a deposit that was all kept or returned, or never agreed", () => {
		expect(progress().depositSettled).toBe(false);
		expect(progress({ depositAgreed: 0 }).depositSettled).toBe(true);
		expect(
			progress({ depositEntries: 2, depositHeld: 50 }).depositSettled,
		).toBe(false);
		expect(progress({ depositEntries: 2 }).depositSettled).toBe(true);
	});

	it("counts the steps still open", () => {
		expect(openSteps(progress())).toBe(4);
		expect(
			openSteps(
				progress({
					movedOutOn: "2026-12-01",
					inspection: inspection("finalized"),
					depositEntries: 1,
				}),
			),
		).toBe(0);
	});
});
