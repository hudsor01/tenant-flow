import { FormPage } from "#components/shared/form-page";
import { UnitForm } from "#components/units/unit-form.client";

/**
 * New Unit Page (Full-Page Fallback)
 *
 * Accessed via:
 * - Hard navigation (direct URL, refresh, new tab)
 * - Fallback when intercepting route fails
 *
 * `?property=<id>` preselects that property and is where a save returns
 * (C-02); without it a save goes to the units list.
 */
export default async function NewUnitPage({
	searchParams,
}: {
	searchParams: Promise<{ property?: string | string[] }>;
}) {
	const { property } = await searchParams;

	return (
		<FormPage title="Add Unit" description="Create a new rental unit">
			<UnitForm
				mode="create"
				propertyId={typeof property === "string" ? property : undefined}
			/>
		</FormPage>
	);
}
