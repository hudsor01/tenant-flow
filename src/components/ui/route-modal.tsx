"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	type DialogSize,
	DialogTitle,
} from "#components/ui/dialog";
import { cn } from "#lib/utils";

interface RouteModalProps {
	children: ReactNode;
	/** The dialog's visible title, which names what it creates or edits. */
	title: string;
	/** Optional visible description under the title, wired to aria-describedby. */
	description?: string;
	className?: string;
	/** DialogContent size: `default` (512px) or `wide` (768px) from sm. */
	size?: DialogSize;
}

/**
 * RouteModal - Modal wrapper for Next.js intercepting routes
 *
 * Used in @modal parallel route segments to display content as a modal overlay.
 * Always renders open and closes by navigating back (router.back()).
 * DialogContent records the element that pushed the route (it keeps focus
 * while the modal segment mounts, the page under it staying mounted) and
 * focuses it again once router.back() unmounts the modal (QA 2026-11-28 C-01).
 *
 * Every route modal draws one header, the dialog's own title and description
 * (QA 2026-11-29 F46/F12): callers used to render their own h2 at differing
 * sizes beside a visually hidden "Edit item" title, and the add-tenant modal
 * drew two titles.
 *
 * @example
 * // In @modal/(.)units/new/page.tsx
 * export default function NewUnitModal() {
 *   return (
 *     <RouteModal title="Add Unit" description="Create a new rental unit">
 *       <UnitForm mode="create" />
 *     </RouteModal>
 *   )
 * }
 */
export function RouteModal({
	children,
	title,
	description,
	className,
	size,
}: RouteModalProps) {
	const router = useRouter();

	const handleOpenChange = (open: boolean) => {
		if (!open) {
			router.back();
		}
	};

	return (
		<Dialog open onOpenChange={handleOpenChange}>
			<DialogContent
				size={size}
				className={cn("gap-6", className)}
				// Radix opts out of its missing-description warning when the
				// prop is explicitly undefined.
				{...(description ? {} : { "aria-describedby": undefined })}
			>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{description ? (
						<DialogDescription className="mb-0">
							{description}
						</DialogDescription>
					) : null}
				</DialogHeader>
				{children}
			</DialogContent>
		</Dialog>
	);
}
