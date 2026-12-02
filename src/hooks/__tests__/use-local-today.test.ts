/**
 * Pin {@link useLocalToday} (66.3.1, DATE-01): the owner's LOCAL calendar day,
 * which rolls over at local midnight and when a sleeping tab becomes visible.
 *
 * TZ is pinned to America/Chicago so the local-vs-UTC distinction holds on a
 * runner whose zone is UTC: at 23:30 CST on Dec 1 the UTC day is already Dec 2.
 */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocalToday } from "#hooks/use-local-today";

describe("useLocalToday", () => {
	beforeEach(() => {
		vi.stubEnv("TZ", "America/Chicago");
		// The zone took effect: 03:30 UTC on Dec 2 is still Dec 1 in Chicago.
		expect(new Date(Date.UTC(2026, 11, 2, 3, 30)).getDate()).toBe(1);
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	});

	it("returns the local day, not the UTC day", () => {
		expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-02");
		const { result } = renderHook(() => useLocalToday());
		expect(result.current).toBe("2026-12-01");
	});

	it("rolls over just after local midnight", () => {
		const { result } = renderHook(() => useLocalToday());
		expect(result.current).toBe("2026-12-01");
		act(() => {
			vi.advanceTimersByTime(29 * 60 * 1000);
		});
		expect(result.current).toBe("2026-12-01");
		act(() => {
			vi.advanceTimersByTime(2 * 60 * 1000);
		});
		expect(result.current).toBe("2026-12-02");
	});

	it("re-arms the timer after a rollover", () => {
		const { result } = renderHook(() => useLocalToday());
		act(() => {
			vi.advanceTimersByTime(31 * 60 * 1000);
		});
		expect(result.current).toBe("2026-12-02");
		act(() => {
			vi.advanceTimersByTime(24 * 60 * 60 * 1000);
		});
		expect(result.current).toBe("2026-12-03");
	});

	it("resyncs when the tab becomes visible after sleeping past midnight", () => {
		const { result } = renderHook(() => useLocalToday());
		// A laptop asleep: the clock jumps, no timer fires.
		vi.setSystemTime(new Date(2026, 11, 3, 9, 0));
		expect(result.current).toBe("2026-12-01");
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
		expect(result.current).toBe("2026-12-03");
		// One timer, re-armed from the new time for the next midnight.
		expect(vi.getTimerCount()).toBe(1);
		act(() => {
			vi.advanceTimersByTime(15 * 60 * 60 * 1000 + 1000);
		});
		expect(result.current).toBe("2026-12-04");
	});

	it("clears its timer and listener on unmount", () => {
		const removeListener = vi.spyOn(document, "removeEventListener");
		const { unmount } = renderHook(() => useLocalToday());
		expect(vi.getTimerCount()).toBe(1);
		unmount();
		expect(vi.getTimerCount()).toBe(0);
		expect(removeListener).toHaveBeenCalledWith(
			"visibilitychange",
			expect.any(Function),
		);
		removeListener.mockRestore();
	});
});
