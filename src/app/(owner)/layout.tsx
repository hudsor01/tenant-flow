export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";
import { AccountProviders } from "#components/account-providers";
import ModalLayout from "#components/layout/modal-layout";
import { OwnerDashboardLayout } from "./owner-dashboard-layout";

// Auth-walled. Block search engines from indexing dashboard pages even
// if they bypass robots.txt or follow internal links.
//
// Session 14 (PR #727) removed the previous
// `openGraph.title.template` / `twitter.title.template` from this
// layout. Those local templates caused PR #726's helper-baked suffix
// to be applied twice on direct children of (owner) (parent template
// applied to the already-suffixed child string → "X | TenantFlow |
// TenantFlow"). With them gone, the helper's plain-string output is
// what users see in shared-link previews.
//
// The ROOT app/layout (generateSiteMetadata) still has
// `title.template = "%s | TenantFlow"` for the document <title> tag,
// which is used by /pricing, /blog, /compare/*, etc. — every owner
// route uses ownerPageMetadata, which writes `title.absolute` to opt
// out of that root template (the suffix is already baked in). A plain
// `metadata: { title: "..." }` below a layout that already wrote
// `title.absolute` gets no template at all, so
// src/app/__tests__/owner-page-titles.test.ts rejects plain titles and
// requires every owner page to reach an ownerPageMetadata call.
//
// The `"TenantFlow Dashboard"` strings below are share-preview
// fallbacks only; the document title always comes from a route.
export const metadata: Metadata = {
	robots: { index: false, follow: false },
	openGraph: {
		title: "TenantFlow Dashboard",
		description: "Authenticated TenantFlow app — landlord dashboard.",
		images: [],
	},
	twitter: {
		card: "summary",
		title: "TenantFlow Dashboard",
		description: "Authenticated TenantFlow app — landlord dashboard.",
	},
};

/**
 * Owner Dashboard Layout (Next.js 16 Pattern)
 *
 * Auth Strategy:
 * - Proxy enforces auth and role validation
 * - This layout only renders UI components
 * - No auth checks needed (proxy guarantees OWNER role)
 *
 * Modal Support:
 * - Enables intercepting routes for modal-based navigation across all owner routes
 * - Child routes (properties, tenants, leases, etc.) inherit this modal capability
 * - No need for individual layout files in child routes
 */
export default function OwnerLayout({
	children,
	modal,
}: {
	children: ReactNode;
	modal?: ReactNode;
}) {
	// NuqsAdapter is scoped here (not the root layout) so it does not force
	// static marketing/auth pages to client-defer their content. The (owner)
	// segment is already `force-dynamic`, so useSearchParams() renders
	// server-side here with no CSR bailout. Covers the dashboard data tables,
	// document vault, preset menu, and property image lightbox.
	return (
		<AccountProviders>
			<NuqsAdapter>
				<OwnerDashboardLayout>
					<ModalLayout modal={modal}>{children}</ModalLayout>
				</OwnerDashboardLayout>
			</NuqsAdapter>
		</AccountProviders>
	);
}
