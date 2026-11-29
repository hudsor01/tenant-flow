/**
 * AfterCacheRestore (QA 2026-11-28 S-10): page content renders only once the
 * persisted query cache is restored, so it never hydrates against server HTML
 * that held none of the restored data.
 *
 * Hydrates real server markup under the real PersistQueryClientProvider with
 * an in-memory persister. The control reproduces React error #418's cause: a
 * page boundary that hydrates after the restore renders the restored rows
 * where the server rendered none.
 */
import {
	dehydrate,
	QueryClient,
	type QueryKey,
	useQuery,
} from "@tanstack/react-query";
import {
	type PersistedClient,
	type Persister,
	PersistQueryClientProvider,
} from "@tanstack/react-query-persist-client";
import { waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { act, lazy, Suspense } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { AfterCacheRestore } from "#components/after-cache-restore";

const ROWS_KEY: QueryKey = ["properties", "list"];

/** A persister whose stored cache holds `rows` under ROWS_KEY. */
function persisterHolding(rows: string[]): Persister {
	const source = new QueryClient();
	source.setQueryData(ROWS_KEY, rows);
	const stored: PersistedClient = {
		timestamp: Date.now(),
		buster: "",
		clientState: dehydrate(source),
	};
	return {
		persistClient: async () => {},
		restoreClient: async () => stored,
		removeClient: async () => {},
	};
}

/** What a page renders from the cache; `seen` records every render's text. */
function Rows({ seen }: { seen: string[] }) {
	const { data, isLoading } = useQuery<string[]>({
		queryKey: ROWS_KEY,
		// Never settles: the only rows a render can show are the restored ones.
		queryFn: () => new Promise<string[]>(() => {}),
		staleTime: Number.POSITIVE_INFINITY,
	});
	const text = data ? data.join(", ") : isLoading ? "Loading" : "No rows";
	seen.push(text);
	return <p data-testid="rows">{text}</p>;
}

function Providers({
	persister,
	children,
}: {
	persister: Persister;
	children: ReactNode;
}) {
	return (
		<PersistQueryClientProvider
			client={new QueryClient()}
			persistOptions={{ persister, buster: "" }}
		>
			<header>Shell</header>
			{children}
		</PersistQueryClientProvider>
	);
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
	act(() => root?.unmount());
	container?.remove();
	root = null;
	container = null;
});

/** Server-renders `server`, then hydrates `client` over that markup. */
async function hydrate(server: ReactNode, client: ReactNode) {
	const html = renderToString(server);
	container = document.createElement("div");
	container.append(
		...new DOMParser().parseFromString(html, "text/html").body.childNodes,
	);
	document.body.append(container);
	const errors: unknown[] = [];
	await act(async () => {
		root = hydrateRoot(container as HTMLDivElement, client, {
			onRecoverableError: (error) => errors.push(error),
		});
	});
	return { html, errors };
}

describe("AfterCacheRestore", () => {
	it("serves the fallback, hydrates it, then renders the page from the restored cache", async () => {
		const persister = persisterHolding(["12 Elm St"]);
		const serverSeen: string[] = [];
		const clientSeen: string[] = [];
		const fallback = <p data-testid="fallback">Loading page</p>;

		const { html, errors } = await hydrate(
			<Providers persister={persister}>
				<AfterCacheRestore fallback={fallback}>
					<Rows seen={serverSeen} />
				</AfterCacheRestore>
			</Providers>,
			<Providers persister={persister}>
				<AfterCacheRestore fallback={fallback}>
					<Rows seen={clientSeen} />
				</AfterCacheRestore>
			</Providers>,
		);

		expect(html).toContain("Loading page");
		expect(html).not.toContain('data-testid="rows"');
		expect(serverSeen).toEqual([]);

		await waitFor(() =>
			expect(
				container?.querySelector('[data-testid="rows"]')?.textContent,
			).toBe("12 Elm St"),
		);
		// The page's first render already had the restored rows: no empty
		// state or skeleton the restore then replaced.
		expect(clientSeen[0]).toBe("12 Elm St");
		expect(container?.querySelector('[data-testid="fallback"]')).toBeNull();
		expect(errors).toEqual([]);
	});

	it("control: without it, a page boundary that hydrates after the restore mismatches the server HTML", async () => {
		const persister = persisterHolding(["12 Elm St"]);
		const seen: string[] = [];
		// The client's page chunk arrives after the restore, as a slow page
		// chunk does in production: its boundary stays dehydrated until then.
		let loadPage: () => void = () => {};
		const pageChunk = new Promise<{ default: typeof Rows }>((resolve) => {
			loadPage = () => resolve({ default: Rows });
		});
		const LazyRows = lazy(() => pageChunk);

		const { errors } = await hydrate(
			<Providers persister={persister}>
				<Suspense fallback={null}>
					<Rows seen={seen} />
				</Suspense>
			</Providers>,
			<Providers persister={persister}>
				<Suspense fallback={null}>
					<LazyRows seen={seen} />
				</Suspense>
			</Providers>,
		);

		// The restore lands while the page boundary is still dehydrated.
		await act(async () => {
			await persister.restoreClient();
		});
		await act(async () => {
			loadPage();
			await pageChunk;
		});

		await waitFor(() => expect(errors.length).toBeGreaterThan(0));
		expect(String(errors[0])).toMatch(/hydrat/i);
		expect(seen[0]).toBe("No rows");
		expect(seen).toContain("12 Elm St");
	});
});
