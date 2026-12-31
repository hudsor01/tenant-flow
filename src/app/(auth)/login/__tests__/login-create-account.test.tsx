/**
 * "Create account" on the sign-in page opens the sign-up form. It used to lead
 * to the pricing page, where a visitor had to press "Start free".
 *
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
		},
	}),
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
	usePathname: () => "/login",
}));
vi.mock("#components/pricing/owner-subscribe-dialog", () => ({
	OwnerSubscribeDialog: ({ open }: { open: boolean }) =>
		open ? <div role="dialog" aria-label="Join TenantFlow" /> : null,
}));

import LoginPage from "../page";

it("opens the sign-up form in place", async () => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<LoginPage />
		</QueryClientProvider>,
	);
	await userEvent.click(screen.getByRole("button", { name: "Create account" }));
	expect(
		await screen.findByRole("dialog", { name: "Join TenantFlow" }),
	).toBeInTheDocument();
	expect(push).not.toHaveBeenCalled();
});
