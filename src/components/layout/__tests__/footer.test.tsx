/**
 * SEO-06 regression pin for the sitewide footer.
 *
 * Pins that the footer renders a `/sitemap.xml` link as an external link
 * (`target="_blank"` + `rel` containing `noopener`). The marketing crawl
 * audit depends on the sitemap being reachable from sitewide chrome — a
 * refactor that drops or de-externalizes this link silently regresses
 * the discoverability surface.
 *
 * Also pins (P0-1) the classes that give the Your Privacy Choices button the
 * look of the links beside it, and keep it out of the touch floor.
 *
 * @vitest-environment jsdom
 */

import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
	default: ({
		children,
		href,
		prefetch: _prefetch,
		...props
	}: {
		children: ReactNode;
		href: string;
		prefetch?: boolean;
		className?: string;
		target?: string;
		rel?: string;
	}) => (
		<a href={href} {...props}>
			{children}
		</a>
	),
}));

import Footer from "#components/layout/footer";
import { AppShellFooter } from "#components/shell/app-shell-footer";

describe.each([
	["the website footer", Footer],
	["the dashboard footer", AppShellFooter],
])("social profiles in %s", (_name, Component) => {
	it.each([
		["Facebook", "https://www.facebook.com/tenantflowapp"],
		["YouTube", "https://www.youtube.com/@tenantflowapp"],
	])("links %s in a new tab", (name, href) => {
		render(<Component />);
		const link = screen.getByRole("link", { name });
		expect(link).toHaveAttribute("href", href);
		expect(link).toHaveAttribute("target", "_blank");
		expect(link.getAttribute("rel")).toContain("noopener");
	});
});

// On the evening of Dec 31 the server (UTC) is a year ahead of a browser in
// the US: every signed-in page reported a hydration error until midnight.
describe.each([
	["the website footer", Footer],
	["the dashboard footer", AppShellFooter],
])("the year in %s", (_name, Component) => {
	afterEach(() => {
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	it("is the current one, and may differ between server and browser", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2031, 5, 1));
		const container = document.createElement("div");
		document.body.append(container);
		container.innerHTML = renderToString(<Component />);
		expect(container).toHaveTextContent("© 2031 TenantFlow");

		vi.setSystemTime(new Date(2030, 5, 1));
		const onRecoverableError = vi.fn();
		const root = await act(async () =>
			hydrateRoot(container, <Component />, { onRecoverableError }),
		);
		expect(onRecoverableError).not.toHaveBeenCalled();
		await act(async () => root.unmount());
	});
});

describe("Footer", () => {
	it("renders the /sitemap.xml link", () => {
		render(<Footer />);
		const link = screen.getByRole("link", { name: "Sitemap" });
		expect(link).toHaveAttribute("href", "/sitemap.xml");
	});

	it("renders the sitemap link as an external link", () => {
		render(<Footer />);
		const link = screen.getByRole("link", { name: "Sitemap" });
		expect(link).toHaveAttribute("target", "_blank");
		expect(link.getAttribute("rel")).toContain("noopener");
		// A same-site link keeps its referrer (SEO audit S7).
		expect(link.getAttribute("rel")).not.toContain("noreferrer");
	});

	it("gives Your Privacy Choices the look of the links beside it, and no touch floor to make it taller (P0-1)", () => {
		// The base link styles (globals.css) reach no button, and below 48rem
		// the base touch floor would make it 44px tall among 20px links.
		render(<Footer />);
		const control = screen.getByRole("button", {
			name: "Your Privacy Choices",
		});
		for (const name of [
			"text-primary",
			"underline",
			"decoration-transparent",
			"underline-offset-[0.125em]",
			"hover:decoration-current",
			"hover:text-foreground",
			"min-h-0",
			"min-w-0",
		]) {
			expect(control).toHaveClass(name);
		}
	});

	it("draws the wordmark, named TenantFlow, and no logo image", () => {
		const { container } = render(<Footer />);
		expect(
			screen.getByRole("img", { name: "TenantFlow" }).tagName.toLowerCase(),
		).toBe("svg");
		expect(container.querySelector("img")).toBeNull();
	});
});
