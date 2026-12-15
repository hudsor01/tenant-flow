import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Rent Roll",
	"What each unit's tenant owes for the month, from your rent ledger.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
