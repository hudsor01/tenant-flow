import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OwnerNotificationSettings } from "#hooks/api/query-keys/owner-notification-settings-keys";
import { expectAvailable, expectUnavailable } from "#test/utils/availability";
import { NotificationSettings } from "../notification-settings";

const mockUseSettings = vi.fn();
const mockMutate = vi.fn();
/** The save's pending flag; a test sets it before rendering. */
const mutationState = vi.hoisted(() => ({ isPending: false }));

vi.mock("#hooks/api/use-owner-notification-settings", () => ({
	useOwnerNotificationSettings: () => mockUseSettings(),
	useUpdateOwnerNotificationSettingsMutation: () => ({
		mutate: mockMutate,
		isPending: mutationState.isPending,
	}),
}));

beforeEach(() => {
	mutationState.isPending = false;
});

/** Every switch on the page, by its visible label. */
const SWITCH_NAMES = [
	"Enable All Notifications",
	"Email Notifications",
	"Maintenance Requests",
	"Lease Updates",
	"Late Rent",
	"Key Dates",
	"General Notifications",
] as const;

// The OwnerNotificationSettings type still carries sms/push/inApp (the DB
// columns stay — orchestrator scope decision #3), so the fixture keeps setting
// them. No assertion below reads or writes them: the honest preference surface
// is email + the five categories only.
function makeSettings(
	overrides: Partial<Omit<OwnerNotificationSettings, "categories">> & {
		categories?: Partial<OwnerNotificationSettings["categories"]>;
	},
): OwnerNotificationSettings {
	return {
		email: true,
		sms: true,
		push: true,
		inApp: true,
		...overrides,
		categories: {
			maintenance: true,
			leases: true,
			rentLate: true,
			keyDates: true,
			monthlySummary: true,
			general: true,
			...overrides.categories,
		},
	};
}

describe("NotificationSettings — Enable All (FORMFIX-07)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("writes only email + categories in a single mutate when toggled ON", async () => {
		const user = userEvent.setup();
		// A category off => aggregate is OFF, so clicking toggles it ON.
		mockUseSettings.mockReturnValue({
			data: makeSettings({
				categories: { maintenance: false, leases: true, general: true },
			}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		const enableAll = screen.getByRole("switch", {
			name: /enable all notifications/i,
		});
		expect(enableAll).not.toBeChecked();

		await user.click(enableAll);

		expect(mockMutate).toHaveBeenCalledTimes(1);
		expect(mockMutate).toHaveBeenCalledWith({
			email: true,
			categories: {
				maintenance: true,
				leases: true,
				rentLate: true,
				keyDates: true,
				monthlySummary: true,
				general: true,
			},
		});
	});

	it("reads checked=false when a category is off", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({
				categories: { maintenance: false, leases: true, general: true },
			}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		expect(
			screen.getByRole("switch", { name: /enable all notifications/i }),
		).not.toBeChecked();
	});

	it("reads checked=false when only Late Rent is off", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({ categories: { rentLate: false } }),
			isLoading: false,
		});

		render(<NotificationSettings />);

		expect(
			screen.getByRole("switch", { name: /enable all notifications/i }),
		).not.toBeChecked();
	});

	it("turns Late Rent on with the rest when only Late Rent was off", async () => {
		const user = userEvent.setup();
		mockUseSettings.mockReturnValue({
			data: makeSettings({ categories: { rentLate: false } }),
			isLoading: false,
		});

		render(<NotificationSettings />);

		await user.click(
			screen.getByRole("switch", { name: /enable all notifications/i }),
		);

		expect(mockMutate).toHaveBeenCalledTimes(1);
		expect(mockMutate).toHaveBeenCalledWith({
			email: true,
			categories: {
				maintenance: true,
				leases: true,
				rentLate: true,
				keyDates: true,
				monthlySummary: true,
				general: true,
			},
		});
	});

	it("reads checked=true only when email and all categories are on", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		expect(
			screen.getByRole("switch", { name: /enable all notifications/i }),
		).toBeChecked();
	});

	it("writes email + categories OFF when toggled off from the all-on state", async () => {
		const user = userEvent.setup();
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		const enableAll = screen.getByRole("switch", {
			name: /enable all notifications/i,
		});
		expect(enableAll).toBeChecked();

		await user.click(enableAll);

		expect(mockMutate).toHaveBeenCalledTimes(1);
		expect(mockMutate).toHaveBeenCalledWith({
			email: false,
			categories: {
				maintenance: false,
				leases: false,
				rentLate: false,
				keyDates: false,
				monthlySummary: false,
				general: false,
			},
		});
	});
});

describe("NotificationSettings — accessible switch names (C4/a11y)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("exposes every channel/category Switch by its visible label as accessible name", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		// Name-based queries pin the label<->control association: each switch
		// takes its name from its FieldLabel (shadcn Field's switch row), so the
		// name is the visible label; these queries fail if that regresses.
		expect(
			screen.getByRole("switch", { name: "Enable All Notifications" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Email Notifications" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Maintenance Requests" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Lease Updates" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Late Rent" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "General Notifications" }),
		).toBeInTheDocument();
	});
});

describe("NotificationSettings — channel honesty (HONEST-01/02)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("renders only the honest Email channel + category toggles, never SMS/push/in-app", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		// Honest surface present.
		expect(screen.getByText("Email Notifications")).toBeInTheDocument();
		expect(screen.getByText("Maintenance Requests")).toBeInTheDocument();
		expect(screen.getByText("Lease Updates")).toBeInTheDocument();
		expect(screen.getByText("Late Rent")).toBeInTheDocument();
		expect(screen.getByText("General Notifications")).toBeInTheDocument();

		// Dishonest channels gone — no delivery infra (SMS/push) and in-app is
		// always-on (D-05). Regression pin: these must never reappear.
		expect(screen.queryByText(/SMS/i)).toBeNull();
		expect(screen.queryByText("Push Notifications")).toBeNull();
		expect(screen.queryByText(/Browser push/i)).toBeNull();
		expect(screen.queryByText("In-App Notifications")).toBeNull();
	});
});

describe("NotificationSettings — Late Rent (66.5 UI-24, D-14)", () => {
	const DESCRIPTION =
		"Email when rent passes its grace period unpaid (Growth and Max plans). The in-app alert always appears.";

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("renders the Late Rent switch right after Lease Updates, with its description", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		const names = screen
			.getAllByRole("switch")
			.map((element) => element.getAttribute("id"));
		const leasesIndex = names.indexOf("notify-leases");
		expect(leasesIndex).toBeGreaterThanOrEqual(0);
		expect(names[leasesIndex + 1]).toBe("notify-rent-late");

		const lateRent = screen.getByRole("switch", { name: "Late Rent" });
		expect(lateRent).toHaveAttribute("id", "notify-rent-late");
		expect(screen.getByText(DESCRIPTION)).toBeInTheDocument();
	});

	it("writes only rentLate when toggled off, never the leases category", async () => {
		const user = userEvent.setup();
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});

		render(<NotificationSettings />);

		const lateRent = screen.getByRole("switch", { name: "Late Rent" });
		expect(lateRent).toBeChecked();

		await user.click(lateRent);

		expect(mockMutate).toHaveBeenCalledTimes(1);
		expect(mockMutate).toHaveBeenCalledWith({
			categories: { rentLate: false },
		});
		for (const [payload] of mockMutate.mock.calls) {
			expect(payload.categories).not.toHaveProperty("leases");
		}
	});

	it("reads its own column: Lease Updates off leaves Late Rent on", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({ categories: { leases: false } }),
			isLoading: false,
		});

		render(<NotificationSettings />);

		expect(
			screen.getByRole("switch", { name: "Lease Updates" }),
		).not.toBeChecked();
		expect(screen.getByRole("switch", { name: "Late Rent" })).toBeChecked();
	});

	it("renders checked when the owner has no settings yet (default on)", () => {
		mockUseSettings.mockReturnValue({ data: undefined, isLoading: false });

		render(<NotificationSettings />);

		expect(screen.getByRole("switch", { name: "Late Rent" })).toBeChecked();
	});
});

describe("NotificationSettings — a save in progress (66.5 review cycle 5)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});
	});

	it("keeps every switch focusable but unavailable while a save runs, and ignores a toggle", () => {
		mutationState.isPending = true;

		render(<NotificationSettings />);

		for (const name of SWITCH_NAMES) {
			const control = screen.getByRole("switch", { name });
			expectUnavailable(control, { handler: mockMutate });
			// The Switch primitive draws aria-disabled as it draws disabled.
			expect(control).toHaveClass(
				"aria-disabled:cursor-not-allowed",
				"aria-disabled:opacity-50",
			);
		}
		expect(mockMutate).not.toHaveBeenCalled();
	});

	it("keeps the toggled switch in the tab order while its save runs, and Space on it does nothing until the save ends", async () => {
		const user = userEvent.setup();
		const { rerender } = render(<NotificationSettings />);
		const leases = screen.getByRole("switch", { name: "Lease Updates" });
		const lateRent = screen.getByRole("switch", { name: "Late Rent" });

		lateRent.focus();
		await user.keyboard(" ");
		expect(mockMutate).toHaveBeenCalledTimes(1);

		// jsdom does not blur an element that becomes disabled, as a browser
		// does, so the tab order stands in: Tab skips a disabled switch.
		mutationState.isPending = true;
		rerender(<NotificationSettings />);
		leases.focus();
		await user.tab();
		expect(lateRent).toHaveFocus();
		await user.keyboard(" ");
		expect(mockMutate).toHaveBeenCalledTimes(1);
	});

	it("leaves every switch available when no save runs", () => {
		render(<NotificationSettings />);

		for (const name of SWITCH_NAMES) {
			expectAvailable(screen.getByRole("switch", { name }), mockMutate);
		}
		expect(mockMutate).toHaveBeenCalledTimes(SWITCH_NAMES.length);
	});
});

describe("NotificationSettings: Key Dates (phase 69)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("turns off key date emails alone", async () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});
		render(<NotificationSettings />);
		await userEvent.click(screen.getByRole("switch", { name: "Key Dates" }));
		expect(mockMutate).toHaveBeenCalledExactlyOnceWith({
			categories: { keyDates: false },
		});
	});

	it("reads its own setting, and Enable All needs it on", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({ categories: { keyDates: false } }),
			isLoading: false,
		});
		render(<NotificationSettings />);
		expect(screen.getByRole("switch", { name: "Key Dates" })).not.toBeChecked();
		expect(screen.getByRole("switch", { name: "Late Rent" })).toBeChecked();
		expect(
			screen.getByRole("switch", { name: /enable all notifications/i }),
		).not.toBeChecked();
	});
});

describe("NotificationSettings: monthly summary", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("turns off the monthly summary alone", async () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({}),
			isLoading: false,
		});
		render(<NotificationSettings />);
		await userEvent.click(
			screen.getByRole("switch", { name: "Monthly Summary" }),
		);
		expect(mockMutate).toHaveBeenCalledExactlyOnceWith({
			categories: { monthlySummary: false },
		});
	});

	it("reads its own setting, and Enable All needs it on", () => {
		mockUseSettings.mockReturnValue({
			data: makeSettings({ categories: { monthlySummary: false } }),
			isLoading: false,
		});
		render(<NotificationSettings />);
		expect(
			screen.getByRole("switch", { name: "Monthly Summary" }),
		).not.toBeChecked();
		expect(screen.getByRole("switch", { name: "Late Rent" })).toBeChecked();
		expect(
			screen.getByRole("switch", { name: /enable all notifications/i }),
		).not.toBeChecked();
	});
});
