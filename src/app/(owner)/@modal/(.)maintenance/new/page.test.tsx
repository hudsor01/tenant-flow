/**
 * NewMaintenanceModal (Intercepting Route) tests
 *
 * DASH-02: hoisted maintenance new modal renders inside the (owner) @modal
 * slot with sibling-parity heading.
 *
 * QA B-09/A-03 (D6): a create in the modal closes it in place through
 * onSuccess={() => router.back()}; it never pushes the new request's route,
 * which would leave the modal open over it (@modal has only default.tsx).
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockBack, mockPush, maintenanceFormProps } = vi.hoisted(() => ({
	mockBack: vi.fn(),
	mockPush: vi.fn(),
	maintenanceFormProps: vi.fn(),
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ back: mockBack, push: mockPush }),
}));

vi.mock("#components/ui/route-modal", () => ({
	RouteModal: ({ title, children }: { title: string; children: ReactNode }) => (
		<div>
			<h2>{title}</h2>
			{children}
		</div>
	),
}));

vi.mock("#components/maintenance/maintenance-form.client", () => ({
	MaintenanceForm: (props: {
		mode: string;
		onSuccess?: (created: { id: string }) => void;
	}) => {
		maintenanceFormProps(props);
		return (
			<button type="button" onClick={() => props.onSuccess?.({ id: "req-9" })}>
				submit-request
			</button>
		);
	},
}));

import NewMaintenanceModal from "./page";

describe("NewMaintenanceModal", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("renders the parity heading and MaintenanceForm in create mode", () => {
		render(<NewMaintenanceModal />);
		expect(screen.getByText("New Maintenance Request")).toBeInTheDocument();
		expect(maintenanceFormProps).toHaveBeenCalledWith(
			expect.objectContaining({ mode: "create" }),
		);
	});

	it("closes the modal via router.back() after a create, without pushing", async () => {
		const user = userEvent.setup();
		render(<NewMaintenanceModal />);
		await user.click(screen.getByText("submit-request"));
		expect(mockBack).toHaveBeenCalledTimes(1);
		expect(mockPush).not.toHaveBeenCalled();
	});
});
