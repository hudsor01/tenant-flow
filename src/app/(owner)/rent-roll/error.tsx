"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

import { ErrorPage } from "#components/shared/error-page";

/**
 * Error boundary for the Rent Roll page. It renders inside the owner layout,
 * which already has the sidebar and header: do not duplicate them here.
 */
export default function RentRollError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		Sentry.captureException(error, {
			tags: { boundary: "rent-roll-error" },
			extra: { digest: error.digest },
		});
	}, [error]);

	return (
		<ErrorPage error={error} resetAction={reset} dashboardHref="/dashboard" />
	);
}
