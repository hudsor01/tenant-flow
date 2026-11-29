"use client";

import { type RefObject, useRef } from "react";

/**
 * Where focus goes when a delete confirmation closes (QA 2026-11-28 C-01).
 *
 * The overlay primitives return focus to the control that opened them, and
 * fall back to `returnFocusTo` when that control has left the document. A
 * delete's opener is a control in the row being deleted (its actions menu, a
 * card, the bulk action bar): the soft-deleted row leaves the list when the
 * list refetches, after the confirmation has closed, so focus would return to
 * the opener and then drop to <body> with it. So:
 * - Cancel returns focus to the opener, as every overlay does;
 * - a confirmed delete sends focus to `regionRef`, a stable container (the
 *   list's heading or region, focusable through tabIndex={-1});
 * - `returnFocusTo` names the same container for an opener already gone when
 *   the confirmation closes.
 *
 * Pass the container's ref, spread `contentProps` on the AlertDialogContent
 * (or ConfirmDialog) and call `markConfirmed()` from the confirm handler.
 */
export function useDeleteFocusReturn(regionRef: RefObject<HTMLElement | null>) {
	const confirmedRef = useRef(false);

	// A confirmation that stayed open (a failed delete) starts over next time.
	const onOpenAutoFocus = () => {
		confirmedRef.current = false;
	};

	const onCloseAutoFocus = (event: Event) => {
		if (!confirmedRef.current) return;
		confirmedRef.current = false;
		const region = regionRef.current;
		if (!region?.isConnected) return;
		event.preventDefault();
		region.focus();
	};

	return {
		markConfirmed: () => {
			confirmedRef.current = true;
		},
		contentProps: {
			returnFocusTo: regionRef,
			onOpenAutoFocus,
			onCloseAutoFocus,
		},
	};
}
