/**
 * Tests for BlogCard.
 *
 * The card renders a post's own title on /blog, the category pages, search and
 * the related-article lists, so a title word too long for the card must break
 * rather than run past it at 320px (WCAG 1.4.10).
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({
	default: (props: { src: string; alt: string }) => (
		<img src={props.src} alt={props.alt} />
	),
}));

vi.mock("next/link", () => ({
	default: ({
		children,
		href,
		...props
	}: {
		children: React.ReactNode;
		href: string;
		className?: string;
	}) => (
		<a href={href} {...props}>
			{children}
		</a>
	),
}));

import { BlogCard } from "#components/blog/blog-card";
import type { BlogListItem } from "#hooks/api/query-keys/blog-keys";

const POST: BlogListItem = {
	id: "00000000-0000-4000-8000-000000000001",
	title: "Naming files PropertyAddress_TenantName_DocumentType",
	slug: "naming-files",
	excerpt: "How one owner names every lease file.",
	published_at: "2026-12-19T14:01:00Z",
	category: "maintenance",
	reading_time: 5,
	featured_image: null,
	author_user_id: null,
	status: "published",
	tags: null,
};

describe("BlogCard", () => {
	it("breaks a title word too long for the card instead of running past it at 320px", () => {
		render(<BlogCard post={POST} />);
		expect(screen.getByRole("link", { name: POST.title })).toHaveAttribute(
			"href",
			"/blog/naming-files",
		);
		expect(screen.getByRole("article").className.split(/\s+/)).toContain(
			"wrap-break-word",
		);
	});
});
