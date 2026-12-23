/**
 * QA 2026-11-28 API-03 (D14): one dashboard load sent ~20 `?_rsc=` prefetches,
 * most of them twice, because the quick-actions dock and the app-shell footer
 * prefetched their targets beside the sidebar's own links. The dock and the
 * footer pass `prefetch={false}`; the sidebar keeps Next's default.
 */
import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
	default: ({
		href,
		prefetch,
		children,
		...rest
	}: ComponentProps<"a"> & { href: string; prefetch?: boolean | null }) => (
		<a href={href} data-prefetch={String(prefetch)} {...rest}>
			{children}
		</a>
	),
}));

import { TooltipProvider } from "#components/ui/tooltip";
import { AppShellFooter } from "../app-shell-footer";
import { QuickActionsDock } from "../quick-actions-dock";

describe("shell links that do not prefetch (API-03)", () => {
	it("the quick-actions dock's links", () => {
		render(
			<TooltipProvider>
				<QuickActionsDock />
			</TooltipProvider>,
		);
		const links = screen.getAllByRole("link");
		expect(links.length).toBeGreaterThan(0);
		for (const link of links) {
			expect(link, link.getAttribute("href") ?? "").toHaveAttribute(
				"data-prefetch",
				"false",
			);
		}
	});

	it("the app-shell footer's Help, Terms and Privacy links", () => {
		render(<AppShellFooter />);
		const nav = screen.getByRole("navigation", { name: "App footer" });
		// Our social profiles are plain links to other sites: nothing to prefetch.
		const links = [...nav.querySelectorAll('a[href^="/"]')];
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"/help",
			"/terms",
			"/privacy",
		]);
		for (const link of links) {
			expect(link).toHaveAttribute("data-prefetch", "false");
		}
	});
});
