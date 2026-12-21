import Image from "next/image";
import { cn } from "#lib/utils";

/**
 * The site's mark on the account pages (confirm email, reset password), the
 * file the navbar draws. Decorative: the pages name TenantFlow in text. The
 * mark's navy needs a light ground, so dark mode gives it a light tile, as
 * the navbar does.
 */
export function AuthBrandMark({ size }: { size: "panel" | "inline" }) {
	const panel = size === "panel";
	return (
		<span
			className={cn(
				"flex items-center justify-center dark:bg-foreground",
				panel ? "mx-auto mb-8 size-16 rounded-2xl" : "size-10 rounded-xl",
			)}
		>
			<Image
				src="/brand/tenantflow-mark.png"
				alt=""
				width={panel ? 56 : 32}
				height={panel ? 49 : 28}
				className={cn("h-auto", panel ? "w-14" : "w-8")}
			/>
		</span>
	);
}
