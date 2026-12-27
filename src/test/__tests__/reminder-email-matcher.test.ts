/**
 * The pricing tests' two email readers (#test/utils/reminder-email-matcher).
 *
 * namesReminderEmail reads words, not meaning, so these tables are what it
 * catches. Each "pins" row has one of its email words and one of its
 * reminder or alert words, and no other of either, so a matcher without that
 * word fails the row. Among the wordings it catches are three it once
 * missed: "Past-due rent emails", "Lease expiration emails" and "Email
 * notifications for unpaid rent". It passes over a reminder word with no
 * email word, an email word with no reminder word, and a word that only
 * contains one: "email" at the end of "voicemail", "late" at the end of
 * "template" and at the start of "latest".
 *
 * namesEmail holds every line with "email", "e-mail" or "inbox" in it: the
 * pricing tests pin those lines as closed sets.
 */

import { describe, expect, it } from "vitest";
import {
	namesEmail,
	namesReminderEmail,
} from "#test/utils/reminder-email-matcher";

describe("namesReminderEmail", () => {
	it.each([
		// One email word each, with "remind".
		["email", "Rent reminders by email"],
		["e-mail", "E-mail rent reminders"],
		["inbox", "Rent reminders to your inbox"],
		// One reminder or alert word each, with "email".
		["alert", "Rent alerts by email"],
		["notif", "Rent-day notifications by email"],
		["overdue", "Overdue-rent emails"],
		["unpaid", "Unpaid-rent emails"],
		["renew", "Lease renewal emails"],
		["expir", "Lease expiration emails"],
		["late", "Late-rent emails"],
		["due", "Past-due rent emails"],
	])("pins %s: catches %s", (_word, line) => {
		expect(namesReminderEmail(line)).toBe(true);
	});

	it.each([
		"Renewal, key date and late-rent reminders by email",
		"Late-rent alerts by email",
		"Renewal reminders by email",
		"Overdue-rent alerts to your inbox",
		"Email notifications for unpaid rent",
	])("catches %s", (line) => {
		expect(namesReminderEmail(line)).toBe(true);
	});

	it.each([
		"Email support",
		"Priority email support",
		"In-app late-rent alerts",
		"In-app renewal reminders",
		"Paid and late tags",
		"Lease template builder with PDF download",
		"Email a lease template",
		"Product updates and the latest news by email",
		"Voicemail rent reminders",
	])("passes over %s", (line) => {
		expect(namesReminderEmail(line)).toBe(false);
	});
});

describe("namesEmail", () => {
	it.each([
		["email", "Email support"],
		["e-mail", "E-mail rent reminders"],
		["inbox", "Overdue-rent alerts to your inbox"],
	])("pins %s: holds %s", (_word, line) => {
		expect(namesEmail(line)).toBe(true);
	});

	it.each([
		"In-app late-rent alerts",
		"In-app renewal reminders",
		"25 lease e-signs per month",
		"Rent roll CSV and PDF export",
	])("passes over %s", (line) => {
		expect(namesEmail(line)).toBe(false);
	});
});
