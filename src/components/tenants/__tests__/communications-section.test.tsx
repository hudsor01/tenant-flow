/**
 * A tenant's communication history (phase 67), over a faked Supabase client and
 * a faked send: what it lists, what it saves, and what each refusal says.
 */

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { render } from "#test/utils/test-render";

const { fromMock, fetchMock, toastMock } = vi.hoisted(() => ({
	fromMock: vi.fn(),
	fetchMock: vi.fn(),
	toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: fromMock,
		auth: {
			getSession: async () => ({
				data: { session: { access_token: "jwt" } },
			}),
		},
	}),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

import { CommunicationsSection } from "../communications-section";

const TENANT = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";

const entry = (id: string, extra: object = {}) => ({
	id,
	source: "communication",
	channel: "call",
	occurred_at: "2026-12-20T18:30:00Z",
	subject: null,
	body: "Asked about the heater",
	sent_to: null,
	email_status: null,
	period_month: null,
	...extra,
});

const sentEmail = entry("sent", {
	channel: "email",
	subject: "Water shut off",
	body: "Friday, 9 to 11.",
	sent_to: "ada@example.com",
	email_status: "sent",
});

let inserted: unknown[] = [];

function serve(rows: object[], count = rows.length, failing = false) {
	inserted = [];
	const chains = {
		history: createQueryChain(
			failing
				? { data: null, error: { code: "500", message: "secret detail" } }
				: { data: rows, error: null, count },
		),
		log: createQueryChain({ data: null, error: null }),
	};
	const insert = vi.fn((row: unknown) => {
		inserted.push(row);
		return chains.log;
	});
	fromMock.mockImplementation((table: string) =>
		table === "tenant_communication_history"
			? chains.history
			: Object.assign(chains.log, { insert }),
	);
	return chains;
}

function show(email: string | null = "ada@example.com") {
	render(
		<CommunicationsSection
			tenantId={TENANT}
			tenantName="Ada Lane"
			tenantEmail={email}
		/>,
	);
	return userEvent.setup();
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal("fetch", fetchMock);
	fetchMock.mockResolvedValue(Response.json({ success: true }));
});

describe("the history", () => {
	it("lists calls, sent emails and late notices, and lets only a logged entry go", async () => {
		serve([
			entry("call"),
			sentEmail,
			entry("notice", {
				source: "late_notice",
				channel: "email",
				body: null,
				email_status: "sent",
				period_month: "2026-12-01",
			}),
		]);
		show();
		const items = await screen.findAllByRole("listitem");
		expect(items).toHaveLength(3);
		expect(items[0]).toHaveTextContent("Phone call");
		expect(items[0]).toHaveTextContent("Asked about the heater");
		expect(items[1]).toHaveTextContent("Water shut off");
		expect(items[1]).toHaveTextContent("To ada@example.com");
		expect(items[2]).toHaveTextContent("Rent notice for December 2026");
		expect(screen.getAllByRole("button", { name: /^Delete/ })).toHaveLength(1);
		expect(
			within(items[0] as HTMLElement).getByRole("button", { name: /^Delete/ }),
		).toBeInTheDocument();
	});

	it("says when an email was not sent or not confirmed", async () => {
		serve([
			{ ...sentEmail, id: "f", email_status: "failed" },
			{ ...sentEmail, id: "p", email_status: "pending" },
			sentEmail,
		]);
		show();
		expect(await screen.findAllByText("Not sent")).toHaveLength(1);
		expect(screen.getAllByText("Not confirmed")).toHaveLength(1);
	});

	it("reads more entries on request, and offers it only when there are more", async () => {
		const { history } = serve([entry("a")], 21);
		const user = show();
		await user.click(await screen.findByRole("button", { name: "Show more" }));
		await waitFor(() => expect(history.range).toHaveBeenLastCalledWith(0, 39));
	});

	it("offers nothing more when everything is shown", async () => {
		serve([entry("a")]);
		show();
		await screen.findByRole("listitem");
		expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
	});

	it("deletes an entry only after a confirmation", async () => {
		const { log } = serve([entry("call")]);
		const user = show();
		await user.click(await screen.findByRole("button", { name: /^Delete/ }));
		expect(log.delete).not.toHaveBeenCalled();
		await user.click(screen.getByRole("button", { name: "Delete" }));
		await waitFor(() => expect(log.eq).toHaveBeenCalledWith("id", "call"));
	});
});

describe("logging a call or note", () => {
	it("saves the kind, the moment and the words", async () => {
		serve([]);
		const user = show();
		await user.click(
			await screen.findByRole("button", { name: "Log a call or note" }),
		);
		const box = screen.getByLabelText("What was said or what happened");
		await user.type(box, "  Will pay Friday  ");
		await user.click(screen.getByRole("button", { name: "Add to history" }));
		await waitFor(() => expect(inserted).toHaveLength(1));
		expect(inserted[0]).toEqual({
			owner_user_id: "owner-1",
			tenant_id: TENANT,
			channel: "call",
			occurred_at: expect.stringMatching(/^\d{4}-.*Z$/),
			body: "Will pay Friday",
		});
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	it("saves nothing without words", async () => {
		serve([]);
		const user = show();
		await user.click(
			await screen.findByRole("button", { name: "Log a call or note" }),
		);
		await user.click(screen.getByRole("button", { name: "Add to history" }));
		expect(
			await screen.findByText("Write what was said or what happened."),
		).toBeInTheDocument();
		expect(inserted).toEqual([]);
	});
});

async function writeEmail(user: ReturnType<typeof userEvent.setup>) {
	await user.click(await screen.findByRole("button", { name: "Email tenant" }));
	await user.type(screen.getByLabelText("Subject"), "Hello");
	await user.type(screen.getByLabelText("Message"), "The water is off");
	await user.click(screen.getByRole("button", { name: "Send email" }));
}

const sentBody = (call: number): Record<string, unknown> =>
	JSON.parse(String(fetchMock.mock.calls[call]?.[1]?.body));

describe("emailing the tenant", () => {
	it("is not offered without an address", async () => {
		serve([]);
		show(null);
		await screen.findByText("Nothing logged yet");
		expect(screen.queryByRole("button", { name: "Email tenant" })).toBeNull();
	});

	it("sends the message and closes", async () => {
		serve([]);
		const user = show();
		await writeEmail(user);
		await waitFor(() =>
			expect(toastMock.success).toHaveBeenCalledWith("Email sent to Ada Lane"),
		);
		expect(sentBody(0)).toEqual({
			messageId: expect.stringMatching(/^[0-9a-f-]{36}$/),
			tenantId: TENANT,
			subject: "Hello",
			message: "The water is off",
		});
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	it.each([
		[402, { upgrade_url: "/x", reason: "plan" }, "Upgrade required"],
		[422, { code: "email_suppressed" }, "Can't email this tenant"],
		[
			422,
			{ code: "no_tenant_email" },
			"This tenant has no working email address",
		],
		[429, {}, "Daily email limit reached"],
		[502, { code: "email_failed" }, "The email wasn't sent"],
	])(
		"a %i keeps the message open and says why",
		async (status, body, title) => {
			serve([]);
			fetchMock.mockResolvedValue(Response.json(body, { status }));
			const user = show();
			await writeEmail(user);
			await waitFor(() =>
				expect(toastMock.error).toHaveBeenCalledWith(title, expect.anything()),
			);
			expect(screen.getByLabelText("Message")).toHaveValue("The water is off");
		},
	);

	it("sends the same id after a lost answer, and a new one after a failed send", async () => {
		serve([]);
		const user = show();
		expectConsole("error");
		fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await writeEmail(user);
		await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
		fetchMock.mockResolvedValueOnce(
			Response.json({ code: "email_failed" }, { status: 502 }),
		);
		await user.click(screen.getByRole("button", { name: "Send email" }));
		await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(2));
		await user.click(screen.getByRole("button", { name: "Send email" }));
		await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
		const ids = [0, 1, 2].map((call) => sentBody(call).messageId);
		expect(ids[1]).toBe(ids[0]);
		expect(ids[2]).not.toBe(ids[0]);
	});

	it("points to the history when the email was already recorded", async () => {
		serve([]);
		fetchMock.mockResolvedValue(
			Response.json({ code: "already_sent" }, { status: 409 }),
		);
		const user = show();
		await writeEmail(user);
		await waitFor(() => expect(toastMock.info).toHaveBeenCalled());
		expect(toastMock.success).not.toHaveBeenCalled();
	});
});
