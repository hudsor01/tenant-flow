"use client";

import DOMPurify from "dompurify";
import { FileText } from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";

interface PreviewPanelProps {
	html: string;
}

export function PreviewPanel({ html }: PreviewPanelProps) {
	// Sanitize HTML to prevent XSS attacks
	const sanitizedHtml = (() => {
		if (typeof window === "undefined") return html;
		return DOMPurify.sanitize(html, {
			ALLOWED_TAGS: [
				"p",
				"div",
				"span",
				"br",
				"strong",
				"em",
				"u",
				"h1",
				"h2",
				"h3",
				"h4",
				"h5",
				"h6",
				"ul",
				"ol",
				"li",
				"table",
				"thead",
				"tbody",
				"tr",
				"th",
				"td",
			],
			ALLOWED_ATTR: ["class", "style"],
			ADD_ATTR: [],
			ALLOW_DATA_ATTR: false,
			FORBID_TAGS: ["script", "iframe", "embed", "object", "form"],
			FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"],
		});
	})();

	// The agreement's own headings start at h1 (the PDF is built from the same
	// HTML), but in the page the preview sits under the page's h1: each level
	// moves down one so the page has a single h1 (QA 2026-11-29 F14).
	const previewHtml = demoteHeadings(sanitizedHtml);

	return (
		<Card className="shadow-sm">
			<CardHeader>
				<CardTitle className="flex items-center gap-2 text-base">
					<FileText className="size-4 text-primary" /> HTML Preview
				</CardTitle>
				<CardDescription>
					Rendered lease agreement using the selected clauses.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<div
					className="prose dark:prose-invert max-w-none rounded-lg border bg-background p-4 sm:p-6 text-sm shadow-inner"
					dangerouslySetInnerHTML={{ __html: previewHtml }}
				/>
			</CardContent>
		</Card>
	);
}

/** h1-h5 become h2-h6; h6 stays. Runs on DOMPurify's serialized output. */
function demoteHeadings(html: string): string {
	return html.replace(
		/<(\/?)h([1-5])(?=[\s>])/gi,
		(_match, slash: string, level: string) => `<${slash}h${Number(level) + 1}`,
	);
}
