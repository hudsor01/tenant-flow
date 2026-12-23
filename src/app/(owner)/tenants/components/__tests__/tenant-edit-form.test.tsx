/**
 * The tenant edit form edits the tenant, not only the emergency contact
 * (QA 2026-11-28, L-14, D4).
 *
 * The drawer's "Edit Profile" opened "Edit Tenant Information", which held the
 * emergency contact alone: an owner could not correct a tenant's name, email
 * or phone anywhere. The edit form now holds them, required
 * as on the add-tenant form (phone optional), with the errors under each field.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactElement, Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EditTenantModal from "#app/(owner)/@modal/(.)tenants/[id]/edit/page";
import { TenantDetailSheet } from "#components/tenants/tenant-detail-sheet";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { DEFAULT_TENANT } from "#test/utils/test-data";
import { TenantEditForm } from "../tenant-edit-form.client";

const mocks = vi.hoisted(() => ({
	update: vi.fn(),
	push: vi.fn(),
	back: vi.fn(),
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: mocks.push, back: mocks.back }),
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

vi.mock("#hooks/api/use-tenant-mutations", () => ({
	useUpdateTenantMutation: () => ({
		mutateAsync: mocks.update,
		isPending: false,
	}),
}));

const TENANT_ID = "7b1f4a0e-0000-4000-8000-000000000002";

async function renderForm(
	form: ReactElement = <TenantEditForm id={TENANT_ID} />,
) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
			mutations: { retry: false },
		},
	});
	queryClient.setQueryData(tenantQueries.detail(TENANT_ID).queryKey, {
		...DEFAULT_TENANT,
		id: TENANT_ID,
		first_name: "Jane",
		last_name: "Doe",
		name: "Jane Doe",
		email: "jane@example.com",
		phone: "(512) 555-0111",
	});
	await act(async () => {
		render(
			<QueryClientProvider client={queryClient}>
				<Suspense fallback={null}>{form}</Suspense>
			</QueryClientProvider>,
		);
	});
	return screen.findByRole("button", { name: /save changes/i });
}

describe("TenantEditForm (L-14)", () => {
	beforeEach(() => {
		mocks.update.mockReset().mockResolvedValue({ ...DEFAULT_TENANT });
	});

	it("holds the tenant's name, email and phone, under no title of its own", async () => {
		await renderForm();
		// The page (FormPage) or dialog (RouteModal) draws "Edit Tenant".
		expect(screen.queryByText(/edit tenant/i)).toBeNull();
		expect(screen.getByLabelText(/first name/i)).toHaveValue("Jane");
		expect(screen.getByLabelText(/last name/i)).toHaveValue("Doe");
		expect(screen.getByLabelText(/email address/i)).toHaveValue(
			"jane@example.com",
		);
		expect(screen.getByLabelText(/^phone number/i)).toHaveValue(
			"(512) 555-0111",
		);
		expect(screen.getByLabelText(/first name/i)).toHaveFocus();
	});

	it("saves a corrected name and email, keeps the display name in step and clears the phone with null", async () => {
		const save = await renderForm();
		const user = userEvent.setup();
		await user.clear(screen.getByLabelText(/last name/i));
		await user.type(screen.getByLabelText(/last name/i), "Smith");
		await user.clear(screen.getByLabelText(/email address/i));
		await user.type(
			screen.getByLabelText(/email address/i),
			"jane.smith@example.com",
		);
		await user.clear(screen.getByLabelText(/^phone number/i));
		await user.click(save);
		await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
		expect(mocks.update).toHaveBeenCalledWith({
			id: TENANT_ID,
			data: expect.objectContaining({
				first_name: "Jane",
				last_name: "Smith",
				name: "Jane Smith",
				email: "jane.smith@example.com",
				phone: null,
			}),
		});
	});

	it("shows the required-field errors inline and saves nothing", async () => {
		const save = await renderForm();
		const user = userEvent.setup();
		await user.clear(screen.getByLabelText(/first name/i));
		await user.clear(screen.getByLabelText(/email address/i));
		await user.type(screen.getByLabelText(/email address/i), "not-an-email");
		await user.click(save);
		expect(
			await screen.findByText("First name is required"),
		).toBeInTheDocument();
		expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it("clears the email when it is left blank", async () => {
		const save = await renderForm();
		const user = userEvent.setup();
		await user.clear(screen.getByLabelText(/email address/i));
		await user.click(save);
		await waitFor(() =>
			expect(mocks.update).toHaveBeenCalledWith(
				expect.objectContaining({
					data: expect.objectContaining({ email: null }),
				}),
			),
		);
	});
});

// Fix list 2026-12 UX-9: the modal pushed the tenant's page on a save, which
// leaves the modal's slot as it is, so the dialog stayed open over it.
describe("after a save (UX-9)", () => {
	beforeEach(() => {
		mocks.push.mockReset();
		mocks.back.mockReset();
		mocks.update.mockReset().mockResolvedValue({ ...DEFAULT_TENANT });
	});

	/** Resolved for React's use(), so the modal renders without suspending. */
	function resolvedParams(id: string): Promise<{ id: string }> {
		return Object.assign(Promise.resolve({ id }), {
			status: "fulfilled",
			value: { id },
		});
	}

	it("the modal closes in place and opens no other page", async () => {
		const save = await renderForm(
			<EditTenantModal params={resolvedParams(TENANT_ID)} />,
		);
		expect(
			screen.getByRole("dialog", { name: "Edit Tenant" }),
		).toBeInTheDocument();
		await userEvent.setup().click(save);

		await waitFor(() => expect(mocks.back).toHaveBeenCalledTimes(1));
		expect(mocks.push).not.toHaveBeenCalled();
	});

	it("the modal stays open when the save fails", async () => {
		mocks.update.mockRejectedValueOnce(new Error("offline"));
		const save = await renderForm(
			<EditTenantModal params={resolvedParams(TENANT_ID)} />,
		);
		await userEvent.setup().click(save);

		await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
		expect(mocks.back).not.toHaveBeenCalled();
	});

	it("the full page opens the tenant's page", async () => {
		const save = await renderForm();
		await userEvent.setup().click(save);

		await waitFor(() =>
			expect(mocks.push).toHaveBeenCalledExactlyOnceWith(
				`/tenants/${TENANT_ID}`,
			),
		);
		expect(mocks.back).not.toHaveBeenCalled();
	});
});

describe("the tenant drawer's edit button (L-14, D-06)", () => {
	it('reads "Edit tenant", the form it opens', async () => {
		const onEdit = vi.fn();
		render(
			<TenantDetailSheet
				tenant={{
					id: "t1",
					fullName: "Jane Doe",
					email: "jane@example.com",
					totalPaid: 0,
				}}
				isOpen
				onOpenChange={vi.fn()}
				onEdit={onEdit}
				onContact={vi.fn()}
				onViewLease={vi.fn()}
			/>,
		);
		await userEvent
			.setup()
			.click(screen.getByRole("button", { name: "Edit tenant" }));
		expect(onEdit).toHaveBeenCalledExactlyOnceWith("t1");
		expect(screen.queryByRole("button", { name: "Edit Profile" })).toBeNull();
	});
});
