import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEGAL_ENTITY_NAME, MAILING_ADDRESS_LINES } from "#lib/legal/company";

const read = (file: string) =>
	readFileSync(`supabase/functions/${file}`, "utf8");

/** Commercial email must say where mail reaches us; the trial emails do. */
describe("our mailing address in email", () => {
	it("is the one the Terms give, shown where it is asked for", () => {
		const layout = read("_shared/email-layout.ts");
		expect(layout).toContain(
			`const POSTAL_ADDRESS =\n\t"${[LEGAL_ENTITY_NAME, ...MAILING_ADDRESS_LINES].join(", ")}";`,
		);
		expect(layout).toMatch(
			/options\.postalAddress \? `<p [^`]*\$\{POSTAL_ADDRESS\}<\/p>/,
		);
	});

	it("is asked for by the trial emails", () => {
		expect(read("trial-lifecycle/index.ts")).toContain("postalAddress: true");
	});
});
