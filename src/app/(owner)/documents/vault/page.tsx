import { DocumentsVaultClient } from "#components/documents/documents-vault.client";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Document Vault",
	"Search and filter every document attached to your properties, leases, tenants, maintenance requests, inspections and expenses.",
);

export default function DocumentsVaultPage() {
	return <DocumentsVaultClient />;
}
