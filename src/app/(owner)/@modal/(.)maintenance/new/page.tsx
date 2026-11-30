"use client";

import { useRouter } from "next/navigation";
import { MaintenanceForm } from "#components/maintenance/maintenance-form.client";
import { RouteModal } from "#components/ui/route-modal";

/**
 * New Maintenance Request Modal (Intercepting Route)
 *
 * A successful create closes the modal in place (`router.back()`) and
 * MaintenanceForm's success toast offers the new request through its View
 * action; the full page at /maintenance/new opens the request instead. The
 * heading mirrors the full page for sibling parity.
 */
export default function NewMaintenanceModal() {
	const router = useRouter();

	return (
		<RouteModal
			size="wide"
			title="New Maintenance Request"
			description="Log an issue, set its priority and track it to completion"
		>
			<MaintenanceForm mode="create" onSuccess={() => router.back()} />
		</RouteModal>
	);
}
