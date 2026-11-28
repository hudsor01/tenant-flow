import { MaintenanceViewClient } from "#components/maintenance/maintenance-view.client";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Maintenance Requests",
	"Stay on top of maintenance requests and keep residents updated on progress",
);

export default function MaintenancePage() {
	return <MaintenanceViewClient />;
}
