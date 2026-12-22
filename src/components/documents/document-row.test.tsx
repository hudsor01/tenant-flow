/**
 * DocumentRow preview footer: a row given `lockedNote` and no `onDelete` shows
 * the note in place of Remove, below the title; `onDelete` takes precedence.
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentRow as DocumentRowData } from "#hooks/api/query-keys/document-keys";
import { DocumentRow } from "./document-row";
import { SIGNED_LEASE_LOCKED_NOTE } from "./documents-section-helpers";

const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({
		error: logError,
		warn: vi.fn(),
		info: vi.fn(),
		debug: vi.fn(),
	}),
}));

const SIGNED_LEASE: DocumentRowData = {
	id: "doc-1",
	entity_type: "lease",
	entity_id: "lease-1",
	document_type: "lease",
	mime_type: "application/pdf",
	file_path: "lease/lease-1/signed-lease.pdf",
	storage_url: "lease/lease-1/signed-lease.pdf",
	file_size: 1024,
	title: "Signed lease: Maple Apartments, 4B (Jane Doe)",
	tags: null,
	description: null,
	owner_user_id: "owner-1",
	created_at: "2026-11-14T00:00:00Z",
	signed_url: "https://storage.example/signed/lease.pdf",
};

function renderOpen(
	extra: {
		onDelete?: (doc: DocumentRowData) => void;
		lockedNote?: string;
	},
	doc: DocumentRowData = SIGNED_LEASE,
) {
	return render(
		<ul>
			<DocumentRow doc={doc} isOpen onOpenChange={() => undefined} {...extra} />
		</ul>,
	);
}

describe("DocumentRow preview footer", () => {
	// The footer is what these read: the PDF above it never finishes loading.
	beforeEach(() => {
		vi.stubGlobal(
			"fetch",
			vi.fn(() => new Promise<Response>(() => undefined)),
		);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("shows the locked note, on its own line, and no Remove button", () => {
		renderOpen({ lockedNote: SIGNED_LEASE_LOCKED_NOTE });

		const note = screen.getByText(SIGNED_LEASE_LOCKED_NOTE);
		expect(note).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /remove/i }),
		).not.toBeInTheDocument();
		// Not squeezed into the flex row that holds the title.
		const titleInFooter = screen
			.getAllByText(SIGNED_LEASE.title ?? "")
			.find((el) => el.closest(".p-2") === note.parentElement);
		expect(titleInFooter).toBeDefined();
		expect(titleInFooter?.parentElement).not.toBe(note.parentElement);
	});

	it("shows Remove and no note when onDelete is given", () => {
		renderOpen({ onDelete: vi.fn(), lockedNote: SIGNED_LEASE_LOCKED_NOTE });

		expect(screen.getByRole("button", { name: /remove/i })).toBeInTheDocument();
		expect(
			screen.queryByText(SIGNED_LEASE_LOCKED_NOTE),
		).not.toBeInTheDocument();
	});

	it("shows neither on a read-only row", () => {
		renderOpen({});

		expect(
			screen.queryByRole("button", { name: /remove/i }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByText(SIGNED_LEASE_LOCKED_NOTE),
		).not.toBeInTheDocument();
	});
});

describe("DocumentRow preview body", () => {
	const PDF_BYTES = "%PDF-1.7 a lease";
	const framed: Blob[] = [];
	const fetchMock = vi.fn<typeof fetch>();

	beforeEach(() => {
		framed.length = 0;
		fetchMock.mockReset();
		vi.stubGlobal("fetch", fetchMock);
		vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
			if (blob instanceof Blob) framed.push(blob);
			return "blob:lease-copy";
		});
		vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
		logError.mockReset();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("frames a fetched copy of a PDF, never the storage URL, without a sandbox", async () => {
		// Stored under another type: the copy is typed as a PDF regardless.
		fetchMock.mockResolvedValue(
			new Response(PDF_BYTES, { headers: { "content-type": "text/html" } }),
		);
		renderOpen({});
		expect(screen.getByRole("status")).toHaveTextContent("Loading preview...");

		const frame = await screen.findByTitle(SIGNED_LEASE.title ?? "");
		expect(frame.tagName).toBe("IFRAME");
		expect(frame).toHaveAttribute("src", "blob:lease-copy");
		expect(frame).not.toHaveAttribute("sandbox");
		expect(fetchMock.mock.calls[0]?.[0]).toBe(SIGNED_LEASE.signed_url);
		expect(framed.map((blob) => blob.type)).toEqual(["application/pdf"]);
		expect(framed[0]?.size).toBe(PDF_BYTES.length);
	});

	it.each([
		["a file that is not a PDF", () => new Response("<script>1</script>")],
		["a refused request", () => new Response(PDF_BYTES, { status: 400 })],
	])("frames nothing for %s, and says so", async (_name, response) => {
		fetchMock.mockResolvedValue(response());
		renderOpen({});
		expect(
			await screen.findByText(
				"Preview unavailable. Download the file to open it.",
			),
		).toBeInTheDocument();
		expect(document.querySelector("iframe")).toBeNull();
		expect(framed).toEqual([]);
		expect(logError).toHaveBeenCalledTimes(1);
	});

	it("frees the copy when the preview closes", async () => {
		fetchMock.mockResolvedValue(new Response(PDF_BYTES));
		const { unmount } = renderOpen({});
		await screen.findByTitle(SIGNED_LEASE.title ?? "");
		unmount();
		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:lease-copy");
	});

	it("shows an image as an image", () => {
		renderOpen({}, { ...SIGNED_LEASE, mime_type: "image/png" });
		expect(
			screen.getByRole("img", { name: SIGNED_LEASE.title ?? "" }),
		).toHaveAttribute("src", SIGNED_LEASE.signed_url);
		expect(document.querySelector("iframe")).toBeNull();
	});

	it("frames nothing that is neither a PDF nor an image", () => {
		renderOpen({}, { ...SIGNED_LEASE, mime_type: "text/html" });
		expect(document.querySelector("iframe")).toBeNull();
		expect(screen.getByText("Preview unavailable.")).toBeInTheDocument();
	});
});
