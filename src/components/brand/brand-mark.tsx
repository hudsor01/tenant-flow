/**
 * The TenantFlow mark: three strokes that make a T and an F, the middle one
 * highlighted. One color (`currentColor`), for use on a solid tile. The icon
 * files in `public/` are the same drawing. Decorative: name the link or tile
 * it sits in.
 */
export function BrandMark({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 221 188"
			fill="currentColor"
			aria-hidden="true"
			className={className}
		>
			<path d="M13 0H221L208 54H0Z" />
			<path d="M63 67H181L168 121H50Z" fillOpacity={0.65} />
			<path d="M47 134H107L94 188H34Z" />
		</svg>
	);
}
