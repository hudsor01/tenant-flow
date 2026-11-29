import { VendorsPageClient } from "#components/maintenance/vendors-page.client";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Vendors",
	"Manage your contractors and vendors",
);

export default function VendorsPage() {
	return <VendorsPageClient />;
}
