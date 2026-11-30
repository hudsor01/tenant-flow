import { PropertyForm } from "#components/properties/property-form.client";
import { FormPage } from "#components/shared/form-page";

/**
 * New Property page: the full-page twin of the `(.)properties/new` modal.
 * One responsive form at every width (QA 2026-11-29 F11: a second
 * `md:hidden` copy duplicated every id and claimed offline sync that does
 * not exist).
 */
export default function NewPropertyPage() {
	return (
		<FormPage
			title="Add Property"
			description="Enter property details to add it to your portfolio"
		>
			<PropertyForm mode="create" />
		</FormPage>
	);
}
