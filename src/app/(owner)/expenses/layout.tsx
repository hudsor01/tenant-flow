import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Expenses",
	"Every cost you record for your rentals, by property and category.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
