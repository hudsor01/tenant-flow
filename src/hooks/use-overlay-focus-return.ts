"use client";

import { type RefObject, useRef } from "react";

/**
 * Focus return for the Radix modal overlays (DialogContent, AlertDialogContent,
 * SheetContent; QA 2026-11-28 C-01).
 *
 * Radix's modal DialogContent handles onCloseAutoFocus by calling
 * preventDefault() and focusing `context.triggerRef`, which only a
 * `*Trigger` part sets. An overlay opened from controlled state (a button's
 * onClick, a dropdown item's onSelect, a route push) has no trigger, so the
 * FocusScope's own return to the previously focused element is cancelled and
 * focus falls to <body> on close.
 *
 * This hook records the opener when the overlay mounts (onOpenAutoFocus runs
 * while the opener still holds focus) and returns focus to it on close:
 * - the caller's onOpenAutoFocus / onCloseAutoFocus run as before; a caller
 *   that calls preventDefault() in onCloseAutoFocus keeps full control;
 * - an opener inside a `[role="menu"]` (a dropdown item, unmounted once it is
 *   selected) resolves to the menu's trigger, through the menu's
 *   aria-labelledby or the trigger's aria-controls, nested menus included;
 * - an opener that is no longer in the document (a deleted row) falls back to
 *   `returnFocusTo` when the caller supplies one (it must be focusable, e.g.
 *   tabIndex={-1} on a container);
 * - with neither, Radix's default runs unchanged (the trigger, if any).
 */

const MENU_SELECTOR = '[role="menu"]';

function menuTrigger(menu: Element): HTMLElement | null {
	const labelledBy = menu.getAttribute("aria-labelledby");
	if (labelledBy) {
		const byLabel = menu.ownerDocument.getElementById(labelledBy);
		if (byLabel instanceof HTMLElement) return byLabel;
	}
	if (menu.id) {
		const byControls = menu.ownerDocument.querySelector(
			`[aria-controls="${CSS.escape(menu.id)}"]`,
		);
		if (byControls instanceof HTMLElement) return byControls;
	}
	return null;
}

function resolveOverlayOpener(active: Element | null): HTMLElement | null {
	let candidate: Element | null = active;
	// A submenu's trigger is itself an item of its parent menu: walk out to the
	// first element outside every menu. The bound stops a malformed
	// aria-labelledby cycle.
	for (let depth = 0; depth < 8 && candidate; depth += 1) {
		const menu = candidate.closest(MENU_SELECTOR);
		if (!menu) break;
		candidate = menuTrigger(menu);
	}
	if (!(candidate instanceof HTMLElement)) return null;
	if (candidate === candidate.ownerDocument.body) return null;
	return candidate;
}

interface OverlayFocusReturnOptions {
	onOpenAutoFocus?: ((event: Event) => void) | undefined;
	onCloseAutoFocus?: ((event: Event) => void) | undefined;
	returnFocusTo?: RefObject<HTMLElement | null> | undefined;
}

export function useOverlayFocusReturn({
	onOpenAutoFocus,
	onCloseAutoFocus,
	returnFocusTo,
}: OverlayFocusReturnOptions) {
	const openerRef = useRef<HTMLElement | null>(null);

	const handleOpenAutoFocus = (event: Event) => {
		openerRef.current = resolveOverlayOpener(document.activeElement);
		onOpenAutoFocus?.(event);
	};

	const handleCloseAutoFocus = (event: Event) => {
		onCloseAutoFocus?.(event);
		const opener = openerRef.current;
		openerRef.current = null;
		if (event.defaultPrevented) return;
		const fallback = returnFocusTo?.current ?? null;
		const target = opener?.isConnected
			? opener
			: fallback?.isConnected
				? fallback
				: null;
		if (!target) return;
		event.preventDefault();
		target.focus();
	};

	return {
		onOpenAutoFocus: handleOpenAutoFocus,
		onCloseAutoFocus: handleCloseAutoFocus,
	};
}
