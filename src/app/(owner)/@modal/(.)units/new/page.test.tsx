/**
 * NewUnitModal (Intercepting Route) tests
 *
 * DASH-04/15: the create-unit modal passes onSuccess={() => router.back()} so
 * UnitForm closes in place instead of navigating; `?property=` (the property
 * detail's Add unit link, C-02) reaches UnitForm as `propertyId`.
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockBack, searchParams, unitFormProps } = vi.hoisted(() => ({
	mockBack: vi.fn(),
	unitFormProps: vi.fn(),
	searchParams: { current: new URLSearchParams() },
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ back: mockBack }),
	useSearchParams: () => searchParams.current,
}));

vi.mock("#components/ui/route-modal", () => ({
	RouteModal: ({ title, children }: { title: string; children: ReactNode }) => (
		<div>
			<h2>{title}</h2>
			{children}
		</div>
	),
}));

vi.mock("#components/units/unit-form.client", () => ({
	UnitForm: (props: { mode: string; onSuccess?: () => void }) => {
		unitFormProps(props);
		return (
			<button type="button" onClick={() => props.onSuccess?.()}>
				submit-unit
			</button>
		);
	},
}));

import NewUnitModal from "./page";

function renderModal(property?: string) {
	searchParams.current = new URLSearchParams(property ? { property } : {});
	return render(<NewUnitModal />);
}

describe("NewUnitModal", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("renders the create heading and UnitForm in create mode", () => {
		renderModal();
		expect(screen.getByText("Add Unit")).toBeInTheDocument();
		expect(unitFormProps).toHaveBeenCalledWith(
			expect.objectContaining({ mode: "create" }),
		);
	});

	it("preselects the property it was opened from (C-02)", () => {
		renderModal("prop-1");
		expect(unitFormProps).toHaveBeenCalledWith(
			expect.objectContaining({ mode: "create", propertyId: "prop-1" }),
		);
	});

	it("closes the modal via router.back() after a successful create", async () => {
		const user = userEvent.setup();
		renderModal();
		await user.click(screen.getByText("submit-unit"));
		expect(mockBack).toHaveBeenCalledTimes(1);
	});
});
