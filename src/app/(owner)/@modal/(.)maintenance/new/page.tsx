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
			intent="create"
			className="max-h-[90vh] overflow-y-auto"
		>
			<div className="space-y-6">
				<div className="space-y-2">
					<h2 className="typography-h3 tracking-tight">
						New maintenance request
					</h2>
					<p className="text-muted-foreground">
						Capture maintenance issues and coordinate with your operations team.
					</p>
				</div>
				<MaintenanceForm mode="create" onSuccess={() => router.back()} />
			</div>
		</RouteModal>
	);
}
