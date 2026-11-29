import { InspectionListClient } from "#components/inspections/inspection-list.client";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Inspections",
	"Manage move-in and move-out property inspections",
);

export default function InspectionsPage() {
	return <InspectionListClient />;
}
