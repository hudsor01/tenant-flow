"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { RouteModal } from "#components/ui/route-modal";
import { UnitForm } from "#components/units/unit-form.client";

/**
 * New Unit Modal (Intercepting Route)
 *
 * UnitForm's create path prefers `onSuccess` over its full-page navigation, so
 * the modal closes in place on a successful create. `?property=<id>` (the
 * property detail's Add unit link, C-02) preselects that property.
 */
export default function NewUnitModal() {
	const router = useRouter();
	const property = useSearchParams().get("property");

	return (
		<RouteModal
			size="wide"
			title="Add Unit"
			description="Create a new rental unit"
		>
			<UnitForm
				mode="create"
				propertyId={property ?? undefined}
				onSuccess={() => router.back()}
			/>
		</RouteModal>
	);
}
