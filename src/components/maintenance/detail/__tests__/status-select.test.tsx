/**
 * LEFT-03: picking Completed opens the Complete request dialog, with focus in
 * it, and writes nothing itself; any other status is written at once.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import { StatusSelect } from "../status-select";

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("#hooks/api/use-maintenance", () => ({
	useMaintenanceRequestUpdateMutation: () => ({ mutateAsync: update }),
	useCompleteMaintenanceRequestMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("#hooks/api/use-expense-mutations", () => ({
	useCreateExpenseMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("#hooks/api/query-keys/maintenance-keys", () => ({
	maintenanceQueries: {
		expenses: (id: string) => ({
			queryKey: ["maintenance", "expenses", id],
			queryFn: async () => [],
		}),
	},
}));

beforeEach(() => {
	update.mockReset().mockResolvedValue({});
	render(
		<StatusSelect
			currentStatus="open"
			request={{
				id: "req-1",
				title: "Water heater leaking",
				unit_id: "unit-1",
				propertyId: "property-1",
				vendorName: null,
				completion_notes: null,
			}}
			onSuccess={vi.fn()}
		/>,
	);
});

async function pick(name: string) {
	const user = userEvent.setup();
	await user.click(screen.getByRole("combobox", { name: "Change status" }));
	await user.click(await screen.findByRole("option", { name }));
	return user;
}

it("opens the dialog on Completed, focuses its cost, and returns focus on Cancel", async () => {
	const user = await pick("Completed");
	await waitFor(() =>
		expect(screen.getByLabelText("Cost (optional)")).toHaveFocus(),
	);
	expect(update).not.toHaveBeenCalled();
	await user.click(screen.getByRole("button", { name: "Cancel" }));
	await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
});

it("writes any other status at once", async () => {
	await pick("On Hold");
	await waitFor(() =>
		expect(update).toHaveBeenCalledWith({
			id: "req-1",
			data: { status: "on_hold" },
		}),
	);
	expect(screen.queryByRole("dialog")).toBeNull();
});
