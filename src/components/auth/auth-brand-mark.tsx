import { BrandMark } from "#components/brand/brand-mark";
import { cn } from "#lib/utils";

/**
 * The brand icon on the account pages (confirm email, reset password), on the
 * same tile as the app sidebar's. Decorative: the pages name TenantFlow in
 * text.
 */
export function AuthBrandMark({ size }: { size: "panel" | "inline" }) {
	const panel = size === "panel";
	return (
		<span
			data-slot="auth-brand-mark"
			className={cn(
				"flex shrink-0 items-center justify-center bg-primary text-primary-foreground",
				panel ? "mx-auto mb-8 size-16 rounded-2xl" : "size-10 rounded-xl",
			)}
		>
			<BrandMark className={panel ? "w-10" : "w-6"} />
		</span>
	);
}
