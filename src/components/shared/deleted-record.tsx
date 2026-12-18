"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";

interface DeletedRecordProps {
	/** The record's kind, lower case ("lease", "tenant", "property"). */
	noun: string;
	/** The list the owner goes back to. */
	listHref: string;
	/** That list's name ("Leases"). */
	listLabel: string;
	/**
	 * Moves focus to the way back as this mounts with it on (or when it turns
	 * on). For a page that showed the record live and swapped to this when
	 * the record was deleted: the controls the owner was using went with the
	 * live page. Off for a page that opened on the deleted record (a bookmark,
	 * an old link): nothing the owner was using went away, so focus is left
	 * where it is.
	 */
	focusOnMount?: boolean;
}

/**
 * What a deleted record's page shows. A delete soft-deletes (status
 * 'inactive'): the row stays, so its page rendered as if nothing happened,
 * reached from an old activity row or a bookmark (dashboard audit S12,
 * 2026-12-13).
 */
export function DeletedRecord({
	noun,
	listHref,
	listLabel,
	focusOnMount = false,
}: DeletedRecordProps) {
	const backRef = useRef<HTMLAnchorElement>(null);
	useEffect(() => {
		if (focusOnMount) backRef.current?.focus();
	}, [focusOnMount]);
	return (
		<Empty data-testid="deleted-record">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<Trash2 aria-hidden="true" />
				</EmptyMedia>
				<EmptyTitle>This {noun} was deleted</EmptyTitle>
				<EmptyDescription className="mb-0">
					It no longer appears in your lists, totals or reports.
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button asChild variant="outline">
					<Link ref={backRef} href={listHref}>
						Back to {listLabel}
					</Link>
				</Button>
			</EmptyContent>
		</Empty>
	);
}
