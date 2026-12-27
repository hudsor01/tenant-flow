/**
 * Related posts are read on the server, top up from other categories when a
 * category has too few (2026-11-24 SEO audit PT-1, PT-2), and leave no post
 * without a link to it (2026-12-26).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockClient, readsUnavailable } = vi.hoisted(() => ({
	mockClient: vi.fn(),
	readsUnavailable: { value: false },
}));

vi.mock("#lib/blog/blog-queries", () => ({
	blogAnonClient: mockClient,
	blogReadsUnavailable: () => readsUnavailable.value,
}));

import { loadBlogListing, loadRelatedPosts } from "#lib/blog/blog-listing";

const post = (slug: string, category: string) => ({ slug, category });

/** A client holding these published posts, newest first. */
function clientHolding(posts: ReturnType<typeof post>[]) {
	mockClient.mockReturnValue({
		from: () => {
			const chain = {
				select: () => chain,
				eq: () => chain,
				order: () => chain,
				limit: async (n: number) => ({ data: posts.slice(0, n), error: null }),
				in: async (_column: string, slugs: string[]) => ({
					data: posts.filter((p) => slugs.includes(p.slug)),
					error: null,
				}),
			};
			return chain;
		},
	});
}

const relatedSlugs = async (slug: string, category: string | null) =>
	(await loadRelatedPosts(slug, category)).map((p) => p.slug);

describe("loadRelatedPosts", () => {
	beforeEach(() => {
		readsUnavailable.value = false;
	});

	it("links the next older posts in the category, then wraps", async () => {
		clientHolding([
			post("a", "tax-prep"),
			post("x", "lease-law"),
			post("b", "tax-prep"),
			post("c", "tax-prep"),
			post("d", "tax-prep"),
		]);
		expect(await relatedSlugs("a", "tax-prep")).toEqual(["b", "c", "d"]);
		expect(await relatedSlugs("c", "tax-prep")).toEqual(["d", "a", "b"]);
	});

	it("links every post from at least one other, however old", async () => {
		const posts = [
			...Array.from({ length: 20 }, (_, i) => post(`s${i}`, "software-vault")),
			post("l0", "lease-law"),
			post("l1", "lease-law"),
			post("m0", "maintenance"),
		];
		clientHolding(posts);
		const linked = new Set<string>();
		for (const p of posts) {
			const related = await relatedSlugs(p.slug, p.category);
			expect(related).toHaveLength(3);
			expect(related).not.toContain(p.slug);
			for (const slug of related) linked.add(slug);
		}
		expect(posts.filter((p) => !linked.has(p.slug))).toEqual([]);
	});

	it("tops up a thin category from the others, without repeats", async () => {
		clientHolding([
			post("self", "maintenance"),
			post("a", "maintenance"),
			post("x", "lease-law"),
			post("y", "tax-prep"),
		]);
		expect(await relatedSlugs("self", "maintenance")).toEqual(["a", "x", "y"]);
	});

	it("links a post with no category, or not listed yet, to the newest", async () => {
		clientHolding([post("x", "a"), post("y", "b"), post("z", "c")]);
		expect(await relatedSlugs("self", null)).toEqual(["x", "y", "z"]);
	});

	it("reads nothing during the CI build's placeholder database", async () => {
		readsUnavailable.value = true;
		expect(await loadRelatedPosts("self", "tax-prep")).toEqual([]);
		expect(mockClient).not.toHaveBeenCalled();
	});
});

describe("loadBlogListing", () => {
	/** A client whose listing query answers 200 with `total` rows counted. */
	function listingClient(total: number) {
		mockClient.mockReturnValue({
			from: () => {
				const chain = {
					select: () => chain,
					eq: () => chain,
					order: () => chain,
					range: async () => ({ data: [], error: null, count: total }),
				};
				return chain;
			},
		});
	}

	beforeEach(() => {
		readsUnavailable.value = false;
	});

	it("404s a page past the last one even when PostgREST answers 200", async () => {
		// 9 posts fill page 1; PostgREST returns an empty 200 for offset 9.
		listingClient(9);
		expect(await loadBlogListing({ page: 2 })).toBeNull();
	});

	it("keeps page 1 of an empty listing, for its empty state", async () => {
		listingClient(0);
		expect(await loadBlogListing({ page: 1 })).toEqual({
			posts: [],
			total: 0,
			totalPages: 1,
		});
	});
});
