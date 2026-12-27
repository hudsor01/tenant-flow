import type { LucideIcon } from "lucide-react";
import {
	Building2,
	ClipboardList,
	DoorOpen,
	HardHat,
	Users,
	Wrench,
} from "lucide-react";
import { useEffect } from "react";
import {
	CommandEmpty,
	CommandGroup,
	CommandItem,
} from "#components/ui/command";
import {
	type CommandSearchEntity,
	useCommandSearch,
} from "#hooks/api/use-command-search";

/**
 * The prefix of a server result's cmdk value. The palette's filter scores
 * these rows as matches: the server matched them, often on a column the row
 * does not show (a maintenance request's description).
 */
export const RECORD_VALUE_PREFIX = "record:";

const ENTITY_ICONS: Record<CommandSearchEntity, LucideIcon> = {
	properties: Building2,
	tenants: Users,
	units: DoorOpen,
	leases: ClipboardList,
	maintenance: Wrench,
	vendors: HardHat,
};

interface AppShellSearchResultsProps {
	/** The debounced, trimmed query; at least COMMAND_SEARCH_MIN_LENGTH long. */
	term: string;
	onSelect: (href: string) => void;
	/** Called with the first record's cmdk value when the results change. */
	onArrive: (value: string) => void;
}

const recordValue = (entity: CommandSearchEntity, id: string) =>
	`${RECORD_VALUE_PREFIX}${entity}:${id}`;

/**
 * The palette's record groups for a typed query (L-25, E-02). Mounted only
 * while the query is long enough, so the palette fetches nothing until then.
 * It owns the empty state meanwhile: "No results found." waits for the search
 * to settle instead of flashing before the records arrive. "Searching…" is
 * presentational like CommandEmpty, since a listbox holds only options and
 * groups.
 */
export function AppShellSearchResults({
	term,
	onSelect,
	onArrive,
}: AppShellSearchResultsProps) {
	const { groups, isFetching } = useCommandSearch(term);
	const [firstGroup] = groups;
	const firstItem = firstGroup?.items[0];
	const first =
		firstGroup && firstItem
			? recordValue(firstGroup.entity, firstItem.id)
			: null;
	useEffect(() => {
		if (first !== null) onArrive(first);
	}, [first, onArrive]);

	return (
		<>
			{isFetching ? (
				groups.length === 0 && (
					<div
						role="presentation"
						className="py-6 text-center text-sm text-muted-foreground"
					>
						Searching…
					</div>
				)
			) : (
				<CommandEmpty>No results found.</CommandEmpty>
			)}
			{groups.map((group) => {
				const Icon = ENTITY_ICONS[group.entity];
				return (
					<CommandGroup key={group.entity} heading={group.heading}>
						{group.items.map((item) => (
							<CommandItem
								key={item.id}
								value={recordValue(group.entity, item.id)}
								onSelect={() => onSelect(item.href)}
							>
								<Icon className="w-4 h-4 text-muted-foreground" />
								<span className="flex-1">{item.label}</span>
								{item.subtitle && (
									<span className="text-xs text-muted-foreground in-data-[selected=true]:text-accent-foreground">
										{item.subtitle}
									</span>
								)}
							</CommandItem>
						))}
					</CommandGroup>
				);
			})}
		</>
	);
}
