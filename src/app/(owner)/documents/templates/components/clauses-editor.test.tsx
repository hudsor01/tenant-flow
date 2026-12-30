/**
 * The owner writes every clause on this card, so it must not read as if
 * TenantFlow supplied or checked clauses for their state (v10.0 audit).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClausesEditor } from "./clauses-editor";
import { CustomFieldsEditor } from "./custom-fields-editor";

const PROMISE = /state-specific|state-required|jurisdiction|complian/i;

describe("the clauses card says whose clauses they are", () => {
	it("names them the owner's and says they are not checked", () => {
		const { container } = render(
			<ClausesEditor clauses={[]} onChange={vi.fn()} />,
		);
		expect(screen.getByText("Your clauses")).toBeInTheDocument();
		expect(container).toHaveTextContent(
			"Add any clauses you want on this document. TenantFlow doesn't check them against your state's law.",
		);
		expect(container.innerHTML).not.toMatch(PROMISE);
	});

	it("promises nothing on a clause's field or the custom fields card", () => {
		const { container } = render(
			<>
				<ClausesEditor clauses={[{ id: "a", text: "" }]} onChange={vi.fn()} />
				<CustomFieldsEditor fields={[]} onChange={vi.fn()} />
			</>,
		);
		expect(
			screen.getByPlaceholderText("Type the clause as it should read"),
		).toBeInTheDocument();
		expect(container.innerHTML).not.toMatch(PROMISE);
	});

	it("the pattern catches the old wording (negative control)", () => {
		for (const old of [
			"State-specific clauses",
			"Add compliance clauses tailored to your jurisdiction.",
			"Example: State-required disclosure text",
		]) {
			expect(old).toMatch(PROMISE);
		}
	});
});
