import { NewInspectionForm } from "#components/inspections/new-inspection-form.client";
import { FormPage } from "#components/shared/form-page";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"New Inspection",
	"Create a new move-in or move-out property inspection",
);

export default function NewInspectionPage() {
	return (
		<FormPage
			title="New Inspection"
			description="Create a move-in or move-out inspection for a lease"
		>
			<NewInspectionForm />
		</FormPage>
	);
}
