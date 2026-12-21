/**
 * @vitest-environment jsdom
 * The owner feedback page and its form (pre-campaign fix list P0-5), with the
 * real mutation, mutation callbacks and error handler under it: only the
 * session, `fetch` and the toast are stubbed.
 *
 * Load-bearing: an empty form is not sent and says why; a filled form posts
 * once to the send-feedback Edge Function with the session Bearer and the
 * trimmed answers; a sent form becomes the thank-you; a failed send keeps
 * every answer and shows the one sanitized toast, never the server's text;
 * the rating is optional and can be cleared.
 */

import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectConsole } from "#test/utils/expect-console";
import { render } from "#test/utils/test-render";

const mocks = vi.hoisted(() => ({
	getSession: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn(),
	captureException: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { getSession: mocks.getSession } }),
}));

vi.mock("sonner", () => ({
	toast: {
		error: mocks.toastError,
		success: mocks.toastSuccess,
		info: vi.fn(),
	},
}));

vi.mock("#lib/sentry-lazy", () => ({
	captureException: mocks.captureException,
	addBreadcrumb: vi.fn(),
}));

import FeedbackPage from "#app/(owner)/feedback/page";
import { FeedbackForm } from "../feedback-form";

const EMPTY_MESSAGE = "Answer at least one question before sending.";

const originalFetch = globalThis.fetch;
const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

const liked = () => screen.getByLabelText("What do you like?");
const disliked = () => screen.getByLabelText("What don't you like?");
const wanted = () => screen.getByLabelText("What would you change or add?");
const sendButton = () => screen.getByRole("button", { name: "Send feedback" });
const ratingGroup = () =>
	screen.getByRole("radiogroup", {
		name: /How likely are you to keep using TenantFlow\?/,
	});

/** The one request's URL, init and parsed body. */
function sentRequest(): { url: string; init: RequestInit; body: unknown } {
	expect(fetchMock).toHaveBeenCalledOnce();
	const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
	return { url, init, body: JSON.parse(String(init.body)) };
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://test-supabase");
	mocks.getSession.mockResolvedValue({
		data: { session: { access_token: "owner-token" } },
	});
	globalThis.fetch = fetchMock;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = originalFetch;
	vi.unstubAllEnvs();
});

describe("the feedback page", () => {
	it("shows the heading, the intro, the three questions, the rating and the send button", () => {
		render(<FeedbackPage />);

		expect(
			screen.getByRole("heading", { level: 1, name: "Share feedback" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Tell us what works and what doesn't. Answer as many of these as you like.",
			),
		).toBeInTheDocument();
		for (const field of [liked(), disliked(), wanted()]) {
			expect(field.tagName).toBe("TEXTAREA");
			expect(field).toHaveAttribute("maxlength", "2000");
		}
		const radios = within(ratingGroup()).getAllByRole("radio");
		expect(radios.map((radio) => radio.textContent)).toEqual([
			"1",
			"2",
			"3",
			"4",
			"5",
		]);
		// The ends are named for a screen reader, and shown beside the scale.
		expect(radios[0]).toHaveAccessibleName("1, Not likely");
		expect(radios[4]).toHaveAccessibleName("5, Very likely");
		expect(screen.getByText("Not likely")).toBeInTheDocument();
		expect(screen.getByText("Very likely")).toBeInTheDocument();
		for (const radio of radios) {
			expect(radio).toHaveAttribute("aria-checked", "false");
		}
		expect(sendButton()).toBeEnabled();
	});

	it("keeps the gap between the rating question and its buttons", () => {
		render(<FeedbackForm />);
		const question = screen.getByText(
			/How likely are you to keep using TenantFlow\?/,
		);
		expectKeepsParentSpacing(question, "space-y-3");
	});

	it("puts the cursor in the first question", () => {
		render(<FeedbackPage />);
		expect(liked()).toHaveFocus();
	});
});

/**
 * A space-y-* parent spaces its children with a zero-specificity
 * `:where()` margin, so any margin utility on a child (mb-0, my-0) wins and
 * flattens that gap. jsdom has no layout: the classes are what can be pinned.
 */
function expectKeepsParentSpacing(element: HTMLElement, rung: string): void {
	expect(element.parentElement).toHaveClass(rung);
	expect(element.nextElementSibling).not.toBeNull();
	expect(element.className).not.toMatch(/(?:^|\s)-?m[bye]?-/);
}

describe("sending nothing", () => {
	it("blocks an empty form with an inline message, and sends nothing", async () => {
		const user = userEvent.setup();
		render(<FeedbackForm />);
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		await user.click(sendButton());

		const alert = await screen.findByRole("alert");
		expect(alert).toHaveTextContent(EMPTY_MESSAGE);
		expectKeepsParentSpacing(alert, "space-y-6");
		expect(fetchMock).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
		// Still the form, not the thank-you.
		expect(sendButton()).toBeEnabled();
	});

	it("treats answers of only spaces as empty", async () => {
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(liked(), "   ");
		await user.type(wanted(), "  ");
		await user.click(sendButton());

		expect(await screen.findByRole("alert")).toHaveTextContent(EMPTY_MESSAGE);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("drops the message once something is answered", async () => {
		const user = userEvent.setup();
		render(<FeedbackForm />);
		await user.click(sendButton());
		expect(await screen.findByRole("alert")).toBeInTheDocument();

		await user.type(disliked(), "S");

		await waitFor(() =>
			expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
		);
	});
});

describe("sending feedback", () => {
	it("posts once to the Edge Function with the Bearer token and the trimmed answers", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(liked(), "  The rent roll.  ");
		await user.type(disliked(), "Importing tenants took two tries. ");
		await user.type(wanted(), " A way to attach receipts.");
		await user.click(within(ratingGroup()).getByRole("radio", { name: "4" }));
		await user.click(sendButton());

		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		const { url, init, body } = sentRequest();
		expect(url).toBe("http://test-supabase/functions/v1/send-feedback");
		expect(init.method).toBe("POST");
		expect(init.headers).toEqual({
			Authorization: "Bearer owner-token",
			"Content-Type": "application/json",
		});
		expect(body).toEqual({
			liked: "The rent roll.",
			disliked: "Importing tenants took two tries.",
			wanted: "A way to attach receipts.",
			rating: 4,
		});
	});

	it("replaces the form with a thank-you and a way back to the dashboard", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(liked(), "The rent roll.");
		await user.click(sendButton());

		const thanks = await screen.findByRole("heading", {
			name: "Thanks for your feedback",
		});
		expect(thanks).toHaveFocus();
		expect(
			screen.getByText("Your answers were sent to the TenantFlow team."),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Back to dashboard" }),
		).toHaveAttribute("href", "/dashboard");
		expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Send feedback" }),
		).not.toBeInTheDocument();
		// The thank-you is the confirmation: no toast on top of it.
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("keeps the answers and shows the standard error toast when the send fails", async () => {
		const logged = expectConsole("error");
		fetchMock.mockResolvedValue(
			jsonResponse(500, { error: "relation owner_feedback does not exist" }),
		);
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(liked(), "The rent roll.");
		await user.type(wanted(), "Receipts.");
		await user.click(within(ratingGroup()).getByRole("radio", { name: "2" }));
		await user.click(sendButton());

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		// handleMutationError's toast, with the client's fixed copy: nothing of
		// the response body.
		expect(mocks.toastError).toHaveBeenCalledWith(
			"We couldn't send your feedback. Please try again.",
		);
		expect(JSON.stringify(mocks.toastError.mock.calls)).not.toContain(
			"owner_feedback",
		);
		expect(mocks.captureException).toHaveBeenCalled();
		expect(logged).toHaveBeenCalled();

		// Every answer is still there, and the form can be sent again.
		expect(liked()).toHaveValue("The rent roll.");
		expect(wanted()).toHaveValue("Receipts.");
		expect(
			within(ratingGroup()).getByRole("radio", { name: "2" }),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.queryByRole("heading", { name: "Thanks for your feedback" }),
		).not.toBeInTheDocument();
		await waitFor(() => expect(sendButton()).toBeEnabled());

		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		await user.click(sendButton());
		expect(
			await screen.findByRole("heading", { name: "Thanks for your feedback" }),
		).toBeInTheDocument();
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("says to try later when the hourly limit refuses the send", async () => {
		expectConsole("error");
		fetchMock.mockResolvedValue(jsonResponse(429, { error: "Too many" }));
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(liked(), "The rent roll.");
		await user.click(sendButton());

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				"You've sent feedback several times in the last hour. Please try again later.",
			),
		);
		expect(liked()).toHaveValue("The rent roll.");
	});

	it("does not send without a session", async () => {
		expectConsole("error");
		mocks.getSession.mockResolvedValue({ data: { session: null } });
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(liked(), "The rent roll.");
		await user.click(sendButton());

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		expect(fetchMock).not.toHaveBeenCalled();
		expect(liked()).toHaveValue("The rent roll.");
	});
});

describe("the rating is optional", () => {
	it("sends an answer with no rating as rating null", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.type(wanted(), "Bulk edits");
		await user.click(sendButton());

		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		expect(sentRequest().body).toEqual({
			liked: "",
			disliked: "",
			wanted: "Bulk edits",
			rating: null,
		});
	});

	it("sends a rating alone", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		const user = userEvent.setup();
		render(<FeedbackForm />);

		await user.click(
			within(ratingGroup()).getByRole("radio", { name: "5, Very likely" }),
		);
		await user.click(sendButton());

		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		expect(sentRequest().body).toEqual({
			liked: "",
			disliked: "",
			wanted: "",
			rating: 5,
		});
	});

	it("clears a rating pressed a second time, leaving the form empty again", async () => {
		const user = userEvent.setup();
		render(<FeedbackForm />);
		const three = () => within(ratingGroup()).getByRole("radio", { name: "3" });

		await user.click(three());
		expect(three()).toHaveAttribute("aria-checked", "true");
		await user.click(three());
		expect(three()).toHaveAttribute("aria-checked", "false");

		await user.click(sendButton());
		expect(await screen.findByRole("alert")).toHaveTextContent(EMPTY_MESSAGE);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe("leaving with answers typed", () => {
	const leave = () => {
		const event = new Event("beforeunload", { cancelable: true });
		window.dispatchEvent(event);
		return event.defaultPrevented;
	};

	it("warns once something is typed, not before, and not after it is sent", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		const user = userEvent.setup();
		render(<FeedbackForm />);
		expect(leave()).toBe(false);

		await user.type(liked(), "The rent roll.");
		await waitFor(() => expect(leave()).toBe(true));

		await user.click(sendButton());
		await screen.findByRole("heading", { name: "Thanks for your feedback" });
		expect(leave()).toBe(false);
	});
});
