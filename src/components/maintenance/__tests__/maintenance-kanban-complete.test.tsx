/**
 * LEFT-03: a card dropped on Completed opens the Complete request dialog
 * instead of writing the status; a drop on another column still writes it.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapMaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { MAINTENANCE_LIST_POSTGREST_ROW } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";

const { mockFrom, dnd } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	dnd: { end: (_event: unknown): void => {} },
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@dnd-kit/core", async (original) => ({
	...(await original<typeof import("@dnd-kit/core")>()),
	DndContext: ({
		children,
		onDragEnd,
	}: {
		children: ReactNode;
		onDragEnd: (event: unknown) => void;
	}) => {
		dnd.end = onDragEnd;
		return <div>{children}</div>;
	},
	DragOverlay: () => null,
}));

import { MaintenanceKanban } from "../kanban/maintenance-kanban.client";

const REQUEST = {
	...mapMaintenanceListRow(MAINTENANCE_LIST_POSTGREST_ROW),
	status: "open",
};

function drop(status: string) {
	act(() =>
		dnd.end({
			active: { id: REQUEST.id },
			over: { data: { current: { type: "column", status } } },
		}),
	);
}

let chain: ReturnType<typeof createQueryChain>;
beforeEach(() => {
	chain = createQueryChain({ data: [], error: null });
	mockFrom.mockReset().mockReturnValue(chain);
	render(<MaintenanceKanban initialRequests={[REQUEST]} />);
});

describe("dropping a card on the board", () => {
	it("on Completed asks first, and Cancel writes nothing", async () => {
		drop("completed");
		const user = userEvent.setup();
		await user.click(await screen.findByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(chain.update).not.toHaveBeenCalled();
	});

	it("on In Progress writes the status at once", async () => {
		drop("in_progress");
		await waitFor(() =>
			expect(chain.update).toHaveBeenCalledWith({
				status: "in_progress",
				completed_at: null,
			}),
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
