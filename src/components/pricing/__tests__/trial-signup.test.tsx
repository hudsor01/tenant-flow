/**
 * The pricing page's "Start free" buttons open the sign-up form. The form
 * outlives the button that opened it, because the floating bar unmounts when
 * the page scrolls back up.
 *
 * @vitest-environment jsdom
 */
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push, onCompleteRef } = vi.hoisted(() => ({
	push: vi.fn(),
	onCompleteRef: {
		current: null as
			| ((payload: {
					email: string;
					requiresEmailConfirmation?: boolean;
			  }) => unknown)
			| null,
	},
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push }),
	usePathname: () => "/pricing",
}));
vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));
vi.mock("../owner-subscribe-dialog", () => ({
	OwnerSubscribeDialog: ({
		open,
		planName,
		onComplete,
	}: {
		open: boolean;
		planName?: string;
		onComplete: NonNullable<typeof onCompleteRef.current>;
	}) => {
		onCompleteRef.current = onComplete;
		return open ? <div role="dialog">plan: {planName ?? "none"}</div> : null;
	},
}));

import { StickyConversionCta } from "#components/marketing/sticky-conversion-cta";
import { OpenTrialSignup } from "../open-trial-signup";
import { TrialSignupButton, TrialSignupProvider } from "../trial-signup";

function scrollTo(y: number) {
	act(() => {
		Object.defineProperty(window, "scrollY", { configurable: true, value: y });
		window.dispatchEvent(new Event("scroll"));
	});
}

beforeEach(() => {
	push.mockReset();
	onCompleteRef.current = null;
	vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
});
afterEach(() => {
	vi.unstubAllGlobals();
	scrollTo(0);
	document.cookie =
		"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

function renderBar() {
	render(
		<TrialSignupProvider>
			<StickyConversionCta
				primaryAction={<TrialSignupButton location="sticky-bar" size="sm" />}
			/>
		</TrialSignupProvider>,
	);
	scrollTo(800);
}

describe("TrialSignupButton", () => {
	it("signed out: the floating bar opens the form, which stays when the bar goes", async () => {
		renderBar();
		expect(screen.queryByRole("dialog")).toBeNull();
		const button = screen.getByRole("button", { name: "Start free" });
		expect(button).toHaveAttribute("data-track", "cta_start_free");
		expect(button).toHaveAttribute(
			"data-track-props",
			'{"location":"sticky-bar"}',
		);
		await userEvent.click(button);
		expect(await screen.findByRole("dialog")).toHaveTextContent("plan: none");
		scrollTo(0);
		expect(screen.queryByRole("complementary")).toBeNull();
		expect(screen.getByRole("dialog")).toBeInTheDocument();
	});

	it("uses the page's own form inside another provider, so a page has one", async () => {
		const open = vi.fn();
		render(
			<OpenTrialSignup value={open}>
				<TrialSignupProvider>
					<TrialSignupButton location="home-hero" />
				</TrialSignupProvider>
			</OpenTrialSignup>,
		);
		await userEvent.click(screen.getByRole("button", { name: "Start free" }));
		expect(open).toHaveBeenCalledOnce();
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("signed in: it points at the plans and opens no form", () => {
		document.cookie = "sb-test-project-auth-token=stub-token; path=/";
		renderBar();
		expect(screen.queryByRole("button", { name: "Start free" })).toBeNull();
		const link = screen.getByRole("link", { name: "Choose a plan" });
		expect(link).toHaveAttribute("href", "#plans");
		fireEvent.click(link);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("goes to the dashboard only when the account needs no email confirmation", async () => {
		renderBar();
		// The form loads after the page does.
		await waitFor(() => expect(onCompleteRef.current).not.toBeNull());
		onCompleteRef.current?.({
			email: "jamie@example.com",
			requiresEmailConfirmation: true,
		});
		expect(push).not.toHaveBeenCalled();
		onCompleteRef.current?.({
			email: "jamie@example.com",
			requiresEmailConfirmation: false,
		});
		expect(push).toHaveBeenCalledExactlyOnceWith("/dashboard");
	});
});
