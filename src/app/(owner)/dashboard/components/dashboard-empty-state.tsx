import Link from "next/link";
import {
	SetupChecklist,
	type SetupProgress,
} from "#components/dashboard/setup-checklist";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "#components/ui/empty";
import { TRIAL_SETUP_POST_SLUG } from "#lib/content-links";

const NOTHING_YET: SetupProgress = {
	properties: 0,
	units: 0,
	tenants: 0,
	leases: 0,
};

/**
 * Dashboard Empty State
 *
 * Keeps the page's h1 (QA 2026-11-29 F13: the empty dashboard had none), in
 * the populated dashboard's column and padding. The four setup steps replace
 * the single "Add Your First Property" button (dashboard audit 2026-12-12), so
 * a new owner sees the whole path to a first lease.
 */
export function DashboardEmptyState({
	progress = NOTHING_YET,
}: {
	progress?: SetupProgress;
}) {
	return (
		<div className="flex flex-1 flex-col gap-6 p-6">
			<h1 className="typography-h1">Dashboard</h1>
			<Empty data-testid="dashboard-empty-state">
				<EmptyHeader>
					<EmptyTitle>Welcome to TenantFlow</EmptyTitle>
					<EmptyDescription className="mb-0">
						Four steps to your first lease. Your dashboard fills in as you go.
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent className="w-full max-w-md">
					<SetupChecklist progress={progress} />
					<Link
						href="/rent-roll/sample"
						className="text-sm font-medium text-primary-text underline-offset-4 hover:underline"
					>
						See a sample rent roll
					</Link>
					<Link
						href={`/blog/${TRIAL_SETUP_POST_SLUG}`}
						className="text-sm font-medium text-primary-text underline-offset-4 hover:underline"
					>
						Read what to set up first
					</Link>
				</EmptyContent>
			</Empty>
		</div>
	);
}
