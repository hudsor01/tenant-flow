/**
 * UnitForm create-push guard tests
 *
 * DASH-04, C-02: a save prefers `onSuccess` over navigating — inside a modal
 * `onSuccess` closes in place; only the full page (no onSuccess) navigates: to
 * the `?property=` property it was opened from, else to the units list.
 *
 * @vitest-environment jsdom
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Unit } from "#types/core";

const mockPush = vi.fn();
const mockCreate = vi.fn().mockResolvedValue({ id: "u1" });
const mockUpdate = vi.fn().mockResolvedValue({ id: "u1" });

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: mockPush, back: vi.fn() }),
}));

vi.mock("#hooks/api/use-unit", () => ({
	useCreateUnitMutation: () => ({ mutateAsync: mockCreate, isPending: false }),
	useUpdateUnitMutation: () => ({ mutateAsync: mockUpdate, isPending: false }),
}));

vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({ isLoading: false }),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@tanstack/react-query")>();
	return {
		...actual,
		useQuery: () => ({ data: undefined }),
		useQueryClient: () => ({ setQueryData: vi.fn() }),
	};
});

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn() },
}));

// Expose an imperative submit trigger; the real fields are exercised elsewhere.
vi.mock("./unit-form-fields", () => ({
	UnitFormFields: ({ form }: { form: { handleSubmit: () => void } }) => (
		<button type="button" onClick={() => form.handleSubmit()}>
			submit-unit-form
		</button>
	),
}));

import { UnitForm } from "./unit-form.client";

const validUnit: Unit = {
	id: "u1",
	owner_user_id: "owner-1",
	property_id: "prop-1",
	unit_number: "101",
	bedrooms: 2,
	bathrooms: 1,
	square_feet: 800,
	rent_amount: 1500,
	rent_currency: "USD",
	rent_period: "monthly",
	status: "available",
	created_at: "2024-01-01T00:00:00Z",
	updated_at: "2024-01-01T00:00:00Z",
};

describe("UnitForm create-push guard", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("calls onSuccess and does NOT navigate when onSuccess is provided", async () => {
		const onSuccess = vi.fn();
		render(<UnitForm mode="create" unit={validUnit} onSuccess={onSuccess} />);

		await userEvent.click(screen.getByText("submit-unit-form"));

		await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
		expect(onSuccess).toHaveBeenCalledTimes(1);
		expect(mockPush).not.toHaveBeenCalled();
	});

	it("pushes to the units list when no onSuccess is provided (full page)", async () => {
		render(<UnitForm mode="create" unit={validUnit} />);

		await userEvent.click(screen.getByText("submit-unit-form"));

		await waitFor(() =>
			expect(mockPush).toHaveBeenCalledWith("/properties/units"),
		);
		expect(mockCreate).toHaveBeenCalledTimes(1);
	});

	it("pushes to the ?property= property when the full page came from one", async () => {
		const propertyId = "22222222-2222-4222-8222-222222222222";
		render(<UnitForm mode="create" unit={validUnit} propertyId={propertyId} />);

		await userEvent.click(screen.getByText("submit-unit-form"));

		await waitFor(() =>
			expect(mockPush).toHaveBeenCalledWith(`/properties/${propertyId}`),
		);
	});

	it("the full edit page navigates after a save too", async () => {
		render(<UnitForm mode="edit" unit={validUnit} />);

		await userEvent.click(screen.getByText("submit-unit-form"));

		await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
		expect(mockPush).toHaveBeenCalledWith("/properties/units");
	});

	it("the edit modal closes in place instead", async () => {
		const onSuccess = vi.fn();
		render(<UnitForm mode="edit" unit={validUnit} onSuccess={onSuccess} />);

		await userEvent.click(screen.getByText("submit-unit-form"));

		await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
		expect(mockPush).not.toHaveBeenCalled();
	});
});
