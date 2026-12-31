/**
 * Pin the track-since dialog contract (LEDGER-04, D-00/D-04, W1, T-55-16).
 *
 * - Start date + opening balance, with 0 an accepted answer
 * - The verbatim auto-generation note is rendered (W1)
 * - Dollars reach the mutation unscaled
 * - The form never fires its own success toast (the mutation owns it)
 * - P1-10: when the start month's rent fell due before the start date and the
 *   balance is above 0, a required yes/no asks whether the balance includes
 *   it; Yes sends the flag and is blocked under the rent
 * - P1-2: when the lease starts after its start month's payment-day date, a
 *   prorated amount is pre-filled, editable and can be switched off
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import type { LedgerLeaseTerms } from "#lib/ledger/tracking-start";

const mutateAsyncMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
	warning: vi.fn(),
}));

vi.mock("#hooks/api/use-rent-ledger", () => ({
	useStartTrackingMutation: () => ({ mutateAsync: mutateAsyncMock }),
}));

vi.mock("sonner", () => ({ toast: toastMock }));

import { TrackSinceDialog } from "../track-since-dialog";

const LEASE_ID = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";

/**
 * A lease that asks neither question on any day: it began years ago, and its
 * rent is due on the month's last day, which is never before today.
 */
const QUIET_LEASE: LedgerLeaseTerms = {
	start_date: "2020-01-01",
	end_date: null,
	rent_amount: 1450,
	payment_day: 31,
	lease_status: "active",
};

function renderDialog(
	lease: LedgerLeaseTerms = QUIET_LEASE,
	startsLater: string | null = null,
) {
	const onOpenChange = vi.fn();
	render(
		<TrackSinceDialog
			leaseId={LEASE_ID}
			lease={lease}
			startsLater={startsLater}
			open={true}
			onOpenChange={onOpenChange}
		/>,
	);
	return { onOpenChange };
}

describe("TrackSinceDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mutateAsyncMock.mockResolvedValue(undefined);
	});

	it("renders the UI-SPEC copy and both fields", () => {
		renderDialog();

		expect(
			screen.getByText("Start tracking rent for this lease"),
		).toBeInTheDocument();
		expect(screen.getByLabelText("Start tracking from")).toBeInTheDocument();
		expect(
			screen.getByLabelText("Balance owed as of this date"),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Include rent already due that hasn't been paid. Enter 0 if the tenant is current.",
			),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Start tracking rent" }),
		).toBeInTheDocument();
	});

	it("replaces a start still to come only with an earlier one", async () => {
		const user = userEvent.setup();
		// The form opens on today, which is not before today.
		renderDialog(QUIET_LEASE, formatLocalYmd(new Date()));
		expect(screen.getByText("Start tracking earlier")).toBeInTheDocument();
		await user.type(screen.getByLabelText("Balance owed as of this date"), "0");
		await user.click(
			screen.getByRole("button", { name: "Start tracking rent" }),
		);
		expect(
			await screen.findByText(/^Choose a day before /),
		).toBeInTheDocument();
		expect(mutateAsyncMock).not.toHaveBeenCalled();
	});

	it("says rent due from the start date is added (F38)", () => {
		renderDialog();

		expect(
			screen.getByText(
				"Rent due on or after this date is added to the ledger automatically.",
			),
		).toBeInTheDocument();
	});

	it("accepts an opening balance of 0 for a current tenant", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog();

		await user.type(screen.getByLabelText("Balance owed as of this date"), "0");
		await user.click(
			screen.getByRole("button", { name: "Start tracking rent" }),
		);

		await waitFor(() => {
			expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
		});
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: format(new Date(), "yyyy-MM-dd"),
			openingBalance: 0,
		});
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("sends the opening balance in dollars, unscaled", async () => {
		const user = userEvent.setup();
		renderDialog();

		await user.type(
			screen.getByLabelText("Balance owed as of this date"),
			"1500.75",
		);
		await user.click(
			screen.getByRole("button", { name: "Start tracking rent" }),
		);

		await waitFor(() => {
			expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
		});
		expect(mutateAsyncMock).toHaveBeenCalledWith(
			expect.objectContaining({ openingBalance: 1500.75 }),
		);
		expect(toastMock.success).not.toHaveBeenCalled();
	});

	it("blocks a submit with no opening balance", async () => {
		const user = userEvent.setup();
		renderDialog();

		await user.click(
			screen.getByRole("button", { name: "Start tracking rent" }),
		);

		expect(
			await screen.findByText("Enter the balance owed on the start date."),
		).toBeInTheDocument();
		expect(mutateAsyncMock).not.toHaveBeenCalled();
	});

	it("stays open and does not toast when the mutation rejects", async () => {
		const user = userEvent.setup();
		mutateAsyncMock.mockRejectedValueOnce(new Error("rpc failed"));
		const { onOpenChange } = renderDialog();

		await user.type(
			screen.getByLabelText("Balance owed as of this date"),
			"250",
		);
		await user.click(
			screen.getByRole("button", { name: "Start tracking rent" }),
		);

		await waitFor(() => {
			expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
		});
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
		expect(toastMock.error).not.toHaveBeenCalled();
	});
});

/** The dialog's start date defaults to today: pin the day, not the timers. */
function setToday(year: number, month: number, day: number) {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(year, month - 1, day, 12, 0, 0));
}

const BALANCE = "Balance owed as of this date";
const SUBMIT = { name: "Start tracking rent" };
const QUESTION = "Does this balance include December rent ($1,450.00)?";

describe("TrackSinceDialog: the balance may hold the start month's rent (P1-10)", () => {
	/** Rent due the 1st; today is Dec 20, so December's rent is never charged. */
	const lease: LedgerLeaseTerms = { ...QUIET_LEASE, payment_day: 1 };

	beforeEach(() => {
		vi.clearAllMocks();
		mutateAsyncMock.mockResolvedValue(undefined);
		setToday(2026, 12, 20);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	async function answer(
		user: ReturnType<typeof userEvent.setup>,
		option: string,
	) {
		await user.click(screen.getByRole("combobox", { name: QUESTION }));
		await user.click(await screen.findByRole("option", { name: option }));
	}

	it("asks only once a balance above 0 is entered", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		expect(screen.queryByText(QUESTION)).toBeNull();
		await user.type(screen.getByLabelText(BALANCE), "0");
		expect(screen.queryByText(QUESTION)).toBeNull();
		await user.clear(screen.getByLabelText(BALANCE));
		await user.type(screen.getByLabelText(BALANCE), "2000");

		expect(screen.getByRole("combobox", { name: QUESTION })).toBeVisible();
		expect(
			screen.getByText(
				"December rent was due Dec 1, before this date, so it isn't added automatically. Yes records it as December's rent charge and keeps the rest as the opening balance.",
			),
		).toBeInTheDocument();
	});

	it("does not ask when the month's rent is still to fall due", async () => {
		const user = userEvent.setup();
		renderDialog({ ...lease, payment_day: 25 });

		await user.type(screen.getByLabelText(BALANCE), "2000");
		expect(screen.queryByRole("combobox")).toBeNull();
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-20",
			openingBalance: 2000,
		});
	});

	it("requires an answer", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "2000");
		await user.click(screen.getByRole("button", SUBMIT));

		expect(
			await screen.findByText(
				"Choose whether this balance includes December rent.",
			),
		).toBeInTheDocument();
		expect(mutateAsyncMock).not.toHaveBeenCalled();
	});

	it("sends the flag on Yes", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "2000");
		await answer(user, "Yes, it includes December rent");
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-20",
			openingBalance: 2000,
			balanceIncludesMonthRent: true,
		});
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("sends no flag on No", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "2000");
		await answer(user, "No");
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-20",
			openingBalance: 2000,
		});
	});

	it("blocks Yes when the balance is below the rent", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "1000");
		await answer(user, "Yes, it includes December rent");
		await user.click(screen.getByRole("button", SUBMIT));

		expect(
			await screen.findByText(
				"This balance is less than December rent ($1,450.00). Choose No, then add the unpaid part with Add line.",
			),
		).toBeInTheDocument();
		expect(mutateAsyncMock).not.toHaveBeenCalled();
	});

	it("drops a Yes once the balance goes back to 0", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "2000");
		await answer(user, "Yes, it includes December rent");
		await user.clear(screen.getByLabelText(BALANCE));
		await user.type(screen.getByLabelText(BALANCE), "0");
		expect(screen.queryByRole("combobox")).toBeNull();
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-20",
			openingBalance: 0,
		});
	});
});

describe("TrackSinceDialog: a prorated first month (P1-2)", () => {
	/** Starts Dec 18 with rent due the 1st: December is never charged. */
	const lease: LedgerLeaseTerms = {
		...QUIET_LEASE,
		start_date: "2026-12-18",
		payment_day: 1,
	};
	const TOGGLE = { name: "Add prorated rent for December" };
	const AMOUNT = "Prorated December rent";

	beforeEach(() => {
		vi.clearAllMocks();
		mutateAsyncMock.mockResolvedValue(undefined);
		setToday(2026, 12, 18);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("pre-fills rent x days left / days in the month, switched on, and says what it is", () => {
		renderDialog(lease);

		expect(screen.getByRole("switch", TOGGLE)).toBeChecked();
		expect(screen.getByLabelText(AMOUNT)).toHaveValue(654.84);
		expect(
			screen.getByText(
				"Dec 18 to Dec 31 is 14 days of the month's 31, at $1,450.00 a month. Change the amount if your lease sets a different one. It is due Dec 18.",
			),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Rent due on or after this date is added to the ledger automatically. This lease starts Dec 18, after December rent is due, so a full month's rent isn't added for December.",
			),
		).toBeInTheDocument();
	});

	it("counts a lease that starts on the month's last day as 1 day", () => {
		renderDialog({ ...lease, start_date: "2026-12-31" });

		expect(
			screen.getByText(
				"Dec 31 to Dec 31 is 1 day of the month's 31, at $1,450.00 a month. Change the amount if your lease sets a different one. It is due Dec 31.",
			),
		).toBeInTheDocument();
		expect(screen.getByLabelText(AMOUNT)).toHaveValue(46.77);
	});

	it("sends the suggested amount", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "0");
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-18",
			openingBalance: 0,
			firstMonthRent: 654.84,
		});
	});

	it("sends an edited amount", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "0");
		await user.clear(screen.getByLabelText(AMOUNT));
		await user.type(screen.getByLabelText(AMOUNT), "700");
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith(
			expect.objectContaining({ firstMonthRent: 700 }),
		);
	});

	it("leaves the month out when switched off", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "0");
		await user.click(screen.getByRole("switch", TOGGLE));

		expect(screen.queryByLabelText(AMOUNT)).toBeNull();
		expect(
			screen.getByText(
				"December rent is left off the ledger. You can add it later with Add line.",
			),
		).toBeInTheDocument();
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-18",
			openingBalance: 0,
		});
	});

	it.each([
		["more than the rent", "1450.01"],
		["$0", "0"],
	])("blocks an amount of %s", async (_label, amount) => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "0");
		await user.clear(screen.getByLabelText(AMOUNT));
		await user.type(screen.getByLabelText(AMOUNT), amount);
		await user.click(screen.getByRole("button", SUBMIT));

		expect(
			await screen.findByText(
				"Enter an amount above $0 and no more than the monthly rent ($1,450.00), or switch this off.",
			),
		).toBeInTheDocument();
		expect(mutateAsyncMock).not.toHaveBeenCalled();
	});

	it("blocks an empty amount while switched on", async () => {
		const user = userEvent.setup();
		renderDialog(lease);

		await user.type(screen.getByLabelText(BALANCE), "0");
		await user.clear(screen.getByLabelText(AMOUNT));
		await user.click(screen.getByRole("button", SUBMIT));

		expect(
			await screen.findByText(
				"Enter an amount above $0 and no more than the monthly rent ($1,450.00), or switch this off.",
			),
		).toBeInTheDocument();
		expect(mutateAsyncMock).not.toHaveBeenCalled();
	});

	it("offers nothing for a lease that starts on its payment day", async () => {
		const user = userEvent.setup();
		renderDialog({ ...lease, start_date: "2026-12-18", payment_day: 18 });

		expect(screen.queryByRole("switch")).toBeNull();
		expect(
			screen.getByText(
				"Rent due on or after this date is added to the ledger automatically.",
			),
		).toBeInTheDocument();
		await user.type(screen.getByLabelText(BALANCE), "0");
		await user.click(screen.getByRole("button", SUBMIT));

		await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
		expect(mutateAsyncMock).toHaveBeenCalledWith({
			leaseId: LEASE_ID,
			startDate: "2026-12-18",
			openingBalance: 0,
		});
	});

	it("points to Add line when tracking starts a month before the lease does", () => {
		setToday(2026, 11, 20);
		renderDialog(lease);

		expect(screen.queryByRole("switch")).toBeNull();
		expect(
			screen.getByText(
				"Rent due on or after this date is added to the ledger automatically. This lease starts Dec 18, after December rent is due, so a full month's rent isn't added for December. Add what the tenant owes for it with Add line.",
			),
		).toBeInTheDocument();
	});
});
