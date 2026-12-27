/**
 * The lease wizard's step state, driven through stand-in steps:
 * - B-05: errors from a failed advance clear as soon as the step's data is
 *   valid, not only on the next advance;
 * - B-06 / D5: picking a unit prefills the rent but leaves the deposit at $0;
 * - B-06: an unset occupancy limit is sent as null, so the column default (2)
 *   never fills in a limit the owner did not choose;
 * - the governing state follows the property until the owner picks another;
 * - QA 2026-11-29 F36: a month-to-month lease is sent with a null end date.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	LeaseDetailsStepData,
	SelectionStepData,
	TermsStepData,
} from "#lib/validation/lease-wizard.schemas";
import { render } from "#test/utils/test-render";

const {
	inserts,
	termsSeen,
	unsavedWarning,
	PROPERTY_ID,
	OTHER_PROPERTY_ID,
	UNIT_ID,
	TENANT_ID,
} = vi.hoisted(() => ({
	inserts: [] as unknown[],
	termsSeen: [] as Partial<TermsStepData>[],
	unsavedWarning: vi.fn<(isDirty: boolean) => void>(),
	PROPERTY_ID: "11111111-1111-4111-8111-111111111111",
	OTHER_PROPERTY_ID: "44444444-4444-4444-8444-444444444444",
	UNIT_ID: "22222222-2222-4222-8222-222222222222",
	TENANT_ID: "33333333-3333-4333-8333-333333333333",
}));

vi.mock("#hooks/use-unsaved-changes", () => ({
	useUnsavedChangesWarning: unsavedWarning,
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "00000000-0000-4000-8000-000000000001" }),
}));

vi.mock("#lib/supabase/client", async () => {
	const { createQueryChain } = await import("#test/mocks/supabase-query-mock");
	return {
		createClient: () => ({
			from: (table: string) => {
				const property = (id: string, state: string) => ({
					id,
					name: `${state} house`,
					address_line1: "1 Example St",
					city: "Springfield",
					state,
				});
				const chain = createQueryChain({
					data:
						table === "properties"
							? [property(PROPERTY_ID, "IL"), property(OTHER_PROPERTY_ID, "OH")]
							: { id: "lease-1" },
				});
				chain["insert"]?.mockImplementation((row: unknown) => {
					inserts.push(row);
					return chain;
				});
				return chain;
			},
		}),
	};
});

vi.mock("../selection-step", () => ({
	SelectionStep: ({
		data,
		onChange,
		onUnitSelected,
		errors,
	}: {
		data: Partial<SelectionStepData>;
		onChange: (data: Partial<SelectionStepData>) => void;
		onUnitSelected?: (rent: number | null) => void;
		errors?: Partial<Record<string, string>>;
	}) => (
		<div>
			<button
				type="button"
				onClick={() => onChange({ ...data, property_id: PROPERTY_ID })}
			>
				pick property
			</button>
			<button
				type="button"
				onClick={() => onChange({ ...data, property_id: OTHER_PROPERTY_ID })}
			>
				pick other property
			</button>
			<button
				type="button"
				onClick={() => {
					onChange({ ...data, unit_id: UNIT_ID });
					onUnitSelected?.(1500);
				}}
			>
				pick unit
			</button>
			<button
				type="button"
				onClick={() => onChange({ ...data, primary_tenant_id: TENANT_ID })}
			>
				pick tenant
			</button>
			<ul aria-label="selection errors">
				{Object.entries(errors ?? {}).map(([key, message]) => (
					<li key={key}>{message}</li>
				))}
			</ul>
		</div>
	),
}));

vi.mock("../terms-step", () => ({
	TermsStep: ({
		data,
		onChange,
	}: {
		data: Partial<TermsStepData>;
		onChange: (data: Partial<TermsStepData>) => void;
	}) => {
		termsSeen.push(data);
		return (
			<>
				<button
					type="button"
					onClick={() =>
						onChange({
							...data,
							start_date: "2027-01-01",
							end_date: "2027-12-31",
						})
					}
				>
					set dates
				</button>
				<button
					type="button"
					onClick={() =>
						onChange({ ...data, start_date: "2027-01-01", end_date: null })
					}
				>
					set month-to-month
				</button>
			</>
		);
	},
}));

vi.mock("../details-step", () => ({
	DetailsStep: ({
		data,
		onChange,
	}: {
		data: Partial<LeaseDetailsStepData>;
		onChange: (data: Partial<LeaseDetailsStepData>) => void;
	}) => (
		<>
			<p>max occupants: {String(data.max_occupants)}</p>
			<p>governing state: {String(data.governing_state)}</p>
			<button
				type="button"
				onClick={() => onChange({ ...data, governing_state: "WA" })}
			>
				choose Washington
			</button>
		</>
	),
}));

vi.mock("../review-step", () => ({ ReviewStep: () => null }));

import { LeaseCreationWizard } from "../lease-creation-wizard";

beforeEach(() => {
	inserts.length = 0;
	termsSeen.length = 0;
	unsavedWarning.mockClear();
});

function errorItems() {
	return screen
		.getByRole("list", { name: "selection errors" })
		.querySelectorAll("li");
}

describe("LeaseCreationWizard", () => {
	it("clears each selection error as its field is filled (B-05)", async () => {
		const user = userEvent.setup();
		render(<LeaseCreationWizard onSuccess={vi.fn()} />);

		await user.click(screen.getByRole("button", { name: "Next" }));
		expect(errorItems()).toHaveLength(3);

		await user.click(screen.getByRole("button", { name: "pick property" }));
		expect(screen.queryByText("Property is required")).not.toBeInTheDocument();
		expect(screen.getByText("Unit is required")).toBeInTheDocument();
		expect(errorItems()).toHaveLength(2);

		await user.click(screen.getByRole("button", { name: "pick unit" }));
		await user.click(screen.getByRole("button", { name: "pick tenant" }));
		expect(errorItems()).toHaveLength(0);
	});

	// QA 2026-11-29 F28: a step change kept the page's scroll position.
	it("brings the wizard back into view on a step change once scrolled past", async () => {
		const user = userEvent.setup();
		const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
		const rect = vi.spyOn(Element.prototype, "getBoundingClientRect");
		try {
			render(<LeaseCreationWizard onSuccess={vi.fn()} />);
			await user.click(screen.getByRole("button", { name: "pick property" }));
			await user.click(screen.getByRole("button", { name: "pick unit" }));
			await user.click(screen.getByRole("button", { name: "pick tenant" }));

			// The wizard's top has scrolled 300px above the viewport.
			rect.mockReturnValue(DOMRect.fromRect({ x: 0, y: -300, height: 900 }));
			scrollIntoView.mockClear();
			await user.click(screen.getByRole("button", { name: "Next" }));

			expect(termsSeen.length).toBeGreaterThan(0);
			expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });

			// Already in view: the page stays put.
			rect.mockReturnValue(DOMRect.fromRect({ x: 0, y: 120, height: 900 }));
			scrollIntoView.mockClear();
			await user.click(screen.getByRole("button", { name: /back|previous/i }));
			expect(scrollIntoView).not.toHaveBeenCalled();
		} finally {
			scrollIntoView.mockRestore();
			rect.mockRestore();
		}
	});

	it("does not show errors on an edit before any failed advance", async () => {
		const user = userEvent.setup();
		render(<LeaseCreationWizard onSuccess={vi.fn()} />);

		await user.click(screen.getByRole("button", { name: "pick property" }));
		expect(errorItems()).toHaveLength(0);
	});

	it("prefills the rent from the unit but keeps the deposit at $0 (D5)", async () => {
		const user = userEvent.setup();
		render(<LeaseCreationWizard onSuccess={vi.fn()} />);

		await user.click(screen.getByRole("button", { name: "pick property" }));
		await user.click(screen.getByRole("button", { name: "pick unit" }));
		await user.click(screen.getByRole("button", { name: "pick tenant" }));
		await user.click(screen.getByRole("button", { name: "Next" }));

		const terms = termsSeen.at(-1);
		expect(terms?.rent_amount).toBe(1500);
		expect(terms?.security_deposit).toBe(0);
	});

	it("sends an unset occupancy limit as null (B-06)", async () => {
		const user = userEvent.setup();
		const onSuccess = vi.fn();
		render(<LeaseCreationWizard onSuccess={onSuccess} />);

		await user.click(screen.getByRole("button", { name: "pick property" }));
		await user.click(screen.getByRole("button", { name: "pick unit" }));
		await user.click(screen.getByRole("button", { name: "pick tenant" }));
		await user.click(screen.getByRole("button", { name: "Next" }));
		await user.click(screen.getByRole("button", { name: "set dates" }));
		await user.click(screen.getByRole("button", { name: "Next" }));
		expect(screen.getByText("max occupants: undefined")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Next" }));
		await user.click(
			screen.getByRole("button", { name: "Create Draft Lease" }),
		);

		await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("lease-1"));
		// UX-6: past the first step the wizard warns before leaving, until the
		// draft is saved.
		expect(unsavedWarning).toHaveBeenCalledWith(true);
		await waitFor(() => expect(unsavedWarning).toHaveBeenLastCalledWith(false));
		expect(inserts).toHaveLength(1);
		expect(inserts[0]).toMatchObject({
			max_occupants: null,
			security_deposit: 0,
			rent_amount: 1500,
			end_date: "2027-12-31",
		});
	});

	it("sends a month-to-month lease with a null end date (F36)", async () => {
		const user = userEvent.setup();
		const onSuccess = vi.fn();
		render(<LeaseCreationWizard onSuccess={onSuccess} />);

		await user.click(screen.getByRole("button", { name: "pick property" }));
		await user.click(screen.getByRole("button", { name: "pick unit" }));
		await user.click(screen.getByRole("button", { name: "pick tenant" }));
		await user.click(screen.getByRole("button", { name: "Next" }));
		await user.click(
			screen.getByRole("button", { name: "set month-to-month" }),
		);
		await user.click(screen.getByRole("button", { name: "Next" }));
		await user.click(screen.getByRole("button", { name: "Next" }));
		await user.click(
			screen.getByRole("button", { name: "Create Draft Lease" }),
		);

		await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("lease-1"));
		expect(inserts).toHaveLength(1);
		expect(inserts[0]).toMatchObject({
			start_date: "2027-01-01",
			end_date: null,
		});
	});

	it("starts the governing state from the property and keeps the owner's choice", async () => {
		const user = userEvent.setup();
		const onSuccess = vi.fn();
		render(<LeaseCreationWizard onSuccess={onSuccess} />);
		const press = (name: string) =>
			user.click(screen.getByRole("button", { name }));

		await press("pick property");
		await press("pick unit");
		await press("pick tenant");
		await press("Next");
		await press("set dates");
		await press("Next");
		expect(await screen.findByText("governing state: IL")).toBeInTheDocument();
		await press("choose Washington");
		expect(screen.getByText("governing state: WA")).toBeInTheDocument();

		// Another property: its own state again.
		await press("Previous");
		await press("Previous");
		await press("pick other property");
		await press("Next");
		await press("Next");
		expect(screen.getByText("governing state: OH")).toBeInTheDocument();

		await press("Next");
		await press("Create Draft Lease");
		await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("lease-1"));
		expect(inserts[0]).toMatchObject({ governing_state: "OH" });
	});
});
