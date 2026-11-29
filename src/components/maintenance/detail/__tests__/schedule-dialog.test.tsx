/**
 * A-04: the Schedule Work dialog shows its date rule inline under the field
 * (it used to toast "Please select a date").
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import { render } from "#test/utils/test-render";
import { ScheduleDialog } from "../schedule-dialog";

const { mutateAsync, toastError } = vi.hoisted(() => ({
	mutateAsync: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: toastError },
}));

vi.mock("#hooks/api/use-maintenance", () => ({
	useMaintenanceRequestUpdateMutation: () => ({
		mutateAsync,
		isPending: false,
	}),
}));

beforeEach(() => {
	mutateAsync.mockReset();
	mutateAsync.mockResolvedValue({});
	toastError.mockClear();
});

async function openDialog() {
	const user = userEvent.setup();
	const onSuccess = vi.fn();
	render(<ScheduleDialog maintenanceId="req-1" onSuccess={onSuccess} />);
	await user.click(screen.getByRole("button", { name: "Schedule" }));
	return { user, onSuccess };
}

describe("ScheduleDialog", () => {
	it("shows a missing date inline, not as a toast", async () => {
		const { user } = await openDialog();

		await user.click(screen.getByRole("button", { name: "Save" }));

		expect(await screen.findByText("Select a date")).toBeInTheDocument();
		expect(mutateAsync).not.toHaveBeenCalled();
		expect(toastError).not.toHaveBeenCalled();
	});

	it("rejects a past date inline", async () => {
		const { user } = await openDialog();

		await user.type(screen.getByLabelText("Date *"), "2000-01-01");
		await user.click(screen.getByRole("button", { name: "Save" }));

		expect(
			await screen.findByText("Pick today or a later date"),
		).toBeInTheDocument();
		expect(mutateAsync).not.toHaveBeenCalled();
	});

	it("saves today's date", async () => {
		const { user, onSuccess } = await openDialog();
		const today = formatLocalYmd(new Date());

		await user.type(screen.getByLabelText("Date *"), today);
		await user.click(screen.getByRole("button", { name: "Save" }));

		await waitFor(() => expect(onSuccess).toHaveBeenCalled());
		expect(mutateAsync).toHaveBeenCalledWith({
			id: "req-1",
			data: { scheduled_date: today },
		});
	});
});
