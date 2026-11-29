import { UnitForm } from "#components/units/unit-form.client";

/**
 * Edit Unit Page (Full-Page)
 *
 * Accessed via:
 * - Hard navigation (direct URL, refresh, new tab)
 * - Fallback when intercepting route fails
 *
 * A save returns to `?property=<id>`'s detail page when the link carried one
 * (C-02), else to the units list.
 */
export default async function EditUnitPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ property?: string | string[] }>;
}) {
	const { id } = await params;
	const { property } = await searchParams;

	return (
		<div className="mx-auto max-w-3xl space-y-6 p-6">
			<div className="space-y-2">
				<h1 className="typography-h2">Edit Unit</h1>
				<p className="text-muted-foreground">Update unit details</p>
			</div>
			<UnitForm
				mode="edit"
				id={id}
				propertyId={typeof property === "string" ? property : undefined}
			/>
		</div>
	);
}
