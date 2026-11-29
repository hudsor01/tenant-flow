"use client";

import { type RefObject, useEffect, useRef } from "react";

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
 * Deleting a list's last row swaps the list for its empty state on a page
 * that renders the empty state in place of the region, and the region leaves
 * the document with focus in it. `emptyStateRef` names the control that
 * survives that swap (the empty state's primary action): when the region
 * goes while it still holds focus, focus moves there as soon as it is in the
 * document. The watch ends when focus moves anywhere else.
 *
 * Pass the container's ref, spread `contentProps` on the AlertDialogContent
 * (or ConfirmDialog) and call `markConfirmed()` from the confirm handler.
 */
export function useDeleteFocusReturn(
	regionRef: RefObject<HTMLElement | null>,
	emptyStateRef?: RefObject<HTMLElement | null>,
) {
	const confirmedRef = useRef(false);
	const stopWatchRef = useRef<(() => void) | null>(null);

	const stopWatch = () => {
		stopWatchRef.current?.();
		stopWatchRef.current = null;
	};

	useEffect(
		() => () => {
			stopWatchRef.current?.();
			stopWatchRef.current = null;
		},
		[],
	);

	// Follows focus from `region` to the empty state's action when the region
	// goes while holding focus (the last row was deleted). It goes either by
	// leaving the document or, when React reuses its element for the empty
	// state (the same tag in the same place), by `regionRef` letting go of it.
	const watchRegion = (
		region: HTMLElement,
		fallbackRef: RefObject<HTMLElement | null>,
	) => {
		stopWatch();
		const regionGone = () =>
			!region.isConnected || regionRef.current !== region;
		const focusLeftRegion = () => {
			const active = document.activeElement;
			return (
				active !== null && active !== document.body && !region.contains(active)
			);
		};
		const onMutation = () => {
			if (focusLeftRegion()) {
				stopWatch();
				return;
			}
			if (!regionGone()) return;
			const fallback = fallbackRef.current;
			if (!fallback?.isConnected) return;
			stopWatch();
			fallback.focus();
		};
		const onFocusIn = (event: FocusEvent) => {
			if (event.target instanceof Node && region.contains(event.target)) {
				return;
			}
			stopWatch();
		};
		const observer = new MutationObserver(onMutation);
		observer.observe(document.body, { childList: true, subtree: true });
		// A reused element can change only its own attributes (role, tabIndex).
		observer.observe(region, { attributes: true });
		document.addEventListener("focusin", onFocusIn);
		stopWatchRef.current = () => {
			observer.disconnect();
			document.removeEventListener("focusin", onFocusIn);
		};
	};

	// A confirmation that stayed open (a failed delete) starts over next time.
	const onOpenAutoFocus = () => {
		confirmedRef.current = false;
		stopWatch();
	};

	const onCloseAutoFocus = (event: Event) => {
		if (!confirmedRef.current) return;
		confirmedRef.current = false;
		const region = regionRef.current;
		if (region?.isConnected) {
			event.preventDefault();
			region.focus();
			if (emptyStateRef) watchRegion(region, emptyStateRef);
			return;
		}
		// The list already became its empty state.
		const fallback = emptyStateRef?.current;
		if (!fallback?.isConnected) return;
		event.preventDefault();
		fallback.focus();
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
