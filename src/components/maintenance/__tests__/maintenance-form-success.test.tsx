/**
 * Where MaintenanceForm goes after a save (QA B-09/A-03, decision D6).
 *
 * The form called router.back() after every save, which suits the
 * intercepting modal but sent a create on the full page /maintenance/new back
 * to whatever page came before it (`/leases?tab=insights` in the QA run). Now:
 *   - full page (no onSuccess): one success toast, then the new request opens;
 *   - modal (onSuccess given): one success toast whose View action opens the
 *     request, and the caller's onSuccess (the modal's router.back()) runs; the
 *     form itself never pushes, which would leave the modal open;
 *   - edit: router.back(), as before.
 *
 * @vitest-environment jsdom
 */

import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MaintenanceRequest } from "#types/core";

const { mockBack, mockPush, mockToastSuccess, captured } = vi.hoisted(() => ({
	mockBack: vi.fn(),
	mockPush: vi.fn(),
	mockToastSuccess: vi.fn(),
	captured: {
		onSuccess: undefined as ((saved: { id: string }) => void) | undefined,
	},
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ back: mockBack, push: mockPush }),
}));
vi.mock("sonner", () => ({ toast: { success: mockToastSuccess } }));
vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({ isLoading: false }),
}));
vi.mock("#hooks/api/use-maintenance", () => ({
	useMaintenanceRequestCreateMutation: () => ({ isPending: false }),
	useMaintenanceRequestUpdateMutation: () => ({ isPending: false }),
}));
vi.mock("#hooks/api/use-properties", () => ({
	useAllProperties: () => ({ data: [], isLoading: false }),
}));
vi.mock("#hooks/api/use-unit", () => ({
	useAllUnits: () => ({ data: [], isLoading: false }),
}));
vi.mock("#hooks/use-maintenance-form", () => ({
	useMaintenanceForm: (options: {
		onSuccess?: (saved: { id: string }) => void;
	}) => {
		captured.onSuccess = options.onSuccess;
		return { handleSubmit: vi.fn() };
	},
}));
vi.mock("../maintenance-form-fields", () => ({
	MaintenanceFormFields: () => null,
}));

import { MaintenanceForm } from "../maintenance-form.client";

type ToastOptions = { action?: { label: string; onClick: () => void } };

function save(id: string) {
	if (!captured.onSuccess) throw new Error("useMaintenanceForm not called");
	captured.onSuccess({ id });
}

describe("MaintenanceForm after a save", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		captured.onSuccess = undefined;
	});

	it("opens the new request after a create on the full page", () => {
		render(<MaintenanceForm mode="create" />);
		save("req-1");
		expect(mockPush).toHaveBeenCalledWith("/maintenance/req-1");
		expect(mockBack).not.toHaveBeenCalled();
		expect(mockToastSuccess).toHaveBeenCalledTimes(1);
		expect(mockToastSuccess).toHaveBeenCalledWith(
			"Maintenance request created",
		);
	});

	it("hands a create in the modal to onSuccess and offers View in the toast", () => {
		const onSuccess = vi.fn<(created: MaintenanceRequest) => void>();
		render(<MaintenanceForm mode="create" onSuccess={onSuccess} />);
		save("req-2");

		expect(onSuccess).toHaveBeenCalledWith({ id: "req-2" });
		expect(mockPush).not.toHaveBeenCalled();
		expect(mockBack).not.toHaveBeenCalled();
		expect(mockToastSuccess).toHaveBeenCalledTimes(1);
		const [message, options] = mockToastSuccess.mock.calls[0] as [
			string,
			ToastOptions,
		];
		expect(message).toBe("Maintenance request created");
		expect(options.action?.label).toBe("View");

		options.action?.onClick();
		expect(mockPush).toHaveBeenCalledWith("/maintenance/req-2");
	});

	it("goes back after an edit, with no toast of its own", () => {
		render(<MaintenanceForm mode="edit" />);
		save("req-3");
		expect(mockBack).toHaveBeenCalledTimes(1);
		expect(mockPush).not.toHaveBeenCalled();
		expect(mockToastSuccess).not.toHaveBeenCalled();
	});
});
