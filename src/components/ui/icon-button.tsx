"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "#components/ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "#components/ui/tooltip";

/**
 * An icon-only Button that always says what it does (QA 2026-11-28 X-04, D12).
 *
 * `label` is required: it is the button's accessible name (aria-label) and the
 * text of the Tooltip it shows on hover and keyboard focus, so a sighted
 * pointer or keyboard user reads the same name a screen reader announces.
 * Icon-only buttons used to rely on aria-label alone, invisible to everyone
 * else. Pass the icon as children (decorative: `aria-hidden="true"`).
 *
 * It mounts its own TooltipProvider (the primitive's delayDuration 0, the
 * value AccountProviders' provider uses), so it renders on a page with no
 * provider, as a marketing page or a component test is. Every other Button
 * prop passes through, `size` included (it defaults to `icon`, the 44px
 * square), and the props and ref reach the Button, so it composes under
 * `DropdownMenuTrigger asChild`. `type` defaults to "button": an icon action
 * inside a form (the property form's image gallery) must not submit it.
 */
type IconButtonProps = Omit<
	ComponentProps<typeof Button>,
	"aria-label" | "children" | "asChild"
> & {
	label: string;
	children: ReactNode;
	tooltipSide?: ComponentProps<typeof TooltipContent>["side"];
};

export function IconButton({
	label,
	children,
	size = "icon",
	type = "button",
	tooltipSide,
	...props
}: IconButtonProps) {
	return (
		<TooltipProvider>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button type={type} size={size} aria-label={label} {...props}>
						{children}
					</Button>
				</TooltipTrigger>
				<TooltipContent {...(tooltipSide ? { side: tooltipSide } : {})}>
					{label}
				</TooltipContent>
			</Tooltip>
		</TooltipProvider>
	);
}
