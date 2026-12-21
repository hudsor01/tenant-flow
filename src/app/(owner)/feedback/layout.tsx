import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Share feedback",
	"Tell us what works in TenantFlow and what doesn't.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
