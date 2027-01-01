/**
 * @vitest-environment jsdom
 * PasswordStrength rule text (66.2-39).
 *
 * A met rule read `text-accent`, the vivid fill token: 3.51:1 on the popover
 * in light mode, under AA for its 14px text. It uses the AA companion
 * `text-success-text`: 6.06:1 light / 11.58:1 dark on `bg-popover` (token
 * math; Chrome read 5.38:1 light before fix round 4 darkened success-text).
 * Unmet rules keep `text-muted-foreground`.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PasswordStrength } from "../password-strength";

describe("PasswordStrength rule", () => {
	it("turns the AA success text token once the password is long enough", () => {
		render(<PasswordStrength placeholder="New password" />);
		const input = screen.getByPlaceholderText("New password");
		fireEvent.focus(input);
		fireEvent.change(input, { target: { value: "elevenchars" } });
		expect(screen.getByText("At least 12 characters, 1 to go")).toHaveClass(
			"text-muted-foreground",
		);
		fireEvent.change(input, { target: { value: "twelve chars" } });
		expect(screen.getByText("At least 12 characters")).toHaveClass(
			"text-success-text",
		);
	});
});
