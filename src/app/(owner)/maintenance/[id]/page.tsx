import { Suspense } from "react";
import { MaintenanceDetails } from "#components/maintenance/detail/maintenance-details.client";
import { Skeleton } from "#components/ui/skeleton";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Maintenance Request",
	"Review request details, contact information, and work status.",
);

async function MaintenanceDetailsWrapper({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <MaintenanceDetails id={id} />;
}

export default async function MaintenanceDetailPage({
	params,
}: PageProps<"/maintenance/[id]">) {
	const resolvedParams = await params;
	return (
		<div className="space-y-10">
			<div className="space-y-2">
				<h1 className="typography-h2 tracking-tight">Maintenance request</h1>
				<p className="text-muted-foreground">
					Review request details, contact information, and work status.
				</p>
			</div>
			<Suspense fallback={<Skeleton className="h-96 w-full" />}>
				<MaintenanceDetailsWrapper params={Promise.resolve(resolvedParams)} />
			</Suspense>
		</div>
	);
}
