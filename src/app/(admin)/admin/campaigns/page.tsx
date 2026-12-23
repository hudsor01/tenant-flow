import type { Metadata } from "next";
import { CampaignResults } from "#components/admin/campaign-results";

export const metadata: Metadata = {
	title: "Campaigns | TenantFlow",
};

// (admin) layout already auth-walls is_admin: do NOT re-wall here. The page
// reads get_admin_campaign_results, which checks is_admin() again in SQL.
export default function AdminCampaignsPage() {
	return (
		<div className="max-w-7xl mx-auto px-6 lg:px-8 py-8 space-y-8">
			<div>
				<h2 className="text-2xl font-semibold text-foreground">Campaigns</h2>
				<p className="text-sm text-muted-foreground">
					How far each campaign brought people, and how each week's sign-ups
					did. Admin and TenantFlow test accounts are left out.
				</p>
			</div>
			<CampaignResults />
		</div>
	);
}
