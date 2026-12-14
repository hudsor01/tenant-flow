/**
 * The lease template's "entered into on" date and default start date are the
 * owner's local day when the context is built (66.3.1). They were the UTC day
 * of module load: a day ahead after 18:00 CST, and fixed for the tab's life.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultContext } from "../lease-template";

describe("the lease template's default dates", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("are the owner's local day at 23:30 CST, when UTC is already tomorrow", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
		expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-02");

		const context = createDefaultContext();
		expect(context.formattedDateGenerated).toBe("Dec 1, 2026");
		expect(context.leasestart_dateISO).toBe("2026-12-01");
		expect(context.leasestart_dateFormatted).toBe("Dec 1, 2026");
	});

	it("follow the day the context is built on, not the day the module loaded", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 1, 12, 0));
		expect(createDefaultContext().formattedDateGenerated).toBe("Dec 1, 2026");
		vi.setSystemTime(new Date(2026, 11, 2, 9, 0));
		expect(createDefaultContext().formattedDateGenerated).toBe("Dec 2, 2026");
	});

	it("keep a start date the owner entered", () => {
		const context = createDefaultContext({ leasestart_dateISO: "2027-01-15" });
		expect(context.leasestart_dateISO).toBe("2027-01-15");
		expect(context.leasestart_dateFormatted).toBe("Jan 15, 2027");
	});
});
