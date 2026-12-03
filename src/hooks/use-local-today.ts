"use client";

/**
 * The owner's local calendar day as `YYYY-MM-DD`: the one source of "today"
 * for every owner-day query (66.3.1, DATE-01). The browser is the only place
 * that knows the owner's day, so each owner-day RPC receives this value as
 * `p_today` and each factory that sends it keys its cache on it.
 *
 * Held in state rather than read with a bare `new Date()` during render: React
 * Compiler may memoize a non-reactive call for the component's lifetime, and
 * an open tab must roll over. A timer fires just after each local midnight and
 * a `visibilitychange` listener resyncs a tab woken from sleep (and re-arms the
 * timer from the new time), so the value changes on the day it should and the
 * queries keyed on it refetch.
 *
 * The value feeds query keys and RPC arguments, the tax-document and chart
 * years, the ledger's late badges (ledger-tab.tsx) and the expiring-leases
 * widget's days-left count (expiring-leases-widget.tsx). None of that renders
 * during server render: owner data loads only in the browser, so the ledger and
 * the widget have no rows until after hydration, and seeding the day from
 * `new Date()` on the server cannot cause a hydration mismatch.
 */

import { useEffect, useState } from "react";
import { formatLocalYmd } from "#lib/formatters/date";

export function useLocalToday(): string {
	const [today, setToday] = useState(() => formatLocalYmd(new Date()));

	useEffect(() => {
		let timer = 0;
		const sync = () => setToday(formatLocalYmd(new Date()));
		// Arms a timer for just after the next local midnight; each firing
		// re-arms the next, so an open tab rolls over every day.
		const arm = () => {
			const now = new Date();
			const nextMidnight = new Date(
				now.getFullYear(),
				now.getMonth(),
				now.getDate() + 1,
			);
			timer = window.setTimeout(
				() => {
					sync();
					arm();
				},
				nextMidnight.getTime() - now.getTime() + 1000,
			);
		};
		const onVisibilityChange = () => {
			sync();
			window.clearTimeout(timer);
			arm();
		};
		arm();
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, []);

	return today;
}
