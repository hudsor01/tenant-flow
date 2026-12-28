import { UnitTurnover } from "#components/turnover/unit-turnover.client";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Unit Turnover",
	"Get a unit ready to rent again after a tenant moves out",
);

export default async function UnitTurnoverPage({
	params,
}: PageProps<"/leases/[id]/turnover">) {
	const { id } = await params;
	return (
		<div className="space-y-6">
			<div>
				<h1 className="typography-h2 tracking-tight">Unit Turnover</h1>
				<p className="mb-0 text-muted-foreground">
					Everything to do between one tenant moving out and the next moving in.
				</p>
			</div>
			<UnitTurnover leaseId={id} />
		</div>
	);
}
