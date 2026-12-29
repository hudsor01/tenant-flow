import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SampleRoll } from "../sample-roll";

describe("SampleRoll", () => {
	it("starts as the ad shows it: two units paid, one 20 days late owing $900", () => {
		render(<SampleRoll />);
		expect(screen.getAllByText("Paid")).toHaveLength(2);
		expect(screen.getByText("20 days late")).toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent("$900.00 still owed");
	});

	it("marks the late unit paid, then starts over", async () => {
		const user = userEvent.setup();
		render(<SampleRoll />);
		await user.click(screen.getByRole("button", { name: "Mark Unit 3 paid" }));
		expect(screen.getAllByText("Paid")).toHaveLength(3);
		expect(screen.queryByText("20 days late")).toBeNull();
		expect(screen.getByRole("status")).toHaveTextContent("Everyone has paid");

		await user.click(screen.getByRole("button", { name: "Start over" }));
		expect(screen.getByText("20 days late")).toBeInTheDocument();
	});
});
