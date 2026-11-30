import { Home } from "lucide-react";
import Link from "next/link";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { TRIAL_SETUP_POST_SLUG } from "#lib/content-links";

/**
 * Dashboard Empty State
 * Tour targets are included so onboarding tour works for new users
 *
 * Keeps the page's h1 (QA 2026-11-29 F13: the empty dashboard had none), in
 * the populated dashboard's column and padding.
 */
export function DashboardEmptyState() {
	return (
		<div className="flex flex-1 flex-col gap-6 p-6">
			<h1 className="typography-h1">Dashboard</h1>
			<div data-testid="dashboard-stats" data-tour="quick-actions">
				<Empty>
					<EmptyMedia variant="icon">
						<Home className="w-8 h-8" />
					</EmptyMedia>
					<EmptyTitle>Welcome to TenantFlow</EmptyTitle>
					<EmptyDescription className="mb-0">
						Get started by adding your first property, then add tenants and
						create leases to begin tracking your portfolio.
					</EmptyDescription>
					<EmptyContent>
						<Button asChild>
							<Link href="/properties/new">
								<Home className="size-4" aria-hidden="true" />
								Add Your First Property
							</Link>
						</Button>
						<Link
							href={`/blog/${TRIAL_SETUP_POST_SLUG}`}
							className="text-sm font-medium text-primary-text underline-offset-4 hover:underline"
						>
							Read what to set up first
						</Link>
					</EmptyContent>
				</Empty>
			</div>
		</div>
	);
}
