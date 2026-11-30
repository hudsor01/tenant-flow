import { lazy, Suspense } from "react";
import { FormPage } from "#components/shared/form-page";
import { TenantEditFormSkeleton } from "../../components/tenant-edit-form-skeleton";

// Dynamic import with code splitting
const TenantEditForm = lazy(() =>
	import("../../components/tenant-edit-form.client").then((mod) => ({
		default: mod.TenantEditForm,
	})),
);

interface TenantEditPageProps {
	params: Promise<{ id: string }>;
}

export default async function TenantEditPage({ params }: TenantEditPageProps) {
	const { id } = await params;

	return (
		<FormPage
			title="Edit Tenant"
			description="Update the tenant's name, contact details and emergency contact"
		>
			<Suspense fallback={<TenantEditFormSkeleton />}>
				<TenantEditForm id={id} />
			</Suspense>
		</FormPage>
	);
}
