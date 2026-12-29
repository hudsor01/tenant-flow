"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

import { ErrorPage } from "#components/shared/error-page";
import { NotFoundPage } from "#components/shared/not-found-page";
import { isPostgrestNotFound } from "#lib/postgrest-error-handler";

/**
 * Error boundary for owner dashboard routes
 * IMPORTANT: This error component is rendered INSIDE the owner layout which already has
 * sidebar and header. Do NOT duplicate layout components here.
 *
 * A page that suspends on a record that does not exist (a deleted or mistyped
 * id) lands here with PostgREST's "no row" error: an ordinary not-found page,
 * and nothing to report.
 */
export default function DashboardError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const notFound = isPostgrestNotFound(error);

	useEffect(() => {
		if (notFound) return;
		Sentry.captureException(error, {
			tags: { boundary: "owner-dashboard-error" },
			extra: { digest: error.digest },
		});
	}, [error, notFound]);

	if (notFound) return <NotFoundPage />;

	return (
		<ErrorPage error={error} resetAction={reset} dashboardHref="/dashboard" />
	);
}
