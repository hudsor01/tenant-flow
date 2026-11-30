import { notFound } from "next/navigation";
import { TenantEditForm } from "#app/(owner)/tenants/components/tenant-edit-form.client";
import { RouteModal } from "#components/ui/route-modal";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "EditTenantModal" });

/**
 * Edit Tenant Modal (Intercepting Route)
 *
 * NOTE: Tenants use separate forms intentionally - the add-tenant form also
 * hands a chosen property/unit on to lease creation, while TenantEditForm
 * edits the tenant record alone: name, email, phone and emergency contact
 * (L-14). This differs from other entities where create/edit forms share the
 * same fields.
 */
export default async function EditTenantModal({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	try {
		const { id } = await params;

		// Validate id parameter
		if (!id?.trim()) {
			notFound();
		}

		return (
			<RouteModal
				size="wide"
				title="Edit Tenant"
				description="Update the tenant's name, contact details and emergency contact"
			>
				<TenantEditForm id={id.trim()} />
			</RouteModal>
		);
	} catch (error) {
		logger.error("Failed to load tenant edit modal", {
			message: error instanceof Error ? error.message : String(error),
			stack: error instanceof Error ? error.stack : undefined,
		});
		notFound();
	}
}
