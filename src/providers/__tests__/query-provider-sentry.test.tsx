/**
 * QueryProvider reports every failed save to Sentry except the ones the app
 * expects and explains (TENANT-FLOW-25, 2026-12-25: a Starter owner's premium
 * report opened an issue and emailed an alert).
 */

import { useMutation } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaywallError } from "#hooks/api/query-keys/report-keys";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { QueryProvider } from "../query-provider";

const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));

vi.mock("@sentry/nextjs", async (original) => ({
	...(await original<typeof import("@sentry/nextjs")>()),
	captureException,
}));

function Save({ error }: { error: Error }) {
	const save = useMutation({
		mutationKey: ["example"],
		mutationFn: () => Promise.reject(error),
	});
	return (
		<button type="button" onClick={() => save.mutate()}>
			{save.isError ? "Refused" : "Save"}
		</button>
	);
}

async function failWith(error: Error) {
	render(
		<QueryProvider>
			<Save error={error} />
		</QueryProvider>,
	);
	await userEvent.click(await screen.findByRole("button", { name: "Save" }));
	await screen.findByRole("button", { name: "Refused" });
}

describe("QueryProvider: failed saves and Sentry", () => {
	beforeEach(() => {
		captureException.mockReset();
	});

	it.each([
		[
			"a plan limit",
			new PaywallError(
				"This feature requires a Growth or Max subscription.",
				"/billing/plans",
				"reports",
			),
		],
		[
			"a refusal the form explains",
			new ExpectedRefusalError("This withdrawal was already reviewed."),
		],
	])("does not report %s", async (_name, error) => {
		await failWith(error);
		expect(captureException).not.toHaveBeenCalled();
	});

	it("still reports a real failure", async () => {
		const failure = new Error("The report service did not answer");
		await failWith(failure);
		expect(captureException).toHaveBeenCalledWith(
			failure,
			expect.objectContaining({ tags: { source: "react-query-mutation" } }),
		);
	});
});
