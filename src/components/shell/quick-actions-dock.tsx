import { Bell, FileText, type LucideIcon, Plus, Wrench } from "lucide-react";
import Link from "next/link";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#components/ui/tooltip";

export interface QuickAction {
	id: string;
	label: string;
	icon: LucideIcon;
	href: string;
}

export interface QuickActionsDockProps {
	actions?: QuickAction[];
	/**
	 * False once the owner's properties have loaded and there are none: the
	 * default actions drop New Lease and New Request. Ignored when `actions`
	 * is given.
	 */
	hasProperties?: boolean;
	className?: string;
}

const ADD_PROPERTY: QuickAction = {
	id: "add-property",
	label: "Add Property",
	icon: Plus,
	href: "/properties/new",
};

const NOTIFICATIONS: QuickAction = {
	id: "notifications",
	label: "Notifications",
	icon: Bell,
	href: "/notifications",
};

/**
 * The dock before an owner's first property (dashboard audit 2026-12-12): a
 * lease and a request both need one, so they wait for it, as the setup
 * checklist's later steps do. Notifications need none, so they stay.
 */
const FIRST_PROPERTY_ACTIONS: QuickAction[] = [ADD_PROPERTY, NOTIFICATIONS];

// Title Case, as the pages' own buttons name these actions ("Add Property",
// "New Lease", the maintenance list's "New Request").
const defaultActions: QuickAction[] = [
	ADD_PROPERTY,
	{ id: "new-lease", label: "New Lease", icon: FileText, href: "/leases/new" },
	// "New Request", not "Maintenance": the sidebar's "Maintenance" opens the
	// list, and this opens the new-request form (dashboard audit 2026-12-12).
	{
		id: "maintenance",
		label: "New Request",
		icon: Wrench,
		href: "/maintenance/new",
	},
	NOTIFICATIONS,
];

export function QuickActionsDock({
	actions: actionsProp,
	hasProperties = true,
	className = "",
}: QuickActionsDockProps) {
	const actions =
		actionsProp ?? (hasProperties ? defaultActions : FIRST_PROPERTY_ACTIONS);
	return (
		// Centers on the main column: offset by half the --sidebar-width rail
		// while it is docked and expanded, at the viewport center when the
		// offcanvas rail is collapsed, and moving with the rail's 200ms linear
		// transition (D-39, D-51). Its offset and panel height are the
		// --dock-offset and --dock-height tokens in globals.css, which also
		// derive the --dock-clearance the page reserves for it (CP-4 follow-up).
		<div
			data-testid="quick-actions-dock"
			data-slot="quick-actions-dock"
			className={`fixed bottom-(--dock-offset) left-1/2 -translate-x-1/2 z-50 hidden lg:block lg:left-[calc(50%+var(--sidebar-width)/2)] group-has-data-[collapsible=offcanvas]/sidebar-wrapper:lg:left-1/2 lg:transition-[left] lg:duration-200 lg:ease-linear ${className}`}
		>
			<div className="flex h-(--dock-height) items-center gap-2 px-4 bg-card/80 backdrop-blur-md border border-border rounded-2xl shadow-lg">
				{actions.map((action) => {
					const Icon = action.icon;
					return (
						// The shadcn Tooltip, as the rest of the app uses (dashboard audit
						// 2026-12-12): the hand-built hover span could not be dismissed
						// with Escape (WCAG 1.4.13). The link keeps its aria-label, so its
						// name never depends on the tooltip being open.
						<Tooltip key={action.id}>
							<TooltipTrigger asChild>
								{/* No viewport prefetch (QA 2026-11-28 API-03, D14): the dock
								    is on every owner page, and its targets prefetched on every
								    load beside the sidebar's own links. A click still loads on
								    demand. */}
								<Link
									href={action.href}
									prefetch={false}
									className="group flex size-10 items-center justify-center rounded-full bg-muted/50 outline-none transition-[background-color,scale] duration-200 ease-out hover:scale-110 hover:bg-primary/10 focus-visible:ring-[3px] focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:scale-100"
									aria-label={action.label}
								>
									<Icon
										aria-hidden="true"
										className="size-5 text-muted-foreground transition-colors group-hover:text-primary-text"
									/>
								</Link>
							</TooltipTrigger>
							<TooltipContent side="top" sideOffset={8}>
								{action.label}
							</TooltipContent>
						</Tooltip>
					);
				})}
			</div>
		</div>
	);
}
