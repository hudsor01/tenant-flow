import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import { NotFoundPage } from "./not-found-page";

vi.mock("next/link", () => ({
	default: ({
		children,
		href,
		...props
	}: {
		children: React.ReactNode;
		href: string;
	}) => (
		<a href={href} {...props}>
			{children}
		</a>
	),
}));

vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));

const AUTH_COOKIE = "sb-test-project-auth-token";

describe("NotFoundPage", () => {
	it("renders page not found alert", () => {
		render(<NotFoundPage />);
		expect(screen.getByText("Page not found")).toBeInTheDocument();
		expect(
			screen.getByText(/does not exist or has been removed/),
		).toBeInTheDocument();
	});

	it("renders dashboard link with default href", () => {
		render(<NotFoundPage />);
		const link = screen.getByRole("link", { name: /back to dashboard/i });
		expect(link).toHaveAttribute("href", "/dashboard");
	});

	it('infers "Back to Dashboard" label when href is "/dashboard"', () => {
		render(<NotFoundPage dashboardHref="/dashboard" />);
		const link = screen.getByRole("link", { name: /back to dashboard/i });
		expect(link).toHaveAttribute("href", "/dashboard");
	});

	it('infers "Back to Home" label when href is "/"', () => {
		render(<NotFoundPage dashboardHref="/" />);
		const link = screen.getByRole("link", { name: /back to home/i });
		expect(link).toHaveAttribute("href", "/");
	});

	it('falls back to "Go back" for non-standard hrefs', () => {
		render(<NotFoundPage dashboardHref="/tenant" />);
		const link = screen.getByRole("link", { name: /go back/i });
		expect(link).toHaveAttribute("href", "/tenant");
	});

	it("honors explicit dashboardLabel override", () => {
		render(
			<NotFoundPage
				dashboardHref="/tenant"
				dashboardLabel="Back to your area"
			/>,
		);
		const link = screen.getByRole("link", { name: /back to your area/i });
		expect(link).toHaveAttribute("href", "/tenant");
	});
});

describe("NotFoundPage with a signed-in destination (root 404)", () => {
	afterEach(() => {
		document.cookie = `${AUTH_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
	});

	it("keeps Back to Home for a signed-out visitor", () => {
		render(<NotFoundPage dashboardHref="/" signedInHref="/dashboard" />);
		const link = screen.getByRole("link", { name: /back to home/i });
		expect(link).toHaveAttribute("href", "/");
		expect(
			screen.queryByRole("link", { name: /back to dashboard/i }),
		).not.toBeInTheDocument();
	});

	it("offers Back to Dashboard when the auth cookie is present", () => {
		document.cookie = `${AUTH_COOKIE}=stub-token; path=/`;
		render(<NotFoundPage dashboardHref="/" signedInHref="/dashboard" />);
		const link = screen.getByRole("link", { name: /back to dashboard/i });
		expect(link).toHaveAttribute("href", "/dashboard");
	});

	it("reads a chunked auth cookie as signed in", () => {
		document.cookie = `${AUTH_COOKIE}.0=stub-chunk; path=/`;
		render(<NotFoundPage dashboardHref="/" signedInHref="/dashboard" />);
		expect(
			screen.getByRole("link", { name: /back to dashboard/i }),
		).toHaveAttribute("href", "/dashboard");
		document.cookie = `${AUTH_COOKIE}.0=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
	});
});
