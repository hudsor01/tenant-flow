/**
 * Property key dates (phase 69): how soon a date reads, what the form refuses,
 * what the property card sends, and what the dashboard lists.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PropertyKeyDate } from "#hooks/api/query-keys/property-key-date-keys";
import { keyDateFormSchema } from "#lib/validation/property-key-dates";
import { documentName } from "../document-name";
import { dueIn, keyDateName, repeatLabel } from "../key-date-labels";
import { PropertyKeyDatesCard } from "../property-key-dates-card";
import { UpcomingKeyDatesCard } from "../upcoming-key-dates-card";

const { query, create, update, complete, remove } = vi.hoisted(() => ({
	query: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	complete: vi.fn(),
	remove: vi.fn(),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: (options: { queryKey: readonly unknown[] }) => query(options),
}));
vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-27",
}));
vi.mock("#hooks/api/use-property-key-dates", () => ({
	useCreateKeyDateMutation: () => ({ mutateAsync: create }),
	useUpdateKeyDateMutation: () => ({ mutateAsync: update }),
	useCompleteKeyDateMutation: () => ({ mutate: complete, isPending: false }),
	useDeleteKeyDateMutation: () => ({ mutate: remove, isPending: false }),
}));

const PROPERTY = "11111111-1111-4111-8111-111111111111";

const keyDate = (extra: Partial<PropertyKeyDate> = {}): PropertyKeyDate => ({
	id: "date-1",
	property_id: PROPERTY,
	kind: "insurance",
	label: null,
	due_date: "2027-01-05",
	repeat_months: 12,
	notes: null,
	document_id: null,
	completed_on: null,
	last_completed_on: null,
	...extra,
});

const ready = (data: unknown) => ({
	data,
	isPending: false,
	isError: false,
	refetch: vi.fn(),
});

function showCard(rows: PropertyKeyDate[], status: "active" | "inactive") {
	query.mockImplementation((options: { queryKey: readonly unknown[] }) =>
		options.queryKey[0] === "documents"
			? ready({
					rows: [
						{
							id: "doc-1",
							title: null,
							file_path: `property/${PROPERTY}/1766800000000-policy.pdf`,
							signed_url: "https://files.example/policy",
						},
					],
					totalCount: 1,
				})
			: ready(rows),
	);
	render(
		<PropertyKeyDatesCard propertyId={PROPERTY} propertyStatus={status} />,
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	create.mockResolvedValue(undefined);
	update.mockResolvedValue(undefined);
});

describe("labels", () => {
	it.each([
		["2026-12-24", "3 days overdue", "text-destructive-text"],
		["2026-12-26", "1 day overdue", "text-destructive-text"],
		["2026-12-27", "Today", "text-destructive-text"],
		["2027-01-03", "7 days", "text-destructive-text"],
		["2027-01-04", "8 days", "text-warning-text"],
		["2027-01-27", "31 days", "text-muted-foreground"],
	])("%s reads %s", (due, text, tone) => {
		expect(dueIn(due, "2026-12-27")).toEqual({ text, tone });
	});

	it("names a date by its label, else its type", () => {
		expect(keyDateName({ kind: "property_tax", label: null })).toBe(
			"Property tax",
		);
		expect(keyDateName({ kind: "other", label: "Pool permit" })).toBe(
			"Pool permit",
		);
		expect(repeatLabel(24)).toBe("Every 2 years");
		expect(repeatLabel(null)).toBe("Does not repeat");
	});

	it("drops the upload timestamp from a file with no title", () => {
		expect(
			documentName({ title: null, file_path: "a/b/1766800000000-policy.pdf" }),
		).toBe("policy.pdf");
		expect(documentName({ title: "Policy", file_path: "a/b/c.pdf" })).toBe(
			"Policy",
		);
	});
});

describe("the form's rules", () => {
	const values = {
		kind: "insurance",
		label: "",
		due_date: "2027-03-01",
		repeat: "12",
		document_id: "none",
		notes: "",
	};
	const paths = (extra: object) =>
		keyDateFormSchema
			.safeParse({ ...values, ...extra })
			.error?.issues.map((issue) => issue.path.join(".")) ?? [];

	it("needs a date, and a name only for Other", () => {
		expect(paths({})).toEqual([]);
		expect(paths({ due_date: "" })).toEqual(["due_date"]);
		expect(paths({ due_date: "1999-12-31" })).toEqual(["due_date"]);
		expect(paths({ kind: "other", label: "  " })).toEqual(["label"]);
		expect(paths({ kind: "other", label: "Pool permit" })).toEqual([]);
		expect(paths({ repeat: "5" })).toEqual(["repeat"]);
	});
});

describe("PropertyKeyDatesCard", () => {
	it("marks the date on screen done, and links its file", async () => {
		showCard([keyDate({ document_id: "doc-1" })], "active");
		expect(screen.getByText("9 days")).toBeInTheDocument();
		expect(
			screen.getByText("Due Jan 5, 2027 · Every year"),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "policy.pdf" })).toHaveAttribute(
			"href",
			"https://files.example/policy",
		);
		await userEvent.click(
			screen.getByRole("button", { name: "Mark done: Insurance" }),
		);
		expect(complete).toHaveBeenCalledWith({
			id: "date-1",
			dueDate: "2027-01-05",
			today: "2026-12-27",
		});
	});

	it("shows a finished one-time date as done, with nothing left to mark", () => {
		showCard(
			[
				keyDate({
					repeat_months: null,
					completed_on: "2026-12-20",
					last_completed_on: "2026-12-20",
				}),
			],
			"active",
		);
		expect(screen.getByText("Done Dec 20, 2026")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /mark done/i })).toBeNull();
	});

	it("adds nothing to a deleted property", () => {
		showCard([], "inactive");
		expect(screen.queryByRole("button", { name: "Add key date" })).toBeNull();
	});

	it("adds a date with the form's values", async () => {
		showCard([], "active");
		await userEvent.click(screen.getByRole("button", { name: "Add key date" }));
		const dialog = within(await screen.findByRole("dialog"));
		await userEvent.type(dialog.getByLabelText("Next due date"), "2027-03-01");
		await userEvent.click(dialog.getByRole("button", { name: "Add key date" }));
		await waitFor(() =>
			expect(create).toHaveBeenCalledWith({
				propertyId: PROPERTY,
				values: {
					kind: "insurance",
					label: "",
					due_date: "2027-03-01",
					repeat: "12",
					document_id: "none",
					notes: "",
				},
			}),
		);
		expect(update).not.toHaveBeenCalled();
	});

	it("edits the date it was opened on", async () => {
		showCard([keyDate({ notes: "Ask about flood cover" })], "active");
		await userEvent.click(
			screen.getByRole("button", { name: "Edit Insurance" }),
		);
		const dialog = within(await screen.findByRole("dialog"));
		expect(dialog.getByLabelText("Notes (optional)")).toHaveValue(
			"Ask about flood cover",
		);
		await userEvent.click(dialog.getByRole("button", { name: "Save changes" }));
		await waitFor(() =>
			expect(update).toHaveBeenCalledWith(
				expect.objectContaining({ id: "date-1" }),
			),
		);
		expect(create).not.toHaveBeenCalled();
	});

	it("deletes only after the question", async () => {
		showCard([keyDate()], "active");
		await userEvent.click(
			screen.getByRole("button", { name: "Delete Insurance" }),
		);
		expect(remove).not.toHaveBeenCalled();
		await userEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(remove).toHaveBeenCalledWith("date-1", expect.anything());
	});
});

describe("UpcomingKeyDatesCard", () => {
	const upcoming = (days: number[]) =>
		days.map((day, i) => ({
			...keyDate({
				id: `date-${i}`,
				label: `Date ${i}`,
				due_date: `2027-01-${String(day).padStart(2, "0")}`,
			}),
			property_name: "Oak Ridge",
		}));

	it("shows nothing to an owner with no dates due", () => {
		query.mockReturnValue(ready({ rows: [], total: 0 }));
		const { container } = render(<UpcomingKeyDatesCard />);
		expect(container).toBeEmptyDOMElement();
	});

	it("counts overdue dates apart, and shows five until asked", async () => {
		const rows = [
			{
				...keyDate({ id: "late", due_date: "2026-12-20" }),
				property_name: "Oak Ridge",
			},
			...upcoming([2, 3, 4, 5, 6]),
		];
		query.mockReturnValue(ready({ rows, total: 6 }));
		render(<UpcomingKeyDatesCard />);
		expect(
			screen.getByText("5 dates due in the next 60 days, 1 overdue."),
		).toBeInTheDocument();
		expect(screen.getAllByRole("link")).toHaveLength(5);
		await userEvent.click(screen.getByRole("button", { name: "Show all 6" }));
		expect(screen.getAllByRole("link")).toHaveLength(6);
	});
});
