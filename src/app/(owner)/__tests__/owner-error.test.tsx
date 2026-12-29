/**
 * @vitest-environment jsdom
 * The owner error boundary: a page that suspends on a record that does not
 * exist shows the not-found page and reports nothing; any other error keeps
 * the error page and its one report (v10.0 audit).
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OwnerError from "../error";

const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));

vi.mock("@sentry/nextjs", () => ({ captureException }));

const noRow = Object.assign(new Error("no row"), {
	code: "PGRST116",
	details: "The result contains 0 rows",
});

describe("the owner error boundary", () => {
	beforeEach(() => captureException.mockReset());

	it("shows not found for a missing record and reports nothing", () => {
		render(<OwnerError error={noRow} reset={vi.fn()} />);
		expect(screen.getByText("Page not found")).toBeInTheDocument();
		expect(screen.queryByText("Something went wrong")).toBeNull();
		expect(captureException).not.toHaveBeenCalled();
	});

	it("shows and reports any other error once", () => {
		const error = new Error("boom");
		render(<OwnerError error={error} reset={vi.fn()} />);
		expect(screen.getByText("Something went wrong")).toBeInTheDocument();
		expect(captureException).toHaveBeenCalledTimes(1);
		expect(captureException).toHaveBeenCalledWith(error, expect.anything());
	});
});
