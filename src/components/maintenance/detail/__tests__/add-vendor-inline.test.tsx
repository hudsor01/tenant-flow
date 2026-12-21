/**
 * @vitest-environment jsdom
 * Adding a vendor from the maintenance request itself (fix list 2026-12
 * UX-14): from the request form, where the new vendor is picked, and from the
 * detail page's vendor card, where it is assigned. The real vendor hook, dialog
 * and picker run; only Supabase and the request's own writes are mocked.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MaintenanceDetailRow } from "#hooks/api/query-keys/maintenance-mappers";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { DEFAULT_MAINTENANCE_REQUEST } from "#test/utils/test-data";

const mocks = vi.hoisted(() => ({
	from: vi.fn(),
	assign: vi.fn(),
	createRequest: vi.fn(),
	updateRequest: vi.fn(),
	back: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));
vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({ isLoading: false }),
}));
vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn(), back: mocks.back }),
}));
vi.mock("#hooks/api/use-maintenance", () => ({
	useMaintenanceVendorMutation: () => ({
		mutateAsync: mocks.assign,
		isPending: false,
	}),
	useMaintenanceRequestCreateMutation: () => ({
		mutateAsync: mocks.createRequest,
		isPending: false,
	}),
	useMaintenanceRequestUpdateMutation: () => ({
		mutateAsync: mocks.updateRequest,
		isPending: false,
	}),
}));
vi.mock("#hooks/api/use-properties", () => ({
	useAllProperties: () => ({ data: [], isLoading: false }),
}));
vi.mock("#hooks/api/use-unit", () => ({
	useAllUnits: () => ({ data: [], isLoading: false }),
}));
vi.mock("#hooks/api/use-tenant", () => ({
	useAllTenants: () => ({ data: [] }),
}));

import { RouteModal } from "#components/ui/route-modal";
import { MaintenanceForm } from "../../maintenance-form.client";
import { VendorCard } from "../vendor-card";

const vendorRow = (id: string, name: string) => ({
	id,
	owner_user_id: "owner-1",
	name,
	email: null,
	phone: null,
	trade: "general",
	hourly_rate: null,
	status: "active",
	notes: null,
	created_at: "2026-12-01T00:00:00Z",
	updated_at: "2026-12-01T00:00:00Z",
});
const ACE = vendorRow("0a0a0a0a-0000-4000-8000-00000000beef", "Ace Plumbing");
const NEW = vendorRow(
	"0c0c0c0c-0000-4000-8000-00000000beef",
	"Bright Electric",
);

const REQUEST: MaintenanceDetailRow = {
	...DEFAULT_MAINTENANCE_REQUEST,
	id: "11111111-0000-4000-8000-000000000001",
	unit_id: "22222222-0000-4000-8000-000000000001",
	tenant_id: "33333333-0000-4000-8000-000000000001",
	title: "Kitchen faucet leak",
	description: "The kitchen faucet leaks under the sink",
	vendor_id: null,
	tenantEmail: null,
	tenantPhone: null,
	vendorTrade: null,
	vendorPhone: null,
	vendorEmail: null,
};

/**
 * The first vendor list read answers `listed`; every later one hangs, so what
 * the picker shows after a create is what the create itself put there.
 */
function serve(listed: ReturnType<typeof vendorRow>[], createError?: unknown) {
	let reads = 0;
	mocks.from.mockImplementation(() => {
		const chain = createQueryChain({
			data: createError ? null : NEW,
			error: createError,
		});
		chain.range = vi.fn(() =>
			reads++ === 0
				? Promise.resolve({ data: listed, error: null })
				: new Promise(() => undefined),
		);
		return chain;
	});
}

function show(ui: ReactElement) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(
		<QueryClientProvider client={client}>{ui}</QueryClientProvider>,
	);
}

const picker = () => screen.findByRole("combobox", { name: /vendor/i });

async function addVendor(user: ReturnType<typeof userEvent.setup>) {
	await waitFor(async () => expect(await picker()).toBeEnabled());
	await user.click(screen.getByRole("button", { name: "Add a vendor" }));
	const dialog = await screen.findByRole("dialog", { name: "Add Vendor" });
	await user.type(within(dialog).getByLabelText("Name *"), "Bright Electric");
	await user.click(within(dialog).getByRole("button", { name: "Add Vendor" }));
	return dialog;
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.assign.mockResolvedValue(REQUEST);
	mocks.updateRequest.mockResolvedValue(REQUEST);
});

describe("in the request form", () => {
	it("picks the new vendor by name at once, and does not submit the request", async () => {
		serve([ACE]);
		const user = userEvent.setup();
		// A filled request: a submit that escaped the dialog would save it.
		show(<MaintenanceForm mode="edit" request={REQUEST} />);
		await addVendor(user);

		await waitFor(async () =>
			expect(await picker()).toHaveTextContent(
				"Bright Electric · General Contractor",
			),
		);
		expect(await picker()).not.toHaveTextContent("inactive");
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(mocks.updateRequest).not.toHaveBeenCalled();

		// Positive control: the request itself still saves, with the vendor.
		await user.click(screen.getByRole("button", { name: "Save Changes" }));
		await waitFor(() =>
			expect(mocks.updateRequest).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({
					data: expect.objectContaining({ vendor_id: NEW.id }),
				}),
			),
		);
	});

	it("Escape closes the vendor dialog and leaves the request's open", async () => {
		serve([ACE]);
		const user = userEvent.setup();
		show(
			<RouteModal title="New Maintenance Request">
				<MaintenanceForm mode="create" onSuccess={vi.fn()} />
			</RouteModal>,
		);
		await waitFor(async () => expect(await picker()).toBeEnabled());
		await user.click(screen.getByRole("button", { name: "Add a vendor" }));
		await screen.findByRole("dialog", { name: "Add Vendor" });

		await user.keyboard("{Escape}");

		await waitFor(() =>
			expect(screen.queryByRole("dialog", { name: "Add Vendor" })).toBeNull(),
		);
		expect(
			screen.getByRole("dialog", { name: "New Maintenance Request" }),
		).toBeInTheDocument();
		expect(mocks.back).not.toHaveBeenCalled();
	});
});

describe("on the detail page's vendor card", () => {
	it("assigns the owner's first vendor as it is added", async () => {
		serve([]);
		show(<VendorCard request={REQUEST} />);
		await screen.findByText("You have no vendors yet.");
		await addVendor(userEvent.setup());

		await waitFor(() =>
			expect(mocks.assign).toHaveBeenCalledExactlyOnceWith({
				id: REQUEST.id,
				data: { vendor_id: NEW.id },
			}),
		);
	});

	it("still offers the new vendor when assigning it fails", async () => {
		mocks.assign.mockRejectedValueOnce(new Error("offline"));
		serve([ACE]);
		const user = userEvent.setup();
		show(<VendorCard request={REQUEST} />);
		await addVendor(user);
		await waitFor(() => expect(mocks.assign).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

		await user.click(await picker());
		expect(
			await screen.findByRole("option", {
				name: "Bright Electric · General Contractor",
			}),
		).toBeInTheDocument();
	});

	it("assigns nothing, and stays open, when the vendor is not saved", async () => {
		const logged = expectConsole();
		serve([ACE], { code: "XX000", message: "down", details: "", hint: "" });
		show(<VendorCard request={REQUEST} />);
		const dialog = await addVendor(userEvent.setup());

		await waitFor(() => expect(logged).toHaveBeenCalledTimes(1));
		expect(String(logged.mock.calls[0]?.[0])).toContain("Add vendor failed");
		expect(dialog).toBeInTheDocument();
		expect(mocks.assign).not.toHaveBeenCalled();
	});

	it("calls a vendor inactive only once the active list has loaded", async () => {
		mocks.from.mockImplementation(() => {
			const chain = createQueryChain({ data: [], error: null });
			chain.range = vi.fn(() => new Promise(() => undefined));
			return chain;
		});
		show(
			<VendorCard
				request={{ ...REQUEST, vendor_id: ACE.id, vendorName: ACE.name }}
			/>,
		);
		expect((await picker()).textContent).toBe("Ace Plumbing");
	});
});
