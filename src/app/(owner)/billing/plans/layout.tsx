import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Subscription Plans",
	"Compare TenantFlow plans and upgrade or downgrade your subscription.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
