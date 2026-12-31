import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Import a Spreadsheet",
	"Bring in your properties, units, tenants and leases from one spreadsheet.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
