/**
 * @vitest-environment jsdom
 * The one date control (fix list P3 UX-12): bounded years, a message that
 * waits for the year to be typed, and a saved out-of-range date left alone.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { useAppForm } from "#lib/forms/form-hook";
import { DATE_YEAR_MESSAGE, dateYearSchema } from "#lib/validation/date-year";
import { DateInput, DateInputWithYearMessage } from "../date-input";

/** What the browser reports as a control's date becomes `value`. */
function report(value: string) {
	fireEvent.change(screen.getByLabelText("Date"), { target: { value } });
}

function StateHarness({ saved = "" }: { saved?: string }) {
	const [value, setValue] = useState(saved);
	return (
		<DateInputWithYearMessage
			aria-label="Date"
			value={value}
			onChange={(event) => setValue(event.target.value)}
		/>
	);
}

function FieldHarness({ onSubmit = vi.fn() }: { onSubmit?: () => void }) {
	const form = useAppForm({
		defaultValues: { date: "" },
		onSubmit,
	});
	return (
		<form
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<form.AppField name="date" validators={{ onChange: dateYearSchema() }}>
				{(field) => <field.DateField label="Date" />}
			</form.AppField>
			<button type="submit">Save</button>
		</form>
	);
}

describe("DateInput", () => {
	it("is the native date control, bounded to 1900 through 2100", () => {
		render(<DateInput aria-label="Date" value="" onChange={vi.fn()} />);
		const input = screen.getByLabelText("Date");
		expect(input).toHaveAttribute("type", "date");
		expect(input).toHaveAttribute("min", "1900-01-01");
		expect(input).toHaveAttribute("max", "2100-12-31");
	});

	it("keeps a form's tighter min", () => {
		render(
			<DateInput
				aria-label="Date"
				value=""
				min="2026-06-01"
				onChange={vi.fn()}
			/>,
		);
		expect(screen.getByLabelText("Date")).toHaveAttribute("min", "2026-06-01");
	});

	it("never bounds a saved out-of-range date until it is changed", () => {
		render(<StateHarness saved="1850-06-01" />);
		const input = screen.getByLabelText("Date");
		expect(input).toBeValid();
		expect(input).not.toHaveAttribute("min");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		report("1851-06-01");
		expect(input).toHaveAttribute("min", "1900-01-01");
		expect(screen.getByRole("alert")).toHaveTextContent(DATE_YEAR_MESSAGE);
	});
});

describe.each([
	["DateInputWithYearMessage", () => render(<StateHarness />)],
	["DateField", () => render(<FieldHarness />)],
])("%s's message", (_name, renderHarness) => {
	it("stays away while the year is typed", () => {
		renderHarness();
		for (const typed of ["0002-07-01", "0020-07-01", "0202-07-01"]) {
			report(typed);
			expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		}
		report("2026-07-01");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(screen.getByLabelText("Date")).toHaveValue("2026-07-01");
	});

	it("shows once the owner leaves a half-typed year, and goes when fixed", () => {
		renderHarness();
		report("0202-07-01");
		fireEvent.blur(screen.getByLabelText("Date"));
		expect(screen.getByRole("alert")).toHaveTextContent(DATE_YEAR_MESSAGE);
		expect(screen.getByLabelText("Date")).toHaveAttribute(
			"aria-invalid",
			"true",
		);

		report("2026-07-01");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("shows at once for a whole wrong year", () => {
		renderHarness();
		report("2126-07-01");
		expect(screen.getByRole("alert")).toHaveTextContent(DATE_YEAR_MESSAGE);
	});

	it("takes a cleared date", () => {
		renderHarness();
		report("2026-07-01");
		report("");
		expect(screen.getByLabelText("Date")).toHaveValue("");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});
});

it("shows the message when Enter submits a half-typed year", async () => {
	const user = userEvent.setup();
	const onSubmit = vi.fn();
	render(<FieldHarness onSubmit={onSubmit} />);
	report("0202-07-01");
	screen.getByLabelText("Date").focus();
	await user.keyboard("{Enter}");
	expect(await screen.findByRole("alert")).toHaveTextContent(DATE_YEAR_MESSAGE);
	expect(onSubmit).not.toHaveBeenCalled();
});
