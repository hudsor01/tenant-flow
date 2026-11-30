import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata("Edit Property");

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
