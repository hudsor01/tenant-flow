/**
 * LEFT-03: completing a request asks for its cost and a note. The cost is
 * saved as an expense, the note on the request, and a failed expense can be
 * retried without completing the request twice.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import { render } from "#test/utils/test-render";
import {
	type CompletableRequest,
	CompleteRequestDialog,
} from "../complete-request-dialog";

const { complete, createExpense, recorded } = vi.hoisted(() => ({
	complete: vi.fn(),
	createExpense: vi.fn(),
	recorded: { rows: [] as { amount: number }[] },
}));

vi.mock("#hooks/api/use-maintenance", () => ({
	useCompleteMaintenanceRequestMutation: () => ({ mutateAsync: complete }),
}));
vi.mock("#hooks/api/use-expense-mutations", () => ({
	useCreateExpenseMutation: () => ({ mutateAsync: createExpense }),
}));
vi.mock("#hooks/api/query-keys/maintenance-keys", () => ({
	maintenanceQueries: {
		expenses: (id: string) => ({
			queryKey: ["maintenance", "expenses", id],
			queryFn: async () => recorded.rows,
		}),
	},
}));

const REQUEST: CompletableRequest = {
	id: "req-1",
	title: "Water heater leaking",
	unit_id: "unit-1",
	propertyId: "property-1",
	vendorName: "Example Plumbing",
	completion_notes: null,
};

beforeEach(() => {
	complete.mockReset().mockResolvedValue({});
	createExpense.mockReset().mockResolvedValue("expense-1");
	recorded.rows = [];
});

function openDialog(request: CompletableRequest = REQUEST) {
	const onClose = vi.fn();
	render(<CompleteRequestDialog request={request} open onClose={onClose} />);
	return { user: userEvent.setup(), onClose };
}

const submit = () => screen.getByRole("button", { name: "Complete request" });

describe("CompleteRequestDialog", () => {
	it("saves the note on the request and the cost as an expense", async () => {
		const { user, onClose } = openDialog();
		await user.type(screen.getByLabelText("Cost (optional)"), "235.50");
		await user.type(screen.getByLabelText("Note (optional)"), " New valve ");
		await user.click(submit());

		await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
		expect(complete).toHaveBeenCalledWith({
			id: "req-1",
			data: {
				status: "completed",
				completed_at: expect.any(String),
				completion_notes: "New valve",
			},
		});
		expect(createExpense).toHaveBeenCalledWith({
			amount: "235.50",
			expense_date: formatLocalYmd(new Date()),
			property_id: "property-1",
			unit_id: "unit-1",
			category: "repairs",
			vendor_name: "Example Plumbing",
			description: "Water heater leaking",
			maintenance_request_id: "req-1",
		});
	});

	it("completes with nothing entered, and records no expense", async () => {
		const { user, onClose } = openDialog();
		await user.click(submit());
		await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
		expect(complete.mock.calls[0]?.[0].data.completion_notes).toBeNull();
		expect(createExpense).not.toHaveBeenCalled();
	});

	it("says what is already recorded, so a cost is not entered twice", async () => {
		recorded.rows = [{ amount: 200 }, { amount: 35 }];
		openDialog();
		expect(
			await screen.findByText(/^\$235\.00 is already recorded/),
		).toBeInTheDocument();
	});

	it("refuses a zero cost inline and completes nothing", async () => {
		const { user } = openDialog();
		await user.type(screen.getByLabelText("Cost (optional)"), "0");
		await user.click(submit());
		expect(
			await screen.findByText(/greater than \$0, or leave it empty/),
		).toBeInTheDocument();
		expect(complete).not.toHaveBeenCalled();
	});

	it("retries a failed expense alone", async () => {
		createExpense.mockRejectedValueOnce(new Error("offline"));
		const { user, onClose } = openDialog();
		await user.type(screen.getByLabelText("Cost (optional)"), "90");
		await user.click(submit());

		await user.click(
			await screen.findByRole("button", { name: "Save expense" }),
		);
		await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
		expect(complete).toHaveBeenCalledTimes(1);
		expect(createExpense).toHaveBeenCalledTimes(2);
	});

	it("cancels without completing", async () => {
		const { user, onClose } = openDialog();
		await user.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onClose).toHaveBeenCalledWith(false);
		expect(complete).not.toHaveBeenCalled();
	});

	it("asks for no cost when the request's unit is not visible", () => {
		openDialog({ ...REQUEST, propertyId: null });
		expect(screen.queryByLabelText("Cost (optional)")).toBeNull();
		expect(screen.getByLabelText("Note (optional)")).toBeInTheDocument();
	});
});
