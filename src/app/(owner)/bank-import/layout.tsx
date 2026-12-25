import type { ReactNode } from "react";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Bank Import",
	"Read a statement file from your bank.",
);

export default function Layout({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
