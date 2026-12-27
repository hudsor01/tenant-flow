import type { User } from "@supabase/supabase-js";
import { defaultFilter } from "cmdk";
import type { LucideIcon } from "lucide-react";
import { Building2, LogOut, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
} from "#components/ui/command";
import {
	COMMAND_SEARCH_MIN_LENGTH,
	type CommandSearchItem,
} from "#hooks/api/use-command-search";
import {
	AppShellSearchResults,
	RECORD_VALUE_PREFIX,
} from "./app-shell-search-results";

/** How long typing pauses before the palette searches the server. */
const COMMAND_SEARCH_DEBOUNCE_MS = 250;

/**
 * cmdk's own scoring for pages, actions and the recent records; a server
 * result already matched the query on the server, so it always counts (and
 * keeps "No results found." away while it shows).
 */
function paletteFilter(
	value: string,
	search: string,
	keywords?: string[],
): number {
	return value.startsWith(RECORD_VALUE_PREFIX)
		? 1
		: defaultFilter(value, search, keywords);
}

interface CommandGroupData {
	heading: string;
	items: { label: string; href: string; icon: LucideIcon }[];
}

interface CommandAction {
	label: string;
	href: string;
	icon: LucideIcon;
}

interface AppShellSearchProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	propertyItems: CommandSearchItem[];
	tenantItems: CommandSearchItem[];
	commandGroups: CommandGroupData[];
	commandActions: CommandAction[];
	user: User | null | undefined;
	onSelect: (href: string) => void;
	onSignOut: () => void;
}

export function AppShellSearch({
	open,
	onOpenChange,
	propertyItems,
	tenantItems,
	commandGroups,
	commandActions,
	user,
	onSelect,
	onSignOut,
}: AppShellSearchProps) {
	const [search, setSearch] = useState("");
	// The query the server search runs: the input, trimmed, once typing pauses.
	const [term, setTerm] = useState("");
	const [highlighted, setHighlighted] = useState("");
	const listRef = useRef<HTMLDivElement>(null);
	// When the results replace the recent records, cmdk moves its highlight on
	// only if the highlighted record was the last one removed; otherwise nothing
	// was highlighted and Enter did nothing. A highlight that is still on screen
	// stays where it is.
	const highlightIfNone = useCallback((value: string) => {
		if (!listRef.current?.querySelector('[cmdk-item][data-selected="true"]')) {
			setHighlighted(value);
		}
	}, []);
	useEffect(() => {
		const next = search.trim();
		const timer = window.setTimeout(
			() => setTerm(next),
			COMMAND_SEARCH_DEBOUNCE_MS,
		);
		return () => window.clearTimeout(timer);
	}, [search]);
	// Both must be long enough: clearing the input hides the records at once
	// instead of a debounce later.
	const serverSearch =
		term.length >= COMMAND_SEARCH_MIN_LENGTH &&
		search.trim().length >= COMMAND_SEARCH_MIN_LENGTH;

	// A closed palette opens empty next time, however it closed (Escape, a
	// chosen row, sign out).
	useEffect(() => {
		if (!open) {
			setSearch("");
			setTerm("");
			setHighlighted("");
		}
	}, [open]);

	return (
		<CommandDialog
			open={open}
			onOpenChange={onOpenChange}
			className="max-w-xl"
			label="Search pages and actions"
			filter={paletteFilter}
			value={highlighted}
			onValueChange={setHighlighted}
		>
			<CommandInput
				placeholder="Search pages and actions..."
				value={search}
				onValueChange={setSearch}
			/>
			<CommandList ref={listRef}>
				{serverSearch ? (
					<AppShellSearchResults
						term={term}
						onSelect={onSelect}
						onArrive={highlightIfNone}
					/>
				) : (
					<CommandEmpty>No results found.</CommandEmpty>
				)}
				{!serverSearch && propertyItems.length > 0 && (
					<CommandGroup heading="Properties">
						{propertyItems.map((item) => (
							<CommandItem
								key={item.id}
								value={`${item.label} ${item.subtitle}`}
								onSelect={() => onSelect(item.href)}
							>
								<Building2 className="w-4 h-4 text-muted-foreground" />
								<span className="flex-1">{item.label}</span>
								{item.subtitle && (
									<span className="text-xs text-muted-foreground in-data-[selected=true]:text-accent-foreground">
										{item.subtitle}
									</span>
								)}
							</CommandItem>
						))}
					</CommandGroup>
				)}
				{!serverSearch && tenantItems.length > 0 && (
					<CommandGroup heading="Tenants">
						{tenantItems.map((item) => (
							<CommandItem
								key={item.id}
								value={`${item.label} ${item.subtitle}`}
								onSelect={() => onSelect(item.href)}
							>
								<Users className="w-4 h-4 text-muted-foreground" />
								<span className="flex-1">{item.label}</span>
								{item.subtitle && (
									<span className="text-xs text-muted-foreground in-data-[selected=true]:text-accent-foreground">
										{item.subtitle}
									</span>
								)}
							</CommandItem>
						))}
					</CommandGroup>
				)}
				{commandGroups.map((group) => (
					<CommandGroup key={group.heading} heading={group.heading}>
						{group.items.map((item) => (
							<CommandItem key={item.href} onSelect={() => onSelect(item.href)}>
								<item.icon className="w-4 h-4 text-muted-foreground" />
								<span>{item.label}</span>
							</CommandItem>
						))}
					</CommandGroup>
				))}
				<CommandSeparator />
				<CommandGroup heading="Account & Support">
					{commandActions.map((action) => (
						<CommandItem
							key={action.href}
							onSelect={() => onSelect(action.href)}
						>
							<action.icon className="w-4 h-4 text-muted-foreground" />
							<span>{action.label}</span>
						</CommandItem>
					))}
					{user && (
						<CommandItem
							onSelect={() => {
								onOpenChange(false);
								onSignOut();
							}}
						>
							<LogOut className="w-4 h-4 text-muted-foreground" />
							<span>Sign out</span>
							<CommandShortcut>&#x21B5;</CommandShortcut>
						</CommandItem>
					)}
				</CommandGroup>
			</CommandList>
			{/* Session 11 P3 #38: previously the command palette gave no
			    in-dialog hint about ↑↓ navigation or Esc-to-close. Surfaces
			    them as a thin keyboard-shortcut footer the way Linear/
			    Raycast/Vercel do. Kept aria-hidden — screen readers
			    discover these via Tab/arrow focus, not visual text. */}
			<div
				className="border-t border-border px-3 py-2 flex items-center gap-4 text-xs text-muted-foreground"
				aria-hidden="true"
			>
				<span className="flex items-center gap-1.5">
					<kbd className="px-1.5 py-0.5 rounded border border-border bg-muted font-mono text-[10px]">
						↑↓
					</kbd>
					Navigate
				</span>
				<span className="flex items-center gap-1.5">
					<kbd className="px-1.5 py-0.5 rounded border border-border bg-muted font-mono text-[10px]">
						↵
					</kbd>
					Select
				</span>
				<span className="flex items-center gap-1.5">
					<kbd className="px-1.5 py-0.5 rounded border border-border bg-muted font-mono text-[10px]">
						Esc
					</kbd>
					Close
				</span>
			</div>
		</CommandDialog>
	);
}
