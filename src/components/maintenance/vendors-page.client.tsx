"use client";

import { Banknote, Building2, Mail, Phone, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { VendorFormDialog } from "#components/maintenance/vendor-form-dialog";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "#components/ui/alert-dialog";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader } from "#components/ui/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Input } from "#components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Skeleton } from "#components/ui/skeleton";
import { useDeleteVendorMutation, useVendors } from "#hooks/api/use-vendor";
import { useDebouncedCallback } from "#hooks/use-debounced-callback";
import {
	VENDOR_TRADE_OPTIONS,
	vendorTradeLabel,
} from "#lib/constants/status-types";
import { formatPhone } from "#lib/formatters/phone";
import { formatCurrency } from "#lib/utils/currency";
import type { Vendor, VendorFilters } from "#types/domain";

function VendorCard({ vendor }: { vendor: Vendor }) {
	const deleteMutation = useDeleteVendorMutation();

	return (
		<Card className="relative">
			<CardHeader className="pb-2">
				{/* The CardHeader is a grid: min-w-0 lets its one column shrink, so a
				    long vendor name truncates where it pushed the actions, and the
				    page, to 631px at 320 (66.2-39 fix round 4, Part 8f). */}
				<div className="flex min-w-0 items-start justify-between gap-2">
					<div className="flex-1 min-w-0">
						<h3 className="font-semibold truncate">{vendor.name}</h3>
						<Badge variant="secondary" className="mt-1 text-xs capitalize">
							{vendorTradeLabel(vendor.trade)}
						</Badge>
					</div>
					<div className="flex items-center gap-1 shrink-0">
						<VendorFormDialog vendor={vendor} />
						<AlertDialog>
							<AlertDialogTrigger asChild>
								<Button
									variant="ghost"
									size="sm"
									className="text-destructive-text hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/10 dark:hover:text-destructive-text min-h-11"
									aria-label={`Delete ${vendor.name}`}
								>
									<Trash2 className="size-4" />
								</Button>
							</AlertDialogTrigger>
							<AlertDialogContent>
								<AlertDialogHeader>
									<AlertDialogTitle>
										Delete vendor "{vendor.name}"?
									</AlertDialogTitle>
									{/* A hard delete; maintenance_requests.vendor_id is ON DELETE
									    SET NULL, so the requests stay and lose the vendor, and the
									    vendor trigger moves an Assigned one to Needs Reassignment. */}
									<AlertDialogDescription className="mb-0">
										This permanently deletes the vendor from your vendor list.
										Maintenance requests assigned to them are kept without a
										vendor, and any marked Assigned move to Needs Reassignment.
										This can't be undone.
									</AlertDialogDescription>
								</AlertDialogHeader>
								<AlertDialogFooter>
									<AlertDialogCancel>Cancel</AlertDialogCancel>
									<AlertDialogAction
										onClick={() => deleteMutation.mutate(vendor.id)}
										variant="destructive"
									>
										Delete vendor
									</AlertDialogAction>
								</AlertDialogFooter>
							</AlertDialogContent>
						</AlertDialog>
					</div>
				</div>
			</CardHeader>
			<CardContent className="space-y-2">
				{vendor.email && (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<Mail className="size-3.5 shrink-0" />
						<span className="truncate">{vendor.email}</span>
					</div>
				)}
				{vendor.phone && (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<Phone className="size-3.5 shrink-0" />
						<span>{formatPhone(vendor.phone)}</span>
					</div>
				)}
				{vendor.hourly_rate && (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<Banknote className="size-3.5 shrink-0" />
						<span>{formatCurrency(vendor.hourly_rate)}/hour</span>
					</div>
				)}
				{vendor.notes && (
					<p className="mb-0 text-xs text-muted-foreground line-clamp-2 pt-1">
						{vendor.notes}
					</p>
				)}
			</CardContent>
		</Card>
	);
}

function VendorsSkeleton() {
	return (
		<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{Array.from({ length: 6 }).map((_, i) => (
				<Card key={i}>
					<CardHeader className="pb-2">
						<Skeleton className="h-5 w-32" />
						<Skeleton className="h-4 w-20 mt-1" />
					</CardHeader>
					<CardContent className="space-y-2">
						<Skeleton className="h-4 w-full" />
						<Skeleton className="h-4 w-24" />
					</CardContent>
				</Card>
			))}
		</div>
	);
}

export function VendorsPageClient() {
	const [search, setSearch] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const debouncedSetSearch = useDebouncedCallback((value: string) => {
		setDebouncedSearch(value);
	}, 300);
	const [tradeFilter, setTradeFilter] = useState<string>("all");

	const filters: VendorFilters = {
		...(debouncedSearch ? { search: debouncedSearch } : {}),
		...(tradeFilter !== "all" ? { trade: tradeFilter } : {}),
	};

	const { data, isLoading } = useVendors(filters);

	const vendors = data?.data ?? [];
	const hasFilters = search !== "" || tradeFilter !== "all";
	// QA 2026-11-29 F41: the search and trade filter showed over an empty
	// list. With no vendor at all the page shows the Empty state and its Add
	// Vendor action; the controls return with the first vendor, and stay
	// while a filter is set, so a filter that matches nothing can be undone.
	const hasNoVendors = !isLoading && !hasFilters && vendors.length === 0;

	// QA 2026-11-29 F41: the header drew its own icon and a smaller title;
	// it is the list pages' header (tenants, maintenance): a typography-h1
	// title, a muted description and the actions on the right.
	const pageTitle = (
		<div>
			<h1 className="typography-h1">Vendors</h1>
			<p className="mb-0 text-sm text-muted-foreground mt-1">
				Manage your contractors and vendors
			</p>
		</div>
	);

	if (hasNoVendors) {
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<div className="mb-6">{pageTitle}</div>
				<Empty>
					<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
						<Building2 />
					</EmptyMedia>
					<EmptyHeader>
						<EmptyTitle>No vendors yet</EmptyTitle>
						<EmptyDescription className="mb-0">
							Add your first vendor to start tracking contractors.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<VendorFormDialog />
					</EmptyContent>
				</Empty>
			</div>
		);
	}

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
				{pageTitle}
				<VendorFormDialog />
			</div>

			{isLoading && !hasFilters ? null : (
				<div className="flex flex-col gap-3 sm:flex-row mb-6">
					<div className="relative flex-1">
						<Search
							aria-hidden="true"
							className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
						/>
						<Input
							value={search}
							onChange={(e) => {
								setSearch(e.target.value);
								debouncedSetSearch(e.target.value);
							}}
							placeholder="Search vendors..."
							aria-label="Search vendors"
							className="pl-9"
						/>
					</div>
					<Select value={tradeFilter} onValueChange={setTradeFilter}>
						<SelectTrigger
							className="w-full sm:w-48"
							aria-label={`${tradeFilter === "all" ? "All trades" : vendorTradeLabel(tradeFilter)} (trade)`}
						>
							<SelectValue placeholder="All trades" />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All trades</SelectItem>
							{VENDOR_TRADE_OPTIONS.map(({ value, label }) => (
								<SelectItem key={value} value={value}>
									{label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			)}

			{isLoading ? (
				<VendorsSkeleton />
			) : vendors.length === 0 ? (
				<Empty>
					<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
						<Search />
					</EmptyMedia>
					<EmptyHeader>
						<EmptyTitle>No vendors match your filters</EmptyTitle>
						<EmptyDescription className="mb-0">
							Try different search terms or filters.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
					{vendors.map((vendor) => (
						<VendorCard key={vendor.id} vendor={vendor} />
					))}
				</div>
			)}
		</div>
	);
}
