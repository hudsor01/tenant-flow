"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "#components/shared/form-page";
import {
	AddTenantForm,
	applicationToTenantInitialValues,
} from "#components/tenants/add-tenant-form";
import { ApplicationPrefillNotice } from "#components/tenants/application-prefill-notice";
import { Skeleton } from "#components/ui/skeleton";
import { applicationQueries } from "#hooks/api/query-keys/application-keys";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";

/**
 * Add Tenant Page (Full Page Fallback)
 *
 * Renders when user navigates directly to /tenants/new (e.g., bookmark, refresh).
 * The intercepting route modal handles the normal flow from /tenants.
 *
 * THIS PAGE HAS A TWIN (research Pitfall 6):
 * `src/app/(owner)/@modal/(.)tenants/new/page.tsx` renders the same form from
 * the intercepting route and must forward the same application prefill in the
 * same way. A prefill that works on one navigation path and not the other is
 * invisible from the path that works, so edit both together.
 */
export default function AddTenantPage() {
	return (
		<FormPage
			title="Add Tenant"
			description="Add a tenant record. You can assign them to a property now or attach them to a lease later."
		>
			{/* The application prefill reads a query parameter through
			    useSearchParams, which sits under a Suspense boundary — the same
			    shape /leases/new uses for its preselection params. */}
			<Suspense fallback={<AddTenantPageSkeleton />}>
				<AddTenantPageContent />
			</Suspense>
		</FormPage>
	);
}

function AddTenantPageSkeleton() {
	return (
		<div className="flex flex-col gap-4">
			{[1, 2, 3, 4].map((i) => (
				<Skeleton key={i} className="h-10 w-full" />
			))}
		</div>
	);
}

function AddTenantPageContent() {
	const searchParams = useSearchParams();
	// UI-SPEC §B-6: the URL carries the application UUID and NOTHING else.
	// Applicant name, email and phone are resolved from this id under RLS, never
	// read off the query string — applicant PII in a URL lands in access logs,
	// browser history and the Referer header of every outbound link here.
	const applicationId = searchParams.get("application") ?? "";

	// Every property, by name: `list()` held the 50 newest (QA 2026-11-29).
	const { data: allProperties, isPending: propertiesPending } = useQuery(
		propertyQueries.allProperties(),
	);
	// Every unit, in unit-number order (QA 2026-11-29 F23): `list()` held the
	// 50 newest, in creation order, so the unit picker missed the rest.
	const { data: unitsData, isPending: unitsPending } = useQuery(
		unitQueries.allUnits(),
	);
	const applicationQuery = useQuery(applicationQueries.detail(applicationId));
	// UI-SPEC §B-6: the duplicate-tenant check belongs on the DESTINATION page,
	// where the tenant is about to be created. Its result is a notice above the
	// form and never a gate on it — a repeat applicant for a second unit is a
	// normal case.
	const { data: duplicateTenant } = useQuery(
		tenantQueries.byEmail(applicationQuery.data?.applicant_email ?? ""),
	);

	const properties = allProperties ?? [];
	const units = unitsData ?? [];

	// A query that is not enabled stays `isPending` forever, so the wait is gated
	// on there actually being an id — otherwise a plain /tenants/new visit would
	// render a skeleton that never resolves.
	const waitingForApplication =
		applicationId !== "" && applicationQuery.isPending;

	if (propertiesPending || unitsPending || waitingForApplication) {
		return <AddTenantPageSkeleton />;
	}

	// A stale, deleted or foreign id resolves to null: RLS returns nothing for
	// another owner's application, so "not found" and "not yours" are
	// indistinguishable here by design (T-66-52). Render the form UNPREFILLED
	// rather than erroring — refusing to create a tenant because a query
	// parameter went stale is the worse outcome.
	const application = applicationQuery.data ?? null;
	const initialValues = application
		? applicationToTenantInitialValues(application)
		: undefined;

	return (
		<div className="flex flex-col gap-4">
			{duplicateTenant ? (
				<ApplicationPrefillNotice
					matchedTenantId={duplicateTenant.id}
					matchedTenantName={duplicateTenant.name}
				/>
			) : null}
			<AddTenantForm
				properties={properties}
				units={units}
				initialValues={initialValues}
				applicationId={applicationId}
			/>
		</div>
	);
}
