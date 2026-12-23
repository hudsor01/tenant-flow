/**
 * AddTenantModal — the INTERCEPTING-ROUTE call site of `AddTenantForm`.
 *
 * WHY THIS FILE CARRIES ITS OWN PREFILL ASSERTIONS. `AddTenantForm` is rendered
 * from two places: `src/app/(owner)/tenants/new/page.tsx` and this intercepted
 * twin. Research Pitfall 6 records that the two are independently editable and
 * that a suite covering only the direct route stays green while this path
 * silently drops the prefill — the owner sees a filled form when they refresh
 * `/tenants/new` and an empty one when they click through from `/applications`.
 * So the prefill is asserted HERE, against THIS page module, rather than
 * against a shared helper that one working call site would satisfy.
 *
 * `AddTenantForm` is deliberately NOT mocked. A mock that captures props proves
 * this page passed something; rendering the real form proves the owner actually
 * sees the applicant's details in the inputs.
 *
 * `useQuery` is mocked and dispatches on the query key's root because the body
 * issues four reads (properties, units, the application, the duplicate-tenant
 * check) and a blanket mock would answer all four with the same object. The
 * `queryOptions()` factories stay real, so the keys under test are the real keys.
 *
 * Original coverage (Dialog accessibility, requirements 2.1/2.2/2.5 from
 * fix-tenant-invitation-issues) is retained below unchanged in intent.
 *
 * @vitest-environment jsdom
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import type { RentalApplicationRow } from "#hooks/api/query-keys/application-keys";
import type { TenantEmailMatch } from "#hooks/api/query-keys/tenant-keys";
import { computeParagraphCascade } from "#test/utils/base-rule-cascade";
import AddTenantModal from "./page";

const APPLICATION_ID = "11111111-2222-3333-4444-555555555555";

/** Only the columns this page reads; the real row carries forty-one. */
type ApplicantFixture = Pick<
	RentalApplicationRow,
	| "applicant_email"
	| "applicant_first_name"
	| "applicant_last_name"
	| "applicant_phone"
>;

const APPLICANT: ApplicantFixture = {
	applicant_email: "marisol.vega@example.com",
	applicant_first_name: "Marisol",
	applicant_last_name: "Vega",
	applicant_phone: "+15125550132",
};

interface Scenario {
	/** The URL's path: the modal's own while it is open. */
	pathname: string;
	/** What the properties query answers with. */
	properties: { id: string; name: string }[];
	/** What `?application=` resolves to. */
	searchParams: string;
	/** What the application detail query answers with. */
	application: ApplicantFixture | null;
	/** What the duplicate-tenant lookup answers with. */
	duplicateTenant: TenantEmailMatch | null;
}

let scenario: Scenario;

// The real RouteModal renders: next/navigation is mocked below, and its
// dialog header is what the D-3 test measures.

const mocks = vi.hoisted(() => ({
	push: vi.fn(),
	replace: vi.fn(),
	back: vi.fn(),
	create: vi.fn(),
	convert: vi.fn(),
}));

vi.mock("next/navigation", () => ({
	useSearchParams: () => new URLSearchParams(scenario.searchParams),
	usePathname: () => scenario.pathname,
	useRouter: () => ({
		push: mocks.push,
		replace: mocks.replace,
		back: mocks.back,
		refresh: vi.fn(),
	}),
}));

vi.mock("#hooks/api/use-tenant-mutations", () => ({
	useCreateTenantMutation: () => ({
		mutateAsync: mocks.create,
		isPending: false,
	}),
}));

vi.mock("#hooks/api/query-keys/application-keys", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("#hooks/api/query-keys/application-keys")
	>()),
	recordApplicationConversionMutationOptions: () => ({
		mutationFn: (variables: unknown) => mocks.convert(variables),
	}),
}));

vi.mock("sonner", () => ({
	toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

/** Typed so `mock.calls` destructures without a cast. */
const mockUseQuery =
	vi.fn<(options: { queryKey: readonly unknown[] }) => unknown>();
vi.mock("@tanstack/react-query", async () => {
	const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
		"@tanstack/react-query",
	);
	return {
		...actual,
		useQuery: (options: { queryKey: readonly unknown[] }) =>
			mockUseQuery(options),
	};
});

function settled(data: unknown) {
	return { data, isPending: false, isLoading: false, isError: false };
}

/**
 * Dispatch on the real query key root. `["tenants", "list", "by-email", …]` has
 * to be checked before the plain tenants roots so the duplicate lookup is not
 * answered with a property/unit payload.
 */
function answer(options: { queryKey: readonly unknown[] }) {
	const key = options.queryKey;
	if (key[0] === "properties") return settled(scenario.properties);
	if (key[0] === "units") return settled([]);
	if (key[0] === "applications") return settled(scenario.application);
	if (key[0] === "tenants" && key[2] === "by-email") {
		return settled(scenario.duplicateTenant);
	}
	return settled(undefined);
}

function renderModal(): ReactElement {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	const ui = (
		<QueryClientProvider client={queryClient}>
			<AddTenantModal />
		</QueryClientProvider>
	);
	render(ui);
	return ui;
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.create.mockResolvedValue({ id: "tenant-new" });
	mocks.convert.mockResolvedValue({ success: true, reason: null });
	scenario = {
		pathname: "/tenants/new",
		properties: [],
		searchParams: "",
		application: null,
		duplicateTenant: null,
	};
	mockUseQuery.mockImplementation(answer);
});

describe("AddTenantModal - Dialog Accessibility", () => {
	/**
	 * Requirement 2.1: Dialog must include DialogTitle component.
	 * Queried by heading role, not text: the real form renders a submit control
	 * labelled "Add Tenant" too, so a bare text query is ambiguous.
	 */
	it("should render DialogTitle component", () => {
		renderModal();
		expect(
			screen.getByRole("heading", { name: "Add Tenant" }),
		).toBeInTheDocument();
	});

	/** Requirement 2.2: Dialog must include DialogDescription component */
	it("should render DialogDescription component", () => {
		renderModal();
		expect(screen.getByText(/Add a tenant record/)).toBeInTheDocument();
	});

	/** Requirement 2.5: Dialog should not produce accessibility warnings */
	it("should not log accessibility warnings to console", () => {
		const consoleWarnSpy = vi.spyOn(console, "warn");
		const consoleErrorSpy = vi.spyOn(console, "error");

		renderModal();

		const isAccessibilityMessage = (call: unknown[]) =>
			call.some(
				(arg) =>
					typeof arg === "string" &&
					(arg.includes("aria-") ||
						arg.includes("DialogTitle") ||
						arg.includes("DialogDescription") ||
						arg.includes("accessibility")),
			);

		expect(
			consoleWarnSpy.mock.calls.filter(isAccessibilityMessage),
		).toHaveLength(0);
		expect(
			consoleErrorSpy.mock.calls.filter(isAccessibilityMessage),
		).toHaveLength(0);

		consoleWarnSpy.mockRestore();
		consoleErrorSpy.mockRestore();
	});
});

/**
 * THE DESCRIPTION ADDS NO MARGIN TO THE DIALOG HEADER.
 *
 * RouteModal draws the title and description in `DialogHeader`, a
 * `flex flex-col` box. Radix renders `DialogDescription` as a `<p>`, and
 * `globals.css` declares an unscoped `p { margin-bottom: 1rem }` inside
 * `@layer base`. In a flex column that margin does not collapse: it would add
 * 16px below the header, on top of the dialog's declared gap (D-3).
 *
 * ASSERTED ON THE COMPUTED VALUE, NOT ON THE CLASS STRING:
 * `computeParagraphCascade` applies globals.css's REAL `p` rule at run time
 * and reads `getComputedStyle`.
 */
describe("AddTenantModal - the dialog header's description (D-3)", () => {
	it("cancels the unscoped p margin, which the flex header would otherwise add", () => {
		renderModal();

		const description = screen.getByText(/Add a tenant record/);
		expect(description.tagName.toLowerCase()).toBe("p");

		// The structural half: the description is the last child of a flex
		// column, where its margin would be load-bearing.
		const header = description.parentElement;
		expect(header).not.toBeNull();
		if (header === null) return;
		expect(header.lastElementChild).toBe(description);
		const headerClasses = header.className.split(/\s+/);
		expect(headerClasses).toContain("flex");
		expect(headerClasses).toContain("flex-col");

		const { neutralized, baseline } = computeParagraphCascade(description);

		// Positive control on the harness: an unclassed <p> under the same
		// stylesheet reads 16px, so the assertion below proves something.
		expect(baseline.marginBottom).toBe("16px");
		expect(neutralized.marginBottom).toBe("0px");
	});
});

describe("AddTenantModal - application prefill (APPLY-04, Pitfall 6)", () => {
	const emailInput = () => screen.getByLabelText(/email address/i);
	const firstNameInput = () => screen.getByLabelText(/first name/i);
	const lastNameInput = () => screen.getByLabelText(/last name/i);
	const phoneInput = () => screen.getByLabelText(/phone number/i);

	it("prefills the applicant's details when opened with ?application=<id>", () => {
		scenario.searchParams = `application=${APPLICATION_ID}`;
		scenario.application = APPLICANT;

		renderModal();

		expect(emailInput()).toHaveValue("marisol.vega@example.com");
		expect(firstNameInput()).toHaveValue("Marisol");
		expect(lastNameInput()).toHaveValue("Vega");
		expect(phoneInput()).toHaveValue("(512) 555-0132");

		// Every value above differs from the form's `""` default, so none of them
		// could be produced by an unprefilled render of this call site.
		expect(emailInput()).not.toHaveValue("");
		expect(phoneInput()).not.toHaveValue("");
	});

	it("resolves the applicant from the id alone — the URL carries no PII", () => {
		scenario.searchParams = `application=${APPLICATION_ID}`;
		scenario.application = APPLICANT;

		renderModal();

		const applicationCall = mockUseQuery.mock.calls.find(
			([options]) => options.queryKey[0] === "applications",
		);

		// POSITIVE CONTROL FIRST: the id IS in the parameters and IS what the page
		// looked the row up by. Without this, the absence assertions below would
		// pass just as happily against a URL carrying no parameters at all.
		expect(applicationCall?.[0].queryKey).toContain(APPLICATION_ID);

		const params = new URLSearchParams(scenario.searchParams);
		expect([...params.keys()]).toEqual(["application"]);
		const rawQueryString = scenario.searchParams;
		expect(rawQueryString).not.toContain("marisol.vega@example.com");
		expect(rawQueryString).not.toContain("Marisol");
		expect(rawQueryString).not.toContain("5125550132");
		// …and the prefill still happened, from the id alone.
		expect(emailInput()).toHaveValue("marisol.vega@example.com");
	});

	it("leaves phone empty for an applicant who gave none, without losing the rest", async () => {
		// The modal-path equivalent of the merge-not-replace assertion: the
		// omitted value keeps the form's `""` default and the input stays
		// controlled. A `defaultValues: initialValues` replacement renders the
		// same empty box and only diverges once the owner types.
		const consoleError = vi.spyOn(console, "error").mockImplementation(() => {
			// swallowed; the recorded calls are asserted below
		});
		const user = userEvent.setup();

		scenario.searchParams = `application=${APPLICATION_ID}`;
		scenario.application = { ...APPLICANT, applicant_phone: null };

		renderModal();

		expect(phoneInput()).toHaveValue("");
		// Positive control: this call site did prefill, so the empty phone is the
		// default surviving rather than a prefill that never reached the form.
		expect(emailInput()).toHaveValue("marisol.vega@example.com");

		await user.type(phoneInput(), "5125550199");
		expect(phoneInput()).toHaveValue("5125550199");

		const uncontrolledWarnings = consoleError.mock.calls.filter((call) =>
			call.some(
				(arg) => typeof arg === "string" && /uncontrolled input/i.test(arg),
			),
		);
		expect(uncontrolledWarnings).toHaveLength(0);
		// Nothing else was logged either: the swallow hides no other warning.
		expect(consoleError).not.toHaveBeenCalled();
		consoleError.mockRestore();
	});

	it("renders an empty form when opened with no application parameter", () => {
		renderModal();

		expect(emailInput()).toHaveValue("");
		expect(firstNameInput()).toHaveValue("");
		expect(lastNameInput()).toHaveValue("");
		expect(phoneInput()).toHaveValue("");
		// Positive control: the form rendered at all rather than a skeleton.
		expect(
			screen.getByRole("button", { name: /add tenant/i }),
		).toBeInTheDocument();
	});

	it("renders an unprefilled form when the id is stale, deleted or another owner's", () => {
		// RLS returns nothing for a foreign application, so "not found" and
		// "not yours" are the same null here. Neither may block tenant creation.
		scenario.searchParams = "application=00000000-0000-0000-0000-000000000000";
		scenario.application = null;

		renderModal();

		expect(emailInput()).toHaveValue("");
		expect(
			screen.getByRole("button", { name: /add tenant/i }),
		).toBeInTheDocument();
	});

	it("shows the duplicate-tenant notice without gating the form", async () => {
		const user = userEvent.setup();
		scenario.searchParams = `application=${APPLICATION_ID}`;
		scenario.application = APPLICANT;
		scenario.duplicateTenant = { id: "tenant-9", name: "Marisol Vega" };

		renderModal();

		expect(
			screen.getByText(/already matches tenant Marisol Vega/i),
		).toBeInTheDocument();
		// Both routes stay open, and the submit control is untouched: a repeat
		// applicant for a second unit is a normal case, not a blocked one.
		expect(
			screen.getByRole("link", { name: /go to Marisol Vega/i }),
		).toHaveAttribute("href", "/tenants/tenant-9");
		expect(screen.getByRole("button", { name: /^add tenant$/i })).toBeEnabled();

		// BOTH ACTIONS MUST BE REAL CONTROLS, not labels. Presence in the document
		// is satisfied by an inert button, so this clicks the one that has no href
		// to prove it does its job: the notice clears and the form survives.
		await user.click(
			screen.getByRole("button", { name: /continue creating a new tenant/i }),
		);
		expect(
			screen.queryByText(/already matches tenant/i),
		).not.toBeInTheDocument();
		expect(emailInput()).toHaveValue("marisol.vega@example.com");
	});

	it("does not show the notice when no tenant matches the applicant", () => {
		scenario.searchParams = `application=${APPLICATION_ID}`;
		scenario.application = APPLICANT;

		renderModal();

		// Positive control: the prefilled form rendered, so the absence below is
		// an absence of the notice and not an absence of the whole page.
		expect(emailInput()).toHaveValue("marisol.vega@example.com");
		expect(
			screen.queryByText(/already matches tenant/i),
		).not.toBeInTheDocument();
	});
});

/**
 * Fix list 2026-12: the form pushed the next page from inside this modal, and
 * Next keeps a parallel slot as it is on a push, so the dialog stayed open over
 * the tenants list, the page behind it or the lease wizard after a save.
 */
describe("AddTenantModal - closing", () => {
	async function save(user: ReturnType<typeof userEvent.setup>) {
		await user.type(screen.getByLabelText(/first name/i), "Dana");
		await user.type(screen.getByLabelText(/last name/i), "Reyes");
		await user.type(
			screen.getByLabelText(/email address/i),
			"dana@example.com",
		);
		await user.click(screen.getByRole("button", { name: "Add Tenant" }));
	}

	it("a save closes the dialog in place and opens no other page", async () => {
		renderModal();
		await save(userEvent.setup());

		await waitFor(() => expect(mocks.back).toHaveBeenCalledTimes(1));
		expect(mocks.push).not.toHaveBeenCalled();
		expect(mocks.replace).not.toHaveBeenCalled();
	});

	it("a failed save leaves it open", async () => {
		mocks.create.mockRejectedValueOnce(new Error("offline"));
		renderModal();
		await save(userEvent.setup());

		await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
		expect(mocks.back).not.toHaveBeenCalled();
	});

	it("records an application's conversion before it closes", async () => {
		scenario.searchParams = `application=${APPLICATION_ID}`;
		scenario.application = APPLICANT;
		renderModal();
		await userEvent
			.setup()
			.click(screen.getByRole("button", { name: "Add Tenant" }));

		await waitFor(() => expect(mocks.back).toHaveBeenCalledTimes(1));
		expect(mocks.convert).toHaveBeenCalledExactlyOnceWith({
			applicationId: APPLICATION_ID,
			tenantId: "tenant-new",
		});
		expect(mocks.convert.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.back.mock.invocationCallOrder[0] ?? 0,
		);
	});

	it("a save with a property opens the lease wizard in the dialog's place", async () => {
		scenario.properties = [{ id: "prop-1", name: "Maple Court" }];
		const user = userEvent.setup();
		renderModal();
		await user.click(screen.getByRole("combobox", { name: /property/i }));
		await user.click(
			await screen.findByRole("option", { name: /maple court/i }),
		);
		await save(user);

		await waitFor(() =>
			expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
				"/leases/new?tenant=tenant-new&property=prop-1",
			),
		);
		// Going back as well would undo the move to the wizard.
		expect(mocks.back).not.toHaveBeenCalled();
		expect(mocks.push).not.toHaveBeenCalled();
	});

	it("draws nothing once the URL is another page's, though its slot stays", () => {
		scenario.pathname = "/leases/new";
		renderModal();
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
