"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { use } from "react";
import { RouteModal } from "#components/ui/route-modal";
import { UnitForm } from "#components/units/unit-form.client";

/**
 * Edit Unit Modal (Intercepting Route)
 *
 * UnitForm prefers `onSuccess` over its full-page navigation, so the modal
 * supplies `onSuccess={() => router.back()}` to dismiss itself on a save.
 */
export default function EditUnitModal({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const router = useRouter();
	const { id } = use(params);
	const property = useSearchParams().get("property");

	return (
		<RouteModal size="wide" title="Edit Unit" description="Update unit details">
			<UnitForm
				mode="edit"
				id={id}
				propertyId={property ?? undefined}
				onSuccess={() => router.back()}
			/>
		</RouteModal>
	);
}
