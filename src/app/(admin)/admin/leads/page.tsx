import type { Metadata } from "next";
import { AdminLeads } from "#components/admin/admin-leads";

export const metadata: Metadata = {
	title: "Sign-ups | TenantFlow",
};

// (admin) layout already auth-walls is_admin: do NOT re-wall here. The list
// reads get_admin_leads, which checks is_admin() again in SQL.
export default function AdminLeadsPage() {
	return (
		<div className="max-w-7xl mx-auto px-6 lg:px-8 py-8 space-y-8">
			<div>
				<h2 className="text-2xl font-semibold text-foreground">Sign-ups</h2>
				<p className="text-sm text-muted-foreground">
					Each account, the campaign that first brought it and what it did next.
					Admin and TenantFlow test accounts are left out. Paid amounts leave
					out sales tax and do not subtract refunds.
				</p>
			</div>
			<AdminLeads />
		</div>
	);
}
