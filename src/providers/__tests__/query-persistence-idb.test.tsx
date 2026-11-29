/**
 * QA 2026-11-28 L-01: the provider rendered QueryClientProvider until the
 * idb-keyval import resolved and then PersistQueryClientProvider, a different
 * root component type, so the whole account subtree mounted twice and every
 * query started twice. The persister is now created synchronously (idb-keyval
 * loads on its first call) and the provider renders one root type throughout.
 */
import { QueryClient, useQuery } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { idbGet, idbSet, idbDel } = vi.hoisted(() => ({
	idbGet: vi.fn(),
	idbSet: vi.fn(),
	idbDel: vi.fn(),
}));

vi.mock("idb-keyval", () => ({ get: idbGet, set: idbSet, del: idbDel }));

import { buildPersistOptions, createIdbPersister } from "../query-persistence";
import { QueryProvider } from "../query-provider";

const logger: Parameters<typeof createIdbPersister>[0] = {
	error: vi.fn(),
	info: vi.fn(),
	warn: vi.fn(),
	debug: vi.fn(),
};

beforeEach(() => {
	vi.clearAllMocks();
	idbGet.mockResolvedValue(undefined);
	idbSet.mockResolvedValue(undefined);
	idbDel.mockResolvedValue(undefined);
});

describe("createIdbPersister", () => {
	it("returns the persister synchronously, touching IndexedDB only when called", async () => {
		const persister = createIdbPersister(logger, "cache-key");
		expect(typeof persister.restoreClient).toBe("function");
		expect(idbGet).not.toHaveBeenCalled();

		idbGet.mockResolvedValue({ clientState: {} });
		await expect(persister.restoreClient()).resolves.toEqual({
			clientState: {},
		});
		expect(idbGet).toHaveBeenCalledWith("cache-key");

		await persister.persistClient({
			timestamp: 1,
			buster: "b",
			clientState: { queries: [], mutations: [] },
		});
		expect(idbSet).toHaveBeenCalledWith(
			"cache-key",
			expect.objectContaining({ buster: "b" }),
		);

		await persister.removeClient();
		expect(idbDel).toHaveBeenCalledWith("cache-key");
	});

	it("treats a failed restore as a cache miss and logs it", async () => {
		idbGet.mockRejectedValue(new Error("IDB blocked"));
		const persister = createIdbPersister(logger, "cache-key");
		await expect(persister.restoreClient()).resolves.toBeUndefined();
		expect(logger.error).toHaveBeenCalledWith(
			"IndexedDB restore failed - treating as cache miss",
			expect.objectContaining({ action: "restore_client_error" }),
		);
	});

	it("skips a failed save without throwing", async () => {
		idbSet.mockRejectedValue(new Error("quota"));
		const persister = createIdbPersister(logger, "cache-key");
		await expect(
			persister.persistClient({
				timestamp: 1,
				buster: "b",
				clientState: { queries: [], mutations: [] },
			}),
		).resolves.toBeUndefined();
		expect(logger.error).toHaveBeenCalledWith(
			"IndexedDB persist failed - cache not saved",
			expect.objectContaining({ action: "persist_client_error" }),
		);
	});
});

describe("QueryProvider renders one root type (L-01)", () => {
	it("mounts its children once and runs their query once", async () => {
		const mounts = vi.fn();
		const queryFn = vi.fn().mockResolvedValue("value");

		function Child() {
			useEffect(() => {
				mounts();
			}, []);
			const { data } = useQuery({ queryKey: ["l01-probe"], queryFn });
			return <p>{data ?? "loading"}</p>;
		}

		render(
			<QueryProvider>
				<Child />
			</QueryProvider>,
		);

		expect(await screen.findByText("value")).toBeInTheDocument();
		await waitFor(() => expect(idbGet).toHaveBeenCalled());
		expect(mounts).toHaveBeenCalledOnce();
		expect(queryFn).toHaveBeenCalledOnce();
	});
});

describe("which queries persist", () => {
	const { shouldDehydrateQuery } = buildPersistOptions({
		persister: createIdbPersister(logger, "cache-key"),
		maxAge: 1,
		buster: "b",
	}).dehydrateOptions;
	const client = new QueryClient();
	/** A real cached query holding `data`, as setQueryData leaves it. */
	const settled = (queryKey: readonly unknown[], data: unknown = 1) => {
		client.setQueryData(queryKey, data);
		const query = client.getQueryCache().find({ queryKey, exact: true });
		if (!query) throw new Error(`no query cached for ${String(queryKey)}`);
		return query;
	};

	it("keeps the unread count to the page: a reload counts again", () => {
		expect(
			shouldDehydrateQuery(settled(["notifications", "unread-count"], 3)),
		).toBe(false);
		expect(
			shouldDehydrateQuery(settled(["notifications", "list", {}], [])),
		).toBe(true);
	});

	it("still keeps per-identity user keys out, and other user caches in", () => {
		expect(shouldDehydrateQuery(settled(["user", "me"], {}))).toBe(false);
		expect(shouldDehydrateQuery(settled(["user", "sessions"], []))).toBe(false);
		expect(shouldDehydrateQuery(settled(["user", "dashboard"], {}))).toBe(true);
		expect(shouldDehydrateQuery(settled(["auth", "user"], {}))).toBe(false);
	});
});

describe("a reload revalidates the restored cache", () => {
	it("paints the restored value, then refetches it once", async () => {
		const firstFn = vi.fn().mockResolvedValue("cached");
		function First() {
			const { data } = useQuery({
				queryKey: ["reload-probe"],
				queryFn: firstFn,
			});
			return <p>{data ?? "loading"}</p>;
		}
		const first = render(
			<QueryProvider>
				<First />
			</QueryProvider>,
		);
		expect(await screen.findByText("cached")).toBeInTheDocument();
		// The persister saves (throttled); keep what it stored for the reload.
		await waitFor(() => expect(idbSet).toHaveBeenCalled(), { timeout: 3000 });
		const stored: unknown = idbSet.mock.calls.at(-1)?.[1];
		first.unmount();

		idbGet.mockResolvedValue(stored);
		let release: (value: string) => void = () => {};
		const secondFn = vi.fn(
			() =>
				new Promise<string>((resolve) => {
					release = resolve;
				}),
		);
		const seen: string[] = [];
		function Second() {
			const { data } = useQuery({
				queryKey: ["reload-probe"],
				queryFn: secondFn,
			});
			seen.push(data ?? "loading");
			return <p>{data ?? "loading"}</p>;
		}
		render(
			<QueryProvider>
				<Second />
			</QueryProvider>,
		);

		// The restored value shows while the revalidation is in flight.
		expect(await screen.findByText("cached")).toBeInTheDocument();
		await waitFor(() => expect(secondFn).toHaveBeenCalledOnce());
		release("fresh");
		expect(await screen.findByText("fresh")).toBeInTheDocument();
		// Once the restored value painted, the refetch never blanked it.
		expect(seen.slice(seen.indexOf("cached"))).not.toContain("loading");
	});
});
