"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

import { ErrorPage } from "#components/shared/error-page";

/**
 * Error boundary for the Bank Import page. It renders inside the owner layout,
 * which already has the sidebar and header: do not duplicate them here.
 */
export default function BankImportError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		Sentry.captureException(error, {
			tags: { boundary: "bank-import-error" },
			extra: { digest: error.digest },
		});
	}, [error]);

	return (
		<ErrorPage error={error} resetAction={reset} dashboardHref="/dashboard" />
	);
}
