"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { Suspense, useRef, useState } from "react";
import {
	PropertyInsightsSection,
	PropertyInsightsSkeleton,
} from "#components/analytics/property-insights-section";
import { Properties } from "#components/properties/properties";
import { PropertiesHeader } from "#components/properties/properties-filters";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { useDeletePropertyMutation } from "#hooks/api/use-property-mutations";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import { pageTabParser, toPageTab } from "#lib/routes/page-tab-param";
import { PropertiesLoadingSkeleton } from "./components/properties-loading-skeleton";
import {
	calculateSummary,
	transformToPropertyItem,
} from "./components/property-transforms";

export default function PropertiesPage() {
	const router = useRouter();
	const [propertyToDelete, setPropertyToDelete] = useState<string | null>(null);
	// C-01: the deleted row's actions menu leaves with the row, so a confirmed
	// delete sends focus to the property list region, or to the empty state's
	// action when it deleted the last property.
	const listRegionRef = useRef<HTMLElement>(null);
	const emptyStateActionRef = useRef<HTMLButtonElement>(null);
	const deleteFocus = useDeleteFocusReturn(listRegionRef, emptyStateActionRef);

	// Tab state in the URL, shallow (QA 2026-11-28 C-08)
	const [activeTab, setActiveTab] = useQueryState("tab", pageTabParser);

	const handleTabChange = (value: string) => {
		void setActiveTab(toPageTab(value));
	};

	// SEO-01: single consolidated query replaces the prior 1+2N fan-out.
	const {
		data: propertiesResponse,
		isLoading,
		error,
	} = useQuery(propertyQueries.listWithDetails());

	const propertiesData = propertiesResponse?.data ?? [];

	// Transform to design-os format — units and cover_image_url are embedded.
	const properties = propertiesData.map((p) =>
		transformToPropertyItem(p, p.units, p.cover_image_url ?? undefined),
	);

	// Calculate summary (use API total for accurate count across pages)
	const summary = {
		...calculateSummary(properties),
		totalProperties: propertiesResponse?.total ?? properties.length,
	};

	// The property page's delete (A-05): one soft delete (status 'inactive')
	// whose invalidation covers the unit lists too, which the inline copy here
	// left stale.
	const { mutate: deleteProperty } = useDeletePropertyMutation();

	// Callbacks
	const handleAddProperty = () => {
		router.push("/properties/new");
	};

	const handlePropertyEdit = (propertyId: string) => {
		router.push(`/properties/${propertyId}/edit`);
	};

	const handlePropertyDelete = (propertyId: string) => {
		setPropertyToDelete(propertyId);
	};

	// The confirmation names the property it deletes.
	const propertyToDeleteName =
		properties.find((p) => p.id === propertyToDelete)?.name ?? null;

	const confirmDelete = () => {
		if (propertyToDelete) {
			deleteFocus.markConfirmed();
			deleteProperty(propertyToDelete);
			setPropertyToDelete(null);
		}
	};

	if (isLoading) {
		return <PropertiesLoadingSkeleton />;
	}

	const propertyList = (
		<Properties
			properties={properties}
			summary={summary}
			onPropertyEdit={handlePropertyEdit}
			onPropertyDelete={handlePropertyDelete}
			onAddProperty={handleAddProperty}
			listRegionRef={listRegionRef}
			emptyStateActionRef={emptyStateActionRef}
		/>
	);

	if (error) {
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<OwnerErrorBox
					title="Error Loading Properties"
					message="Failed to load properties"
				/>
			</div>
		);
	}

	return (
		<>
			<div className="p-6 lg:p-8 bg-background min-h-full">
				{/* The page header sits above the tabs, as on the other list pages,
				    and holds for Insights too (QA 2026-11-29 F16: the tabs sat
				    above the title, which lived inside Overview). With no
				    properties, the empty state carries the title and the actions,
				    and there is nothing to tab between. */}
				{properties.length === 0 ? (
					propertyList
				) : (
					<>
						<PropertiesHeader onAddProperty={handleAddProperty} />
						<Tabs
							value={activeTab}
							onValueChange={handleTabChange}
							className="w-full"
						>
							<TabsList className="mb-4">
								<TabsTrigger value="overview">Overview</TabsTrigger>
								<TabsTrigger value="insights">Insights</TabsTrigger>
							</TabsList>

							<TabsContent value="overview">{propertyList}</TabsContent>

							<TabsContent value="insights">
								<Suspense fallback={<PropertyInsightsSkeleton />}>
									<PropertyInsightsSection />
								</Suspense>
							</TabsContent>
						</Tabs>
					</>
				)}
			</div>

			{/* Delete confirmation dialog */}
			<AlertDialog
				open={!!propertyToDelete}
				onOpenChange={(open) => !open && setPropertyToDelete(null)}
			>
				<AlertDialogContent {...deleteFocus.contentProps}>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{propertyToDeleteName
								? `Delete property "${propertyToDeleteName}"?`
								: "Delete this property?"}
						</AlertDialogTitle>
						{/* A soft delete (status 'inactive'): the property leaves the
						    list, and nothing cascades to its units or leases. The copy
						    names the effect, not the stored status (A-05). */}
						<AlertDialogDescription className="mb-0">
							It&apos;s removed from your property list. Its units and leases
							are kept, and its photos are deleted after 30 days.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction onClick={confirmDelete} variant="destructive">
							Delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
