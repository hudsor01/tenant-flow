import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Bank Import",
	"Save the transactions in a file from your bank, and match deposits to rent.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
