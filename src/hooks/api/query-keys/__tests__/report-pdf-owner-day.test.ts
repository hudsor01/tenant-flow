/**
 * The tax-year PDF request carries the owner's LOCAL day (66.3.1, DATE-01):
 * generate-pdf prints it in the report header, after validating it (else it
 * uses the UTC day). At 18:47 CST on Nov 30 the UTC day is already Dec 1.
 */

import { useMutation } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestWrapper } from "#test/utils/test-render";

const { mockGetSession, mockDownloadBlob } = vi.hoisted(() => ({
	mockGetSession: vi.fn(),
	mockDownloadBlob: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { getSession: mockGetSession } }),
}));
vi.mock("#lib/reports/download-blob", () => ({
	downloadBlob: mockDownloadBlob,
}));

import { reportMutations } from "../report-keys";

const SUPABASE_URL = "http://test-supabase";
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("TZ", "America/Chicago");
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date("2026-12-01T00:47:00Z"));
	// The zone took effect: the local day is one behind the UTC day.
	expect(new Date().getDate()).toBe(30);
	mockGetSession.mockResolvedValue({
		data: { session: { access_token: "user-jwt" } },
	});
	fetchMock = vi.fn(async () => new Response("pdf-bytes", { status: 200 }));
	vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("tax-year PDF request", () => {
	it.each([
		["year-end", () => reportMutations.downloadYearEndPdf()],
		["financial", () => reportMutations.downloadTaxDocumentPdf()],
	] as const)(
		"posts %s with the owner's local day",
		async (reportType, options) => {
			const { result } = renderHook(() => useMutation(options()), {
				wrapper: createTestWrapper().Wrapper,
			});
			await result.current.mutateAsync(2026);

			expect(fetchMock).toHaveBeenCalledTimes(1);
			const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
			expect(url).toBe(`${SUPABASE_URL}/functions/v1/generate-pdf`);
			expect(JSON.parse(String(init.body))).toEqual(
				expect.objectContaining({
					reportType,
					year: 2026,
					today: "2026-11-30",
				}),
			);
			expect(mockDownloadBlob).toHaveBeenCalledTimes(1);
		},
	);
});
