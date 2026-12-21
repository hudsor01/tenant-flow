import { BrandMark } from "#components/brand/brand-mark";
import { cn } from "#lib/utils";

const SIZES = {
	/** Over the photo panel. */
	panel: { tile: "mx-auto mb-8 size-16 rounded-2xl", mark: "w-10" },
	/** Above the sign-in form. */
	form: { tile: "mx-auto size-14 rounded-xl", mark: "w-9" },
	/** Beside the name. */
	inline: { tile: "size-10 rounded-xl", mark: "w-6" },
} as const;

/**
 * The brand icon on the account pages (sign in, confirm email, reset
 * password), on the same tile as the app sidebar's. Decorative: the page
 * title names TenantFlow, and so does the text beside the inline size. Print
 * drops the tile's blue, so the icon goes black there.
 */
export function AuthBrandMark({ size }: { size: keyof typeof SIZES }) {
	return (
		<span
			data-slot="auth-brand-mark"
			className={cn(
				"flex shrink-0 items-center justify-center bg-brand text-white print:text-black",
				SIZES[size].tile,
			)}
		>
			<BrandMark className={SIZES[size].mark} />
		</span>
	);
}
