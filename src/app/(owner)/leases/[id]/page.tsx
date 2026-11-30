import { LeaseDetails } from "#components/leases/detail/lease-details.client";

export default async function LeaseDetailPage({
	params,
}: PageProps<"/leases/[id]">) {
	const { id } = await params;
	return (
		<div className="space-y-10">
			<div className="space-y-2">
				{/* The h1 scale of the tenant and property detail pages (QA
				    2026-11-29 F31: it rendered at h3 scale). */}
				<h1 className="typography-h2 tracking-tight">Lease overview</h1>
				<p className="text-muted-foreground">
					Review lease terms, tenant assignment, and unit information.
				</p>
			</div>
			<LeaseDetails id={id} />
		</div>
	);
}
