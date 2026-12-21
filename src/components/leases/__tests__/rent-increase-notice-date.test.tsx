/**
 * @vitest-environment jsdom
 * The rent-increase notice prints its effective date, so a mistyped year is
 * refused before the PDF is made (fix list P3 UX-12).
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import { RentIncreaseNoticeDialog } from "../rent-increase-notice-dialog";

const { generatePdf, toast } = vi.hoisted(() => ({
	generatePdf: vi.fn(),
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("#hooks/api/use-report-mutations", () => ({
	callGeneratePdfFromHtml: generatePdf,
}));

beforeEach(() => {
	vi.clearAllMocks();
	generatePdf.mockResolvedValue(undefined);
});

it("refuses a wrong year, then makes the notice with a real one", async () => {
	const user = userEvent.setup();
	render(
		<RentIncreaseNoticeDialog
			lease={{ ...DEFAULT_LEASE, rent_amount: 1500 }}
			tenantName="Ana Diaz"
			propertyAddress="1 Elm St"
		/>,
	);
	await user.click(
		screen.getByRole("button", { name: "Rent increase notice" }),
	);
	await user.type(screen.getByLabelText("New monthly rent"), "1600");
	const date = screen.getByLabelText("Effective date");

	fireEvent.change(date, { target: { value: "2126-02-01" } });
	expect(
		screen.getByText("Enter a year from 1900 to 2100."),
	).toBeInTheDocument();
	await user.click(screen.getByRole("button", { name: "Generate PDF" }));
	expect(toast.error).toHaveBeenCalledWith("Enter a year from 1900 to 2100.");
	expect(generatePdf).not.toHaveBeenCalled();

	fireEvent.change(date, { target: { value: "2027-02-01" } });
	await user.click(screen.getByRole("button", { name: "Generate PDF" }));
	await waitFor(() =>
		expect(generatePdf).toHaveBeenCalledWith(
			expect.stringContaining("February 1, 2027"),
			expect.any(String),
		),
	);
});
