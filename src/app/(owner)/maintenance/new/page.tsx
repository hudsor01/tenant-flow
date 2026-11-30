import { MaintenanceForm } from "#components/maintenance/maintenance-form.client";
import { FormPage } from "#components/shared/form-page";

export default function NewMaintenanceRequestPage() {
	return (
		<FormPage
			title="New Maintenance Request"
			description="Log an issue, set its priority and track it to completion"
		>
			<MaintenanceForm mode="create" />
		</FormPage>
	);
}
