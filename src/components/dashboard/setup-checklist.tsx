import {
	Building2,
	CircleCheck,
	DoorOpen,
	FileText,
	type LucideIcon,
	UserPlus,
} from "lucide-react";
import Link from "next/link";
import { cn } from "#lib/utils";

/** The four totals that say how far an owner's setup has come. */
export interface SetupProgress {
	properties: number;
	units: number;
	tenants: number;
	leases: number;
}

interface SetupStep {
	id: keyof SetupProgress;
	icon: LucideIcon;
	title: string;
	description: string;
	href: string;
}

/**
 * The order a portfolio is built in: a lease needs a unit and a tenant, and a
 * unit needs a property, so each step's form can be filled from the ones
 * before it.
 */
const SETUP_STEPS: readonly SetupStep[] = [
	{
		id: "properties",
		icon: Building2,
		title: "Add a property",
		description: "Its name and address.",
		href: "/properties/new",
	},
	{
		id: "units",
		icon: DoorOpen,
		title: "Add its units",
		description: "Each rentable unit, with its rent.",
		href: "/units/new",
	},
	{
		id: "tenants",
		icon: UserPlus,
		title: "Add a tenant",
		description: "Who rents, and how to reach them.",
		href: "/tenants/new",
	},
	{
		id: "leases",
		icon: FileText,
		title: "Create a lease",
		description: "Tie a tenant to a unit, with its terms.",
		href: "/leases/new",
	},
];

/** Whether every step has at least one record. */
export function isSetupComplete(progress: SetupProgress): boolean {
	return SETUP_STEPS.every((step) => progress[step.id] > 0);
}

/**
 * The setup checklist (dashboard audit 2026-12-12): the empty dashboard
 * offered one "Add Your First Property" button, and an owner with a property
 * but no units or leases got a full dashboard of zeros. The list shows every
 * step, done or not; the first open step is the one primary link.
 */
export function SetupChecklist({ progress }: { progress: SetupProgress }) {
	const nextId = SETUP_STEPS.find((step) => progress[step.id] === 0)?.id;

	return (
		<>
			<ol
				className="mt-0 mb-0 grid gap-2 pl-0 [&>li]:mb-0"
				aria-label="Setup steps"
			>
				{SETUP_STEPS.map(
					({ id, icon: Icon, title, description, href }, index) => {
						const done = progress[id] > 0;
						const isNext = id === nextId;
						return (
							<li key={id} className="list-none">
								<Link
									href={href}
									prefetch={false}
									aria-current={isNext ? "step" : undefined}
									className={cn(
										"flex items-center gap-3 rounded-lg border p-3 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring",
										isNext
											? "border-primary bg-primary/5 hover:bg-primary/10"
											: "border-border hover:bg-muted/50",
									)}
								>
									<span
										className={cn(
											"flex size-9 shrink-0 items-center justify-center rounded-md",
											done ? "bg-success/10" : "bg-muted",
										)}
									>
										{done ? (
											<CircleCheck
												aria-hidden="true"
												className="size-4 text-success-text"
											/>
										) : (
											<Icon aria-hidden="true" className="size-4" />
										)}
									</span>
									<span className="min-w-0 flex-1">
										<span className="block text-sm font-medium text-foreground">
											{title}
											<span className="sr-only">
												{` (step ${index + 1}${done ? ", done" : ""})`}
											</span>
										</span>
										<span className="block text-xs text-muted-foreground">
											{description}
										</span>
									</span>
								</Link>
							</li>
						);
					},
				)}
			</ol>
			<p className="mt-4 mb-0 text-sm text-muted-foreground">
				Already keep a spreadsheet?{" "}
				<Link
					href="/import"
					prefetch={false}
					className="text-primary-text underline decoration-current"
				>
					Import it all at once
				</Link>
			</p>
		</>
	);
}
