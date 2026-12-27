/**
 * A picker that opens with a choice already made (the add-tenant flow, a
 * `?property=` link, Previous from the next step) keeps showing it. Leaving
 * the field, Escape or clearing the text used to blank the label while the id
 * stayed chosen, so the field read as empty.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { SelectionCombobox } from "../selection-combobox";

const OPTIONS = [
	{ id: "a", name: "Oak Street" },
	{ id: "b", name: "Maple Avenue" },
];

function Picker({ initial }: { initial?: string }) {
	const [id, setId] = useState(initial);
	return (
		<>
			<span id="picker-label">Property</span>
			<SelectionCombobox
				options={OPTIONS}
				label={(option) => option.name}
				selectedId={id}
				onSelect={setId}
				inputId="picker"
				labelId="picker-label"
				placeholder="Search"
				triggerLabel="Show properties"
				emptyText="None"
				invalid={false}
			/>
			<button type="button">elsewhere</button>
			<output>{id ?? "none"}</output>
		</>
	);
}

const field = () => screen.getByRole("combobox", { name: "Property" });
const leave = (user: ReturnType<typeof userEvent.setup>) =>
	user.click(screen.getByRole("button", { name: "elsewhere" }));

describe("SelectionCombobox", () => {
	it("keeps a starting choice on screen after Escape and after leaving", async () => {
		const user = userEvent.setup();
		render(<Picker initial="a" />);
		expect(field()).toHaveValue("Oak Street");

		await user.click(field());
		await user.keyboard("{Escape}");
		expect(field()).toHaveValue("Oak Street");
		await leave(user);
		expect(field()).toHaveValue("Oak Street");
	});

	it("lets the text be cleared, then shows the choice again on leaving", async () => {
		const user = userEvent.setup();
		render(<Picker initial="a" />);

		await user.clear(field());
		expect(field()).toHaveValue("");
		await leave(user);
		expect(field()).toHaveValue("Oak Street");
		expect(screen.getByRole("status")).toHaveTextContent("a");
	});

	it("shows a new choice, and keeps it after leaving", async () => {
		const user = userEvent.setup();
		render(<Picker initial="a" />);

		await user.click(screen.getByRole("button", { name: "Show properties" }));
		await user.click(
			await screen.findByRole("option", { name: "Maple Avenue" }),
		);
		await waitFor(() => expect(field()).toHaveValue("Maple Avenue"));
		await leave(user);
		expect(field()).toHaveValue("Maple Avenue");
		expect(screen.getByRole("status")).toHaveTextContent("b");
	});

	it("empties leftover text on leaving when nothing is chosen", async () => {
		const user = userEvent.setup();
		render(<Picker />);

		await user.type(field(), "zzz");
		await leave(user);
		expect(field()).toHaveValue("");
		expect(screen.getByRole("status")).toHaveTextContent("none");
	});
});
