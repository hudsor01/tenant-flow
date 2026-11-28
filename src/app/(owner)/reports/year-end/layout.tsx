import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata("Year-End Reports");

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
