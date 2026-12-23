import { describe, expect, it } from "vitest";
import { formatPhone, phoneInputValue } from "../phone";

describe("formatPhone", () => {
	it.each([
		["5125550142", "(512) 555-0142"],
		["512.555.0142", "(512) 555-0142"],
		["512-555-0142", "(512) 555-0142"],
		["(512) 555-0142", "(512) 555-0142"],
		[" 15125550142 ", "(512) 555-0142"],
		["+1 512 555 0142", "(512) 555-0142"],
		["+15125550142", "(512) 555-0142"],
	])("reads the US number %s as %s", (raw, expected) => {
		expect(formatPhone(raw)).toBe(expected);
	});

	it.each([
		["512-555-0142 ext 4", "512-555-0142 ext 4"],
		["+44 20 7946 0958", "+44 20 7946 0958"],
		["+52 55 1234 5678", "+52 55 1234 5678"],
		["555-0142", "555-0142"],
		["  ", ""],
	])("leaves %s as typed", (raw, expected) => {
		expect(formatPhone(raw)).toBe(expected);
	});
});

describe("phoneInputValue", () => {
	it.each([
		["+15125550142", "(512) 555-0142"],
		["+442079460958", "+442079460958"],
		[null, ""],
		[undefined, ""],
	])("fills an edit form from %s with %s", (stored, expected) => {
		expect(phoneInputValue(stored)).toBe(expected);
	});
});
