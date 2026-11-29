import { Suspense } from "react";
import { InspectionDetailClient } from "#components/inspections/inspection-detail.client";
import { Skeleton } from "#components/ui/skeleton";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Inspection",
	"Review an inspection's rooms, condition notes, and photos.",
);

async function InspectionDetailWrapper({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <InspectionDetailClient id={id} />;
}

export default async function InspectionDetailPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const resolvedParams = await params;
	return (
		<div className="space-y-8">
			<Suspense fallback={<Skeleton className="h-96 w-full" />}>
				<InspectionDetailWrapper params={Promise.resolve(resolvedParams)} />
			</Suspense>
		</div>
	);
}
