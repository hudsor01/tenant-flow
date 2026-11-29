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
		<div className="mx-auto max-w-3xl space-y-6 p-6">
			<div className="space-y-2">
				<h1 className="typography-h2">Add New Unit</h1>
				<p className="text-muted-foreground">Create a new rental unit</p>
			</div>
			<UnitForm
				mode="create"
				propertyId={typeof property === "string" ? property : undefined}
			/>
		</div>
	);
}
