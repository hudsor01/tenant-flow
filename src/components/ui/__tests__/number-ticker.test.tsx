/**
 * NumberTicker Component Tests
 *
 * Regression tests for CRIT-02 (homepage stats rendering "0" instead of animating).
 * Trigger: IntersectionObserverMock fires isIntersecting=true synchronously on observe();
 * we then advance fake timers to drive the rAF chain to completion and assert the final
 * displayed value matches the target.
 *
 * @vitest-environment jsdom
 */

import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectConsole } from "#test/utils/expect-console";
import { render } from "#test/utils/test-render";
import { NumberTicker } from "../number-ticker";

describe("NumberTicker", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("renders the start value on mount before animation completes", () => {
		render(<NumberTicker value={5} />);
		expect(screen.getByText("0")).toBeInTheDocument();
	});

	it("animates to the target value after duration elapses (CRIT-02 regression)", async () => {
		render(<NumberTicker value={5} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2100);
		});
		expect(screen.getByText("5")).toBeInTheDocument();
	});

	// Fix list P2-11: a capture taken mid-count showed "74.9%" and "$8,341".
	// Every ticker counts for the same 400 ms, where the cards asked for 1 to 2
	// seconds; no caller sets a length (the prop is gone, so tsc refuses one).
	it("is still counting at 300 ms and has finished by 450 ms (P2-11)", async () => {
		render(<NumberTicker value={1000} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(screen.queryByText("1,000")).not.toBeInTheDocument();
		expect(screen.queryByText("0")).not.toBeInTheDocument();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(150);
		});
		expect(screen.getByText("1,000")).toBeInTheDocument();
	});

	it("honors delay before starting the tween (mirrors stats-showcase usage)", async () => {
		render(<NumberTicker value={500} delay={0.3} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(150);
		});
		expect(screen.getByText("0")).toBeInTheDocument();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2300);
		});
		expect(screen.getByText("500")).toBeInTheDocument();
	});

	it("renders all four production stat values to completion", async () => {
		const { rerender } = render(<NumberTicker value={5} delay={0.3} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2500);
		});
		expect(screen.getByText("5")).toBeInTheDocument();

		rerender(<NumberTicker value={7} delay={0.4} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2500);
		});
		expect(screen.getByText("7")).toBeInTheDocument();

		rerender(<NumberTicker value={500} delay={0.5} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2500);
		});
		expect(screen.getByText("500")).toBeInTheDocument();

		rerender(<NumberTicker value={14} delay={0.6} />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2500);
		});
		expect(screen.getByText("14")).toBeInTheDocument();
	});

	it("cancels the rAF chain on unmount (no setState-after-unmount warning)", async () => {
		const consoleError = expectConsole("error");
		const { unmount } = render(<NumberTicker value={5} />);
		// Mid-count: the count is 400 ms long.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100);
		});
		unmount();
		await vi.advanceTimersByTimeAsync(2000);
		expect(consoleError).not.toHaveBeenCalledWith(
			expect.stringContaining("unmounted component"),
		);
		// A frame after unmount would set state outside act() and warn.
		expect(consoleError).not.toHaveBeenCalled();
	});

	it("snaps to the final value immediately under prefers-reduced-motion (D-04)", () => {
		// matchMedia is not in jsdom by default; stub it to report reduced-motion
		// as matching BEFORE render so useReducedMotion() reads true on the first render.
		// No timer advance: the snap happens when the effect commits, no rAF scheduled.
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query.includes("prefers-reduced-motion"),
			media: query,
			onchange: null,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			addListener: vi.fn(),
			removeListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));

		const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame");
		render(<NumberTicker value={42} />);

		// Final value rendered with no timer advance: rAF loop was skipped.
		expect(screen.getByText("42")).toBeInTheDocument();
		// Contract: the rAF loop is never SCHEDULED under reduced motion (not merely
		// overwritten by a later snap) — pins the no-animation guarantee D-04 claims.
		expect(rafSpy).not.toHaveBeenCalled();

		rafSpy.mockRestore();
		// Do NOT leak the stub into the fake-timer motion-on tests above/below,
		// which rely on the default jsdom matchMedia behavior.
		vi.unstubAllGlobals();
	});

	it("does not re-trigger animation after first IntersectionObserver entry (one-shot guard)", async () => {
		// Capture the IntersectionObserver callback so we can fire a second entry manually.
		// unit-setup.ts defines window.IntersectionObserver with writable:true (not configurable),
		// so we assign a wrapper class directly rather than using vi.stubGlobal/vi.spyOn.
		let capturedCallback: IntersectionObserverCallback | undefined;
		let capturedTarget: Element | undefined;
		const OriginalObserver = window.IntersectionObserver;

		class CapturingObserver implements IntersectionObserver {
			readonly root: Element | null = null;
			readonly rootMargin: string = "";
			readonly scrollMargin: string = "";
			readonly thresholds: ReadonlyArray<number> = [];
			private inner: IntersectionObserver;

			constructor(
				cb: IntersectionObserverCallback,
				opts?: IntersectionObserverInit,
			) {
				capturedCallback = cb;
				this.inner = new OriginalObserver(cb, opts);
			}

			observe(target: Element) {
				capturedTarget = target;
				this.inner.observe(target);
			}
			unobserve(target: Element) {
				this.inner.unobserve(target);
			}
			disconnect() {
				this.inner.disconnect();
			}
			takeRecords() {
				return this.inner.takeRecords();
			}
		}

		// Direct assignment works because the property is writable (unit-setup.ts sets writable: true)
		window.IntersectionObserver = CapturingObserver;

		render(<NumberTicker value={5} />);

		// First intersection fires synchronously on observe(); advance to complete the animation
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2100);
		});
		expect(screen.getByText("5")).toBeInTheDocument();

		// Simulate scroll-out then scroll-back-in via the captured callback
		if (capturedCallback && capturedTarget) {
			const makeEntry = (isIntersecting: boolean): IntersectionObserverEntry =>
				({
					target: capturedTarget as Element,
					isIntersecting,
					intersectionRatio: isIntersecting ? 1 : 0,
					boundingClientRect: (
						capturedTarget as Element
					).getBoundingClientRect(),
					intersectionRect: (capturedTarget as Element).getBoundingClientRect(),
					rootBounds: null,
					time: performance.now(),
				}) as IntersectionObserverEntry;

			const callback = capturedCallback;
			// The observer's callback sets the hook's state, as a real scroll does.
			act(() => {
				callback([makeEntry(false)], {} as IntersectionObserver);
				callback([makeEntry(true)], {} as IntersectionObserver);
			});
		}

		// hasIntersected is one-shot: stays true, effect deps unchanged, animation must NOT
		// reset to startValue (0). Counter remains at 5.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100);
		});
		expect(screen.queryByText("0")).not.toBeInTheDocument();
		expect(screen.getByText("5")).toBeInTheDocument();

		// Restore original mock for subsequent tests
		window.IntersectionObserver = OriginalObserver;
	});

	describe("currency", () => {
		it("puts a negative amount's sign before the symbol, as formatCurrency does", async () => {
			const { container } = render(<NumberTicker value={-250} currency />);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(1100);
			});
			expect(container.textContent).toBe("-$250");
			expect(container.textContent).not.toContain("$-");
		});

		it("never shows the sign after the symbol while it counts down", async () => {
			const { container } = render(<NumberTicker value={-1250} currency />);
			const frames: string[] = [];
			for (let step = 0; step < 12; step += 1) {
				await act(async () => {
					await vi.advanceTimersByTimeAsync(100);
				});
				frames.push(container.textContent ?? "");
			}
			expect(frames.at(-1)).toBe("-$1,250");
			for (const frame of frames) {
				expect(frame).toMatch(/^-?\$[\d,]+$/);
			}
			// It animated: some frame showed a value short of the target.
			expect(frames.some((frame) => frame !== "-$1,250")).toBe(true);
		});

		it("formats cents and grouping with decimalPlaces", async () => {
			const { container } = render(
				<NumberTicker value={1250.5} currency decimalPlaces={2} />,
			);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(600);
			});
			expect(container.textContent).toBe("$1,250.50");
		});

		it("gives the symbol its own span for the card to size", async () => {
			const { container } = render(
				<NumberTicker value={40} currency symbolClassName="text-lg" />,
			);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(2100);
			});
			const [sign, symbol, digits] = Array.from(
				container.querySelectorAll("span span"),
			);
			expect(symbol?.textContent).toBe("$");
			expect(symbol?.className).toBe("text-lg");
			// The symbol keeps the surrounding text's letter-spacing, as the
			// hand-placed "$" did; the sign and the digits keep the ticker's.
			expect(sign?.className).toBe("tracking-wider");
			expect(digits?.className).toBe("tracking-wider");
			expect(digits?.textContent).toBe("40");
			expect(container.firstElementChild?.className).not.toContain(
				"tracking-wider",
			);
		});

		it("renders a plain number without currency", async () => {
			const { container } = render(<NumberTicker value={-250} />);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(600);
			});
			expect(container.textContent).toBe("-250");
			expect(container.querySelector("span span")).toBeNull();
		});
	});

	describe("startAtFinal (2026-11-24 SEO audit H1)", () => {
		const place = (top: number) =>
			vi
				.spyOn(HTMLElement.prototype, "getBoundingClientRect")
				.mockReturnValue({ top, bottom: top + 40 } as DOMRect);

		afterEach(() => vi.restoreAllMocks());

		it("keeps the real value, never 0, when it hydrates in view", async () => {
			place(100);
			render(<NumberTicker value={1234} startAtFinal />);
			expect(screen.getByText("1,234")).toBeInTheDocument();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});
			expect(screen.getByText("1,234")).toBeInTheDocument();
		});

		it("drops to 0 out of view, then counts up to the real value", async () => {
			place(window.innerHeight + 500);
			render(<NumberTicker value={1234} startAtFinal />);
			expect(screen.getByText("0")).toBeInTheDocument();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(2100);
			});
			expect(screen.getByText("1,234")).toBeInTheDocument();
		});
	});
});
