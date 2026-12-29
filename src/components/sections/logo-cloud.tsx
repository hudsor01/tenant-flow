import { BlurFade } from "#components/ui/blur-fade";
import { cn } from "#lib/utils";

interface LogoCloudProps {
	className?: string;
	title?: string;
}

/**
 * Logo cloud showing the technology stack.
 * SVG logos render at native color at 90% opacity.
 */
export function LogoCloud({
	className,
	title = "Built on infrastructure trusted at scale",
}: LogoCloudProps) {
	const stack = [
		{ name: "Stripe", height: "h-10", logo: StripeLogo },
		{ name: "Supabase", height: "h-10", logo: SupabaseWordmark },
		{ name: "Vercel", height: "h-8", logo: VercelWordmark },
		{ name: "Resend", height: "h-6", logo: ResendLogo },
	];

	return (
		<section className={cn("border-t border-border/40 py-12", className)}>
			<div className="max-w-7xl mx-auto px-6 lg:px-8">
				<BlurFade delay={0.1}>
					<div className="text-center mb-6">
						<p className="typography-small text-muted-foreground uppercase tracking-wider">
							{title}
						</p>
					</div>

					<div className="grid grid-cols-2 sm:grid-cols-4 place-items-center gap-x-8 gap-y-10">
						{stack.map((item, index) => (
							<BlurFade key={item.name} delay={0.1 + index * 0.05}>
								<div className="relative flex flex-col items-center gap-2">
									{/* One 40px row; each logo's own height evens out the padding
									    in its artwork, so the names read at one size. */}
									<div className="h-10 flex items-center justify-center opacity-90">
										<item.logo
											className={cn(item.height, "w-auto")}
											label={item.name}
										/>
									</div>
								</div>
							</BlurFade>
						))}
					</div>
				</BlurFade>
			</div>
		</section>
	);
}

// SVG Logo Components. Each wordmark is the only thing that names its vendor,
// so the svg is an image with the vendor's name (WCAG 1.1.1); role="img" also
// keeps a wordmark's own <text> from being read a second time.
interface LogoProps {
	className?: string;
	label: string;
}

function StripeLogo({ className, label }: LogoProps) {
	return (
		<svg
			role="img"
			aria-label={label}
			className={className}
			viewBox="0 0 60 25"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>{label}</title>
			<path
				fillRule="evenodd"
				clipRule="evenodd"
				d="M59.64 12.67c0-4.02-1.95-7.2-5.68-7.2-3.75 0-6.02 3.18-6.02 7.16 0 4.73 2.68 7.12 6.52 7.12 1.87 0 3.29-.42 4.36-1.02v-3.14c-1.07.54-2.3.87-3.86.87-1.53 0-2.89-.54-3.06-2.4h7.7c0-.21.04-1.03.04-1.39zm-7.78-1.5c0-1.78 1.09-2.52 2.08-2.52.97 0 1.99.74 1.99 2.52h-4.07zM41.07 5.47c-1.55 0-2.55.73-3.1 1.23l-.21-.98h-3.43v18.53l3.9-.83.01-4.5c.57.41 1.4 1 2.78 1 2.81 0 5.37-2.26 5.37-7.24-.01-4.55-2.61-7.21-5.32-7.21zm-.94 11.1c-.92 0-1.47-.33-1.85-.74l-.01-5.83c.4-.45.97-.77 1.86-.77 1.42 0 2.41 1.6 2.41 3.66 0 2.1-.97 3.68-2.41 3.68zM27.57 4.4l3.92-.84V.44l-3.92.83V4.4zM27.57 5.72h3.92v13.62h-3.92V5.72zM23.24 6.97l-.25-1.25h-3.37v13.62h3.9v-9.24c.92-1.2 2.48-1 2.97-.82V5.72c-.51-.19-2.36-.54-3.25 1.25zM15.3 1.85l-3.81.81-.01 12.47c0 2.3 1.73 4 4.03 4 1.28 0 2.21-.23 2.73-.51v-3.17c-.5.2-2.97.91-2.97-1.38V8.99h2.97V5.72H15.27l.03-3.87zM4.14 9.89c0-.62.51-.85 1.36-.85 1.22 0 2.76.37 3.98 1.03V6.37c-1.33-.53-2.65-.74-3.98-.74C2.19 5.63 0 7.33 0 10.1c0 4.33 5.96 3.64 5.96 5.51 0 .73-.64.97-1.53.97-1.32 0-3.02-.55-4.36-1.28v3.73c1.48.64 2.99.91 4.36.91 3.39 0 5.72-1.68 5.72-4.48-.01-4.67-5.99-3.84-5.99-5.57z"
				fill="#635BFF"
			/>
		</svg>
	);
}

function SupabaseWordmark({ className, label }: LogoProps) {
	return (
		<svg
			role="img"
			aria-label={label}
			className={className}
			viewBox="0 0 385 113"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>{label}</title>
			<path
				d="M63.7076 110.284C60.8481 113.885 55.0502 111.912 54.9813 107.314L53.9738 40.0627L99.1935 40.0627C107.384 40.0627 111.952 49.5228 106.859 55.9374L63.7076 110.284Z"
				fill="url(#paint0_linear_wm)"
			/>
			<path
				d="M63.7076 110.284C60.8481 113.885 55.0502 111.912 54.9813 107.314L53.9738 40.0627L99.1935 40.0627C107.384 40.0627 111.952 49.5228 106.859 55.9374L63.7076 110.284Z"
				fill="url(#paint1_linear_wm)"
				fillOpacity="0.2"
			/>
			<path
				d="M45.317 2.07103C48.1765 -1.53037 53.9745 0.442937 54.0434 5.041L54.4849 72.2922H9.83113C1.64038 72.2922 -2.92775 62.8321 2.16512 56.4175L45.317 2.07103Z"
				fill="#3ECF8E"
			/>
			<text
				x="120"
				y="78"
				fontFamily="system-ui, -apple-system, sans-serif"
				fontSize="60"
				fontWeight="600"
				letterSpacing="-1"
				fill="#3ECF8E"
			>
				Supabase
			</text>
			<defs>
				<linearGradient
					id="paint0_linear_wm"
					x1="53.9738"
					y1="54.974"
					x2="94.1635"
					y2="71.8295"
					gradientUnits="userSpaceOnUse"
				>
					<stop stopColor="#249361" />
					<stop offset="1" stopColor="#3ECF8E" />
				</linearGradient>
				<linearGradient
					id="paint1_linear_wm"
					x1="36.1558"
					y1="30.578"
					x2="54.4844"
					y2="65.0806"
					gradientUnits="userSpaceOnUse"
				>
					<stop />
					<stop offset="1" stopOpacity="0" />
				</linearGradient>
			</defs>
		</svg>
	);
}

function VercelWordmark({ className, label }: LogoProps) {
	return (
		<svg
			role="img"
			aria-label={label}
			className={className}
			viewBox="0 0 238 65"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M37.5274 0L75.0548 65H0L37.5274 0Z" fill="currentColor" />
			<text
				x="90"
				y="52"
				fontFamily="system-ui, -apple-system, sans-serif"
				fontSize="52"
				fontWeight="700"
				letterSpacing="-1"
				fill="currentColor"
			>
				Vercel
			</text>
		</svg>
	);
}

/** Resend's own wordmark file (resend.com/brand); black on light, white on dark. */
function ResendLogo({ className, label }: LogoProps) {
	return (
		<svg
			role="img"
			aria-label={label}
			className={className}
			viewBox="0 0 1978 420"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>{label}</title>
			<path
				d="M543.803 118.321C633.178 118.321 698.215 180.419 693.6 293.286H475.948C484.076 324.654 505.791 351.608 549.257 351.608C573.594 351.608 595.833 344.895 612.617 323.916H687.726L686.467 330.629C673.459 388.112 608.001 420 549.257 420C456.106 420 393.585 357.062 393.585 269.37C393.585 181.678 456.106 118.321 543.803 118.321ZM1173.62 118.321C1263.42 118.321 1328.04 180.419 1323.84 293.286H1106.13C1114.16 324.654 1135.72 351.608 1179.5 351.608C1203.84 351.608 1226.07 344.895 1242.44 323.916H1317.97L1316.71 330.629C1303.7 388.111 1238.24 420 1179.5 420C1086.35 420 1023.83 357.063 1023.83 269.37C1023.83 181.678 1086.35 118.321 1173.62 118.321ZM1978 411.609H1896.6L1900.79 370.91C1889.46 395.246 1852.96 419.162 1807.22 419.162C1731.69 419.162 1670.43 361.26 1670.43 269.791C1670.43 178.322 1730.85 120.42 1807.22 120.42C1848.76 120.42 1874.36 133.847 1897.02 156.924V0H1978V411.609ZM853.47 116.644C919.767 116.644 978.091 140.559 994.875 199.301L996.554 205.595H913.892C896.268 183.777 872.771 180.839 853.47 180.839C835.427 180.839 806.894 185.455 806.894 203.077C806.894 219.441 825.776 224.895 842.141 226.993L889.975 232.028C965.922 238.742 999.491 268.532 999.491 326.854C999.491 393.986 932.774 419.161 866.896 419.161C801.019 419.161 732.624 389.79 719.616 330.21L718.357 323.916H803.117C814.866 357.483 868.994 354.965 866.896 354.965C898.786 354.965 918.508 345.315 918.508 329.79C918.508 319.72 915.15 307.972 882.422 303.776L832.489 298.741C766.612 294.126 726.75 259.3 726.75 207.272C726.75 143.496 787.173 116.644 853.47 116.644ZM251.761 0C331.485 0 378.9 47.4126 378.9 110.35C378.9 173.287 331.485 220.7 251.761 220.7H211.479L411.629 411.609H270.224L117.908 266.854C106.999 256.784 101.963 245.036 101.963 234.966C101.963 220.7 112.034 208.113 131.335 202.658L209.801 181.679C239.592 173.707 260.153 150.63 260.153 120.42C260.153 83.4968 229.941 62.0977 192.597 62.0977H0V0H251.761ZM1520.63 118.74C1591.97 118.74 1641.9 170.768 1641.9 245.034V411.608H1560.5V258.88C1560.5 216.922 1538.26 191.747 1498.81 191.747C1459.37 191.747 1433.78 217.761 1433.78 258.88V411.608H1354.05V124.614H1435.04L1431.26 170.349C1443.01 147.272 1479.51 118.74 1520.63 118.74ZM1826.52 191.749C1777.43 191.749 1751.42 228.252 1751.42 269.791C1751.42 314.266 1780.79 348.252 1826.52 348.252C1870.58 348.252 1899.11 313.847 1899.11 269.791C1899.11 225.735 1871.42 191.749 1826.52 191.749ZM543.803 183.355C504.138 183.355 481.475 207.041 474.442 238.74H611.728C610.893 235.09 609.818 231.188 608.421 226.992C598.35 198.461 574.853 183.356 543.803 183.355ZM1173.62 183.355C1134.3 183.356 1111.7 207.041 1104.68 238.74H1241.97C1241.13 235.09 1240.06 231.188 1238.66 226.992C1228.59 198.461 1205.09 183.355 1173.62 183.355Z"
				className="fill-black dark:fill-white"
			/>
		</svg>
	);
}

export default LogoCloud;
