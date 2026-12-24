/**
 * The StartTrial and Subscribe events (phase 66.8, CAMP-04): who is reported,
 * and exactly what Meta is sent.
 */

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	billingEventEmail,
	buildBillingEvent,
} from "../_shared/meta-capi-event";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

describe("billingEventEmail", () => {
	it("gives the email of an account that said yes", () => {
		expect(
			billingEventEmail({
				email: "owner@example.com",
				user_metadata: { ad_measurement: true },
			}),
		).toBe("owner@example.com");
	});

	it.each([
		["no account", null],
		["a saved no", { email: "a@example.com", user_metadata: { ad_measurement: false } }],
		["no saved choice", { email: "a@example.com", user_metadata: {} }],
		["no metadata", { email: "a@example.com" }],
		["a yes that is not a Boolean", { email: "a@example.com", user_metadata: { ad_measurement: "true" } }],
		["no email", { email: "", user_metadata: { ad_measurement: true } }],
	])("gives nothing for %s", (_name, account) => {
		expect(billingEventEmail(account)).toBeNull();
	});
});

describe("buildBillingEvent", () => {
	it("sends a trial start with the hashed email and no value", async () => {
		expect(
			await buildBillingEvent(
				{ name: "StartTrial", subscriptionId: "sub_1" },
				" Owner@Example.com ",
				1_798_000_000,
			),
		).toEqual({
			event_name: "StartTrial",
			event_time: 1_798_000_000,
			event_id: sha("start_trial:sub_1"),
			action_source: "system_generated",
			user_data: { em: [sha("owner@example.com")] },
		});
	});

	it("sends a first payment with its value in dollars", async () => {
		expect(
			await buildBillingEvent(
				{ name: "Subscribe", userId: "u1", value: 19 },
				"owner@example.com",
				1_798_000_000,
			),
		).toEqual({
			event_name: "Subscribe",
			event_time: 1_798_000_000,
			event_id: sha("subscribe:u1"),
			action_source: "system_generated",
			user_data: { em: [sha("owner@example.com")] },
			custom_data: { value: 19, currency: "USD" },
		});
	});
});
