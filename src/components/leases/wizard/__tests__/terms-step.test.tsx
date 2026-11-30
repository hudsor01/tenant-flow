/**
 * Unit Tests for Terms Step Component
 *
 * Feature: lease-creation-wizard
 * Tests: Basic input behavior and value display
 *
 * Note: Input validation (bounds, formats) is handled by Zod schemas in
 * #lib/validation/lease-wizard.schemas.ts and tested there.
 * This component test verifies UI behavior only.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { TermsStepData } from "#lib/validation/lease-wizard.schemas";
import { TermsStep } from "../terms-step";

describe("TermsStep", () => {
	const defaultData: Partial<TermsStepData> = {};

	function renderTermsStep(
		data: Partial<TermsStepData> = defaultData,
		onChange = vi.fn(),
		selectedDuration: Parameters<
			typeof TermsStep
		>[0]["selectedDuration"] = null,
		onDurationChange = vi.fn(),
	) {
		return {
			...render(
				<TermsStep
					data={data}
					onChange={onChange}
					selectedDuration={selectedDuration}
					onDurationChange={onDurationChange}
				/>,
			),
			onChange,
			onDurationChange,
		};
	}

	describe("Renders all fields", () => {
		it("should render date fields", () => {
			renderTermsStep();

			expect(screen.getByLabelText(/start date/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/end date/i)).toBeInTheDocument();
		});

		it("should render financial fields", () => {
			renderTermsStep();

			expect(screen.getByLabelText(/monthly rent/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/security deposit/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/late fee/i)).toBeInTheDocument();
		});

		it("should render payment configuration fields", () => {
			renderTermsStep();

			expect(screen.getByLabelText(/monthly due date/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/grace period/i)).toBeInTheDocument();
		});
	});

	describe("Currency Input Behavior", () => {
		it("should allow typing in rent field", async () => {
			const user = userEvent.setup();
			const { onChange } = renderTermsStep();

			const input = screen.getByLabelText(/monthly rent/i);
			await user.type(input, "1500");

			expect(onChange).toHaveBeenCalled();
		});

		it("should display rent amount in dollars", () => {
			renderTermsStep({ rent_amount: 1500 }); // $1,500 stored as dollars

			const input = screen.getByLabelText(/monthly rent/i);
			expect(input).toHaveValue("1500");
		});

		it("should display security deposit in dollars", () => {
			renderTermsStep({ security_deposit: 2000 }); // $2,000 stored as dollars

			const input = screen.getByLabelText(/security deposit/i);
			expect(input).toHaveValue("2000");
		});

		it("should display late fee in dollars", () => {
			renderTermsStep({ late_fee_amount: 50 }); // $50 stored as dollars

			const input = screen.getByLabelText(/late fee/i);
			expect(input).toHaveValue("50");
		});
	});

	describe("Integer Input Behavior", () => {
		it("should allow typing in payment day field", async () => {
			const user = userEvent.setup();
			const { onChange } = renderTermsStep();

			const input = screen.getByLabelText(/monthly due date/i);
			await user.type(input, "15");

			expect(onChange).toHaveBeenCalled();
		});

		it("should display existing payment day", () => {
			renderTermsStep({ payment_day: 15 });

			const input = screen.getByLabelText(/monthly due date/i);
			expect(input).toHaveValue("15");
		});

		it("should display existing grace period", () => {
			renderTermsStep({ grace_period_days: 5 });

			const input = screen.getByLabelText(/grace period/i);
			expect(input).toHaveValue("5");
		});
	});

	describe("Date Input Behavior", () => {
		it("should display existing start date", () => {
			renderTermsStep({ start_date: "2025-01-01" });

			const input = screen.getByLabelText(/start date/i);
			expect(input).toHaveValue("2025-01-01");
		});

		it("should display existing end date", () => {
			renderTermsStep({ end_date: "2025-12-31" });

			const input = screen.getByLabelText(/end date/i);
			expect(input).toHaveValue("2025-12-31");
		});
	});

	describe("Input Modes", () => {
		it("should use numeric inputMode for currency fields (whole dollars)", () => {
			renderTermsStep();

			expect(screen.getByLabelText(/monthly rent/i)).toHaveAttribute(
				"inputMode",
				"numeric",
			);
			expect(screen.getByLabelText(/security deposit/i)).toHaveAttribute(
				"inputMode",
				"numeric",
			);
			expect(screen.getByLabelText(/late fee/i)).toHaveAttribute(
				"inputMode",
				"numeric",
			);
		});

		it("should use numeric inputMode for integer fields", () => {
			renderTermsStep();

			expect(screen.getByLabelText(/monthly due date/i)).toHaveAttribute(
				"inputMode",
				"numeric",
			);
			expect(screen.getByLabelText(/grace period/i)).toHaveAttribute(
				"inputMode",
				"numeric",
			);
		});

		it("should use text type for numeric fields (allows direct typing)", () => {
			renderTermsStep();

			expect(screen.getByLabelText(/monthly rent/i)).toHaveAttribute(
				"type",
				"text",
			);
			expect(screen.getByLabelText(/monthly due date/i)).toHaveAttribute(
				"type",
				"text",
			);
		});
	});

	describe("Duration Presets", () => {
		it("should render preset buttons", () => {
			renderTermsStep();

			expect(
				screen.getByRole("button", { name: "Month-to-month (no end date)" }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: /6 months/i }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: /12 months/i }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: /24 months/i }),
			).toBeInTheDocument();
		});

		it("should calculate end date when preset clicked with start date", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const onDurationChange = vi.fn();
			renderTermsStep(
				{ start_date: "2026-01-01" },
				onChange,
				null,
				onDurationChange,
			);

			await user.click(screen.getByRole("button", { name: /12 months/i }));

			expect(onDurationChange).toHaveBeenCalledWith(12);
			expect(onChange).toHaveBeenCalledWith(
				expect.objectContaining({ end_date: "2026-12-31" }),
			);
		});

		it("should show auto-calculated hint when preset active", () => {
			renderTermsStep({}, vi.fn(), 12);

			expect(
				screen.getByText(/auto-calculated from preset/i),
			).toBeInTheDocument();
		});
	});

	// QA 2026-11-29 F36: the preset set the start date plus one month, so the
	// lease expired after its first month. Month-to-month has no end date.
	describe("Month-to-month", () => {
		it("sets no end date (null), not the start plus a month", async () => {
			const user = userEvent.setup();
			const { onChange, onDurationChange } = renderTermsStep({
				start_date: "2026-01-01",
				end_date: "2026-12-31",
			});

			await user.click(
				screen.getByRole("button", { name: "Month-to-month (no end date)" }),
			);

			expect(onDurationChange).toHaveBeenCalledWith("month-to-month");
			expect(onChange).toHaveBeenCalledWith(
				expect.objectContaining({ start_date: "2026-01-01", end_date: null }),
			);
		});

		it("disables and empties the End Date, and marks the choice pressed", () => {
			renderTermsStep(
				{ start_date: "2026-01-01", end_date: null },
				vi.fn(),
				"month-to-month",
			);

			const endDate = screen.getByLabelText("End Date");
			expect(endDate).toBeDisabled();
			expect(endDate).toHaveValue("");
			expect(
				screen.getByText("No end date: runs month to month until terminated"),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Month-to-month (no end date)" }),
			).toHaveAttribute("aria-pressed", "true");
			expect(screen.getByRole("button", { name: "12 months" })).toHaveAttribute(
				"aria-pressed",
				"false",
			);
		});

		it("keeps no end date when the start date changes", () => {
			const { onChange } = renderTermsStep(
				{ start_date: "2026-01-01", end_date: null },
				vi.fn(),
				"month-to-month",
			);

			fireEvent.change(screen.getByLabelText(/start date/i), {
				target: { value: "2026-02-01" },
			});

			expect(onChange).toHaveBeenLastCalledWith(
				expect.objectContaining({ start_date: "2026-02-01", end_date: null }),
			);
		});

		it("a fixed term after month-to-month sets an end date again", async () => {
			const user = userEvent.setup();
			const { onChange } = renderTermsStep(
				{ start_date: "2026-01-01", end_date: null },
				vi.fn(),
				"month-to-month",
			);

			await user.click(screen.getByRole("button", { name: "12 months" }));

			expect(onChange).toHaveBeenCalledWith(
				expect.objectContaining({ end_date: "2026-12-31" }),
			);
		});

		it("a fixed term with no start date leaves the end date unset", async () => {
			const user = userEvent.setup();
			const { onChange } = renderTermsStep(
				{ end_date: null },
				vi.fn(),
				"month-to-month",
			);

			await user.click(screen.getByRole("button", { name: "6 months" }));

			expect(onChange).toHaveBeenCalledWith({});
		});
	});

	describe("Helper Text", () => {
		it("should show optional field descriptions", () => {
			renderTermsStep();

			// Security deposit and late fee both have "Optional, defaults to $0"
			expect(screen.getAllByText(/optional, defaults to \$0/i)).toHaveLength(2);
			expect(screen.getByText(/day rent is due/i)).toBeInTheDocument();
			expect(screen.getByText(/days before late fee/i)).toBeInTheDocument();
		});
	});
});
