"use client";

import { Download, Trash2, X } from "lucide-react";
import { createPortal } from "react-dom";
import { Button } from "#components/ui/button";
import { IconButton } from "#components/ui/icon-button";

interface TenantActionBarProps {
	selectedCount: number;
	isVisible: boolean;
	onDelete: () => void;
	onExport: () => void;
	onClose: () => void;
}

// ACTION BAR COMPONENT
// Floating bar at bottom center, appears when items are selected
// Styled to match @diceui/action-bar aesthetic

export function TenantActionBar({
	selectedCount,
	isVisible,
	onDelete,
	onExport,
	onClose,
}: TenantActionBarProps) {
	if (!isVisible) return null;

	// Use portal to render at document body level
	if (typeof window === "undefined") return null;

	return createPortal(
		<div
			role="toolbar"
			data-slot="selection-bar"
			aria-orientation="horizontal"
			className="fixed z-50 rounded-lg border bg-card shadow-lg outline-none fade-in-0 zoom-in-95 animate-in duration-250 slide-in-from-bottom-4 flex flex-row items-center gap-2 px-2 py-1.5 bottom-6 left-1/2 -translate-x-1/2"
		>
			{/* Selection Count */}
			<div className="flex items-center gap-1 rounded-sm border px-2 py-1 font-medium text-sm tabular-nums">
				{selectedCount}
				<div className="h-4 w-px bg-border ml-0.5" aria-hidden="true" />
				selected
			</div>

			<div className="h-6 w-px bg-border" aria-hidden="true" />

			{/* Actions */}
			<div role="group" className="flex gap-2 outline-none items-center">
				<Button variant="secondary" size="sm" onClick={onExport}>
					<Download className="h-4 w-4" />
					Export
				</Button>
				<Button
					variant="secondary"
					size="sm"
					className="text-destructive-text hover:bg-destructive/10 hover:text-destructive-text"
					onClick={onDelete}
				>
					<Trash2 className="h-4 w-4" />
					Delete
				</Button>
			</div>

			<div className="h-6 w-px bg-border" aria-hidden="true" />

			{/* Close */}
			<IconButton variant="ghost" onClick={onClose} label="Deselect all">
				<X className="size-4" aria-hidden="true" />
			</IconButton>
		</div>,
		document.body,
	);
}
