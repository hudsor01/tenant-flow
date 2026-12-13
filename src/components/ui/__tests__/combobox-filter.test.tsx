/**
 * @vitest-environment jsdom
 * The combobox filters by substring (dashboard audit 2026-12-12): Dice UI's
 * default fuzzy match kept any option holding the typed letters in order, so
 * "Pat" listed a tenant named Christopher whose email held p, a and t.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
	Combobox,
	ComboboxAnchor,
	ComboboxContent,
	ComboboxInput,
	ComboboxItem,
} from "#components/ui/combobox";
import { render } from "#test/utils/test-render";

const PAT = "Demo Pat Lee (demo.pat@example.com)";
// Holds p ("Christopher"), then a ("Alexander"), then t ("Wellington").
const CHRIS =
	"Demo Christopher Alexander Montgomery-Wellington III (demo.christopher.montgomery@example.com)";

function Harness({ exactMatch }: { exactMatch?: boolean }) {
	return (
		<>
			<span id="tenant-label">Tenant</span>
			<Combobox
				value=""
				onValueChange={() => {}}
				openOnFocus
				{...(exactMatch === undefined ? {} : { exactMatch })}
			>
				<ComboboxAnchor>
					<ComboboxInput aria-labelledby="tenant-label" />
				</ComboboxAnchor>
				<ComboboxContent aria-labelledby="tenant-label">
					<ComboboxItem value={PAT}>{PAT}</ComboboxItem>
					<ComboboxItem value={CHRIS}>{CHRIS}</ComboboxItem>
				</ComboboxContent>
			</Combobox>
		</>
	);
}

describe("combobox filtering", () => {
	it("keeps only the options that contain the typed text", async () => {
		const user = userEvent.setup();
		render(<Harness />);

		await user.type(screen.getByRole("combobox", { name: "Tenant" }), "Pat");

		await waitFor(() =>
			expect(screen.queryByRole("option", { name: CHRIS })).toBeNull(),
		);
		expect(screen.getByRole("option", { name: PAT })).toBeInTheDocument();
	});

	it("still matches fuzzily when a caller asks for it (planted control)", async () => {
		const user = userEvent.setup();
		render(<Harness exactMatch={false} />);

		await user.type(screen.getByRole("combobox", { name: "Tenant" }), "Pat");

		// Give the filter the same time the substring case waits for.
		await waitFor(() =>
			expect(screen.getByRole("option", { name: PAT })).toBeInTheDocument(),
		);
		expect(screen.getByRole("option", { name: CHRIS })).toBeInTheDocument();
	});
});
