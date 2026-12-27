import {
	keepPreviousData,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleESummary } from "#types/reports";

const mocks = vi.hoisted(() => ({
	load: vi.fn(),
	download: vi.fn(),
	today: "2027-01-10",
}));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => mocks.today,
}));
vi.mock("#hooks/api/query-keys/schedule-e-keys", () => ({
	scheduleEQueries: {
		summary: (year: number) => ({
			queryKey: ["schedule-e", year],
			queryFn: () => mocks.load(year),
		}),
	},
}));
vi.mock("#lib/reports/download-blob", () => ({ downloadBlob: mocks.download }));

import ScheduleEPage from "../page";

const summary = (year: number): ScheduleESummary => ({
	year,
	properties: [
		{
			id: "p1",
			name: `Elm ${year}`,
			address: "1 Elm St, Denton, TX 76201",
			rentReceived: 1200,
			expenses: { repairs: 200 },
		},
	],
});

function renderPage() {
	const client = new QueryClient({
		// As the app's provider sets it.
		defaultOptions: {
			queries: { retry: false, placeholderData: keepPreviousData },
		},
	});
	render(
		<QueryClientProvider client={client}>
			<ScheduleEPage />
		</QueryClientProvider>,
	);
}

const csvButton = () => screen.getByRole("button", { name: "Export CSV" });

describe("Schedule E page", () => {
	beforeEach(() => {
		mocks.load.mockReset();
		mocks.download.mockReset();
	});

	it("opens on last year in January and lays the figures on the form's lines", async () => {
		mocks.load.mockImplementation(async (year: number) => summary(year));
		renderPage();

		const row = (await screen.findByText("Repairs")).closest("tr");
		expect(mocks.load).toHaveBeenCalledWith(2026);
		expect(
			within(row as HTMLElement)
				.getAllByRole("cell")
				.map((cell) => cell.textContent),
		).toEqual(["14", "$200.00", "$200.00"]);
		expect(screen.getByText(/Depreciation \(line 18\)/)).toBeInTheDocument();

		await userEvent.click(csvButton());
		expect(mocks.download).toHaveBeenCalledExactlyOnceWith(
			expect.any(Blob),
			"schedule-e-2026.csv",
		);
	});

	it("never shows or downloads one year's figures under another", async () => {
		mocks.load.mockImplementation((year: number) =>
			year === 2026
				? Promise.resolve(summary(year))
				: new Promise(() => undefined),
		);
		renderPage();
		await screen.findByText("Elm 2026");

		await userEvent.click(screen.getByRole("combobox"));
		await userEvent.click(await screen.findByRole("option", { name: "2025" }));

		expect(screen.queryByText("Elm 2026")).not.toBeInTheDocument();
		await userEvent.click(csvButton());
		expect(mocks.download).not.toHaveBeenCalled();
	});

	it("says so, and turns the downloads off, for a year with nothing", async () => {
		mocks.load.mockResolvedValue({ year: 2026, properties: [] });
		renderPage();
		expect(
			(await screen.findAllByText(/No rent received or expenses/)).length,
		).toBeGreaterThan(0);
		expect(csvButton()).toHaveAttribute("aria-disabled", "true");
	});

	it("offers another try when the figures fail to load", async () => {
		mocks.load.mockRejectedValue(new Error("boom"));
		renderPage();
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn't load the Schedule E report",
		);
		expect(screen.getByRole("button", { name: "Try Again" })).toBeVisible();
	});
});
