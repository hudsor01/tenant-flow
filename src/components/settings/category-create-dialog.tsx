"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Input } from "#components/ui/input";
import type { CreateDocumentCategoryInput } from "#hooks/api/query-keys/document-category-keys";
import { cn } from "#lib/utils";

const LABEL_MAX = 80;
const SLUG_MAX = 50;

function asciiSlugify(label: string): string {
	return label
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, SLUG_MAX);
}

/**
 * The stored key for a new category, derived from its name and never shown:
 * owners see labels only (the key is an internal id the documents' category
 * column holds). A name with no ASCII letters or digits gets "category"; a
 * key another category holds ("Tax-return" beside "Tax return") gets the
 * first free `_2`, `_3`, ... suffix, kept within the 50-character limit.
 */
function uniqueSlug(label: string, taken: ReadonlySet<string>): string {
	const base = asciiSlugify(label) || "category";
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) {
		const suffix = `_${n}`;
		const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/_+$/, "")}${suffix}`;
		if (!taken.has(candidate)) return candidate;
	}
}

interface CategoryCreateDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSubmit: (input: CreateDocumentCategoryInput) => void;
	isPending: boolean;
	/** Used to compute the new row's sort_order — defaults to max+10 to
	 * append at the end of the list. */
	defaultSortOrder: number;
	/** The owner's categories: their names, so a repeated name is refused
	 * inline before the RPC, and their keys, so the new key is unique. */
	existing: ReadonlyArray<{ slug: string; label: string }>;
}

export function CategoryCreateDialog({
	open,
	onOpenChange,
	onSubmit,
	isPending,
	defaultSortOrder,
	existing,
}: CategoryCreateDialogProps) {
	const [label, setLabel] = useState("");

	// Reset the name whenever the dialog closes.
	useEffect(() => {
		if (!open) setLabel("");
	}, [open]);

	const trimmedLabel = label.trim();
	const nameTaken =
		trimmedLabel.length > 0 &&
		existing.some(
			(c) => c.label.trim().toLowerCase() === trimmedLabel.toLowerCase(),
		);
	const nameError = nameTaken
		? "A category with this name already exists."
		: null;
	const canSubmit = !isPending && trimmedLabel.length > 0 && !nameTaken;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>New category</DialogTitle>
					<DialogDescription className="mb-0">
						Categories are private to your account. You can rename one at any
						time.
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-1">
					<label htmlFor="new-cat-label" className="text-sm font-medium">
						Name
					</label>
					<Input
						id="new-cat-label"
						value={label}
						maxLength={LABEL_MAX}
						onChange={(e) => setLabel(e.target.value)}
						placeholder="Warranty"
						aria-describedby={nameError ? "new-cat-label-error" : undefined}
						aria-invalid={nameError !== null}
						className={cn(
							nameError !== null &&
								"border-destructive focus-visible:ring-destructive",
						)}
						autoFocus
					/>
					{nameError && (
						<p
							id="new-cat-label-error"
							className="mb-0 text-xs text-destructive-text"
						>
							{nameError}
						</p>
					)}
				</div>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button
						onClick={() =>
							onSubmit({
								slug: uniqueSlug(
									trimmedLabel,
									new Set(existing.map((c) => c.slug)),
								),
								label: trimmedLabel,
								sort_order: defaultSortOrder,
							})
						}
						disabled={!canSubmit}
					>
						{isPending && (
							<Loader2
								className="size-4 mr-2 animate-spin"
								aria-hidden="true"
							/>
						)}
						Create
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
