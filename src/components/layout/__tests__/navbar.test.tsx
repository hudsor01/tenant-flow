/**
 * The marketing navbar's auth CTA comes from the Supabase auth cookie alone
 * (2026-11-24 SEO audit S1): no session query, so supabase-js and React
 * Query stay off marketing pages. It renders outside any QueryClient, as it
 * does on a marketing page.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock, useNavigationMock, formFetched } = vi.hoisted(() => ({
	usePathnameMock: vi.fn(),
	useNavigationMock: vi.fn(),
	formFetched: vi.fn(),
}));

vi.mock("next/navigation", () => ({
	usePathname: () => usePathnameMock(),
	useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("#stores/navigation-store", () => ({
	useNavigationStore: () => useNavigationMock(),
}));

vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));

function renderNavbar() {
	return Promise.all([
		import("../navbar"),
		import("#components/pricing/trial-signup"),
	]).then(([{ Navbar }, { TrialSignupProvider }]) =>
		render(
			<TrialSignupProvider onDemand>
				<Navbar />
			</TrialSignupProvider>,
		),
	);
}

function clearAuthCookie(name = "sb-test-project-auth-token") {
	document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

function setAuthCookie(name = "sb-test-project-auth-token") {
	document.cookie = `${name}=stub-token; path=/`;
}

describe("Navbar — auth CTA branch", () => {
	beforeEach(() => {
		vi.resetModules();
		// Registered again for each test, or the factory runs for the first only.
		vi.doMock("#components/pricing/owner-subscribe-dialog", () => {
			formFetched();
			return {
				OwnerSubscribeDialog: ({ open }: { open: boolean }) => (
					<div data-testid="form">
						{open ? <div role="dialog" aria-label="Join TenantFlow" /> : null}
					</div>
				),
			};
		});
		usePathnameMock.mockReturnValue("/pricing");
		useNavigationMock.mockReturnValue({
			isMobileMenuOpen: false,
			toggleMobileMenu: vi.fn(),
			closeMobileMenu: vi.fn(),
		});
	});

	afterEach(() => {
		clearAuthCookie();
		clearAuthCookie("sb-test-project-auth-token.0");
	});

	it("renders Sign In + Start free when there is no auth cookie", async () => {
		await renderNavbar();

		expect(screen.getByRole("link", { name: /Sign In/i })).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Start free" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("link", { name: /Dashboard/i })).toBeNull();
	});

	it.each([
		["a whole cookie", "sb-test-project-auth-token"],
		["a chunked cookie", "sb-test-project-auth-token.0"],
	])("renders Dashboard for %s", async (_label, name) => {
		setAuthCookie(name);

		await renderNavbar();

		expect(
			await screen.findByRole("link", { name: /Dashboard/i }),
		).toBeInTheDocument();
		expect(screen.queryByRole("link", { name: /^Sign In$/i })).toBeNull();
		expect(screen.queryByText("Start free")).toBeNull();
	});

	it("opens the form on a page that has none, and fetches it only when reached for", async () => {
		formFetched.mockClear();
		usePathnameMock.mockReturnValue("/blog");
		const user = userEvent.setup();
		await renderNavbar();
		expect(formFetched).not.toHaveBeenCalled();

		await user.hover(screen.getByRole("link", { name: "Sign In" }));
		await waitFor(() => expect(formFetched).toHaveBeenCalledOnce());
		expect(screen.queryByTestId("form")).toBeNull();

		await user.click(screen.getByRole("button", { name: "Start free" }));
		expect(
			await screen.findByRole("dialog", { name: "Join TenantFlow" }),
		).toBeInTheDocument();
	});

	it("opens the page's own form where there is one", async () => {
		const { OpenTrialSignup } = await import(
			"#components/pricing/open-trial-signup"
		);
		const { Navbar } = await import("../navbar");
		const open = vi.fn();
		render(
			<OpenTrialSignup value={open}>
				<Navbar />
			</OpenTrialSignup>,
		);
		await userEvent.click(screen.getByRole("button", { name: "Start free" }));
		expect(open).toHaveBeenCalledOnce();
		expect(screen.queryByTestId("form")).toBeNull();
	});

	it("fetches no form for a signed-in visitor", async () => {
		formFetched.mockClear();
		setAuthCookie();
		await renderNavbar();
		await userEvent.hover(
			await screen.findByRole("link", { name: "Dashboard" }),
		);
		await new Promise((done) => setTimeout(done, 50));
		expect(formFetched).not.toHaveBeenCalled();
	});

	// Owner, 2026-11-09 (66.2-39 fix round 4, Part 8k): the proxy sends an owner
	// whose subscription has lapsed to /pricing from every owner page but
	// Settings; the signed-in navbar is how they reach it from there.
	it("links a signed-in visitor to Settings beside Dashboard, and a signed-out one to neither", async () => {
		setAuthCookie();
		const { unmount } = await renderNavbar();
		expect(
			await screen.findByRole("link", { name: /^Settings$/ }),
		).toHaveAttribute("href", "/settings");
		unmount();

		clearAuthCookie();
		await renderNavbar();
		expect(screen.queryByRole("link", { name: /^Settings$/ })).toBeNull();
	});
});

describe("Navbar logo", () => {
	it("is a home link named TenantFlow, drawn as the wordmark", async () => {
		usePathnameMock.mockReturnValue("/pricing");
		useNavigationMock.mockReturnValue({
			isMobileMenuOpen: false,
			toggleMobileMenu: vi.fn(),
			closeMobileMenu: vi.fn(),
		});
		await renderNavbar();
		const home = screen.getByRole("link", { name: "TenantFlow" });
		expect(home).toHaveAttribute("href", "/");
		expect(home.querySelector("svg")).toBe(
			screen.getByRole("img", { name: "TenantFlow" }),
		);
		expect(home.querySelector("img")).toBeNull();
		// An SVG fill is not recoloured for a contrast theme or for print.
		expect(home.querySelector("path:last-of-type")).toHaveClass(
			"fill-foreground",
			"forced-colors:fill-[CanvasText]",
			"print:fill-black",
		);
	});
});
