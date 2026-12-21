"use client";

import { notFound, useRouter } from "next/navigation";
import { use } from "react";
import { TenantEditForm } from "#app/(owner)/tenants/components/tenant-edit-form.client";
import { RouteModal } from "#components/ui/route-modal";

/**
 * Edit Tenant Modal (Intercepting Route)
 *
 * A successful save closes the dialog in place (`router.back()`), over the
 * list or the tenant page it was opened from (UX-9). The full page
 * (tenants/[id]/edit) passes no `onSuccess` and opens the tenant's page.
 *
 * NOTE: Tenants use separate forms intentionally - the add-tenant form also
 * hands a chosen property/unit on to lease creation, while TenantEditForm
 * edits the tenant record alone: name, email, phone and emergency contact
 * (L-14). This differs from other entities where create/edit forms share the
 * same fields.
 */
export default function EditTenantModal({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const router = useRouter();
	const id = use(params).id.trim();
	if (!id) notFound();

	return (
		<RouteModal
			size="wide"
			title="Edit Tenant"
			description="Update the tenant's name, contact details and emergency contact"
		>
			<TenantEditForm id={id} onSuccess={() => router.back()} />
		</RouteModal>
	);
}
