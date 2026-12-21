import type { Metadata } from "next";
import { OwnerFeedbackList } from "#components/admin/owner-feedback-list";

export const metadata: Metadata = {
	title: "Feedback | TenantFlow",
};

// (admin) layout already auth-walls is_admin: do NOT re-wall here. The list
// reads get_admin_owner_feedback, which checks is_admin() again in SQL.
export default function AdminFeedbackPage() {
	return (
		<div className="max-w-7xl mx-auto px-6 lg:px-8 py-8 space-y-8">
			<div>
				<h2 className="text-2xl font-semibold text-foreground">Feedback</h2>
				<p className="text-sm text-muted-foreground">
					What owners sent from the feedback form, newest first, with the
					campaign that first brought each account.
				</p>
			</div>
			<OwnerFeedbackList />
		</div>
	);
}
