/**
 * The owner feedback page (pre-campaign fix list P0-5): three short questions
 * and an optional rating, sent to the TenantFlow team. The trial emails link
 * here.
 *
 * The (owner) route group renders no gate, so `/feedback` is private only
 * through PRIVATE_ROUTE_PREFIXES: a signed-out visitor from an email is sent
 * to /login?redirect=/feedback and lands here after signing in.
 */

import { FeedbackForm } from "#components/feedback/feedback-form";
import { Card, CardContent } from "#components/ui/card";

export default function FeedbackPage() {
	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<div className="max-w-2xl">
				<div className="mb-6">
					<h1 className="typography-h1">Share feedback</h1>
					<p className="mb-0 mt-1 text-sm text-muted-foreground">
						Tell us what works and what doesn't. Answer as many of these as you
						like.
					</p>
				</div>
				<Card>
					<CardContent>
						<FeedbackForm />
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
