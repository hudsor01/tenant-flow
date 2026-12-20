import * as Sentry from "@sentry/nextjs";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { MetaPixel } from "#components/analytics/meta-pixel";
import { UtmCapture } from "#components/analytics/utm-capture";

import { ErrorBoundary } from "#components/error-boundary/error-boundary";
import { Providers } from "#components/providers";
import SeoJsonLd from "#components/seo/seo-json-ld";
import RegisterServiceWorker from "#components/sw/register-sw";
import { Toaster } from "#components/ui/sonner";
import { geistMono, roboto } from "#lib/fonts";
import { generateSiteMetadata } from "#lib/generate-metadata";

import "./globals.css";

// `themeColor` and `msapplication-TileColor` are HTML meta attribute
// values, not CSS — Tailwind tokens / CSS custom properties don't apply.
// The previous `var(--color-info)` rendered as a literal string and was
// silently ignored by browsers. #0064ef is the light-theme `--primary`
// (oklch(0.54 0.23 257) in globals.css) as the browser paints it.
/** The owner shell's sticky header (h-14, 56px) plus a 16px gap. */
const TOAST_TOP_OFFSET_PX = 72;

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	colorScheme: "light dark",
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#0064ef" },
		{ media: "(prefers-color-scheme: dark)", color: "#1e3a8a" },
	],
};

export async function generateMetadata(): Promise<Metadata> {
	const metadata = await generateSiteMetadata();
	return {
		...metadata,
		other: {
			...metadata.other,
			// Inject Sentry trace headers as meta tags for distributed tracing
			// Allows the browser SDK to continue the SSR trace on the client
			...(Object.fromEntries(
				Object.entries(Sentry.getTraceData()).filter(
					([, v]) => v !== undefined,
				),
			) as Record<string, string>),
		},
	};
}

export default async function RootLayout({
	children,
}: {
	children: ReactNode;
}) {
	// `globals.css` sets `scroll-behavior: smooth` on html. Next 16 turns it
	// off during a route change only when `data-scroll-behavior="smooth"` is
	// present; without it the scroll to the top of a new page animated, Next
	// read the page as still off-screen and scrolled it under the sticky
	// header, or it stayed at the list's offset (QA 2026-11-29 F6).
	return (
		<html
			lang="en"
			data-scroll-behavior="smooth"
			className={`${roboto.variable} ${geistMono.variable}`}
			suppressHydrationWarning
		>
			<head>
				{/* viewport + theme-color + color-scheme are emitted by the
				    Viewport API export above (not raw <meta> tags) so they
				    can be route-overridden via Next.js metadata API. */}
				<meta name="mobile-web-app-capable" content="yes" />
				<meta name="apple-mobile-web-app-capable" content="yes" />
				<meta name="apple-mobile-web-app-status-bar-style" content="default" />
				<meta name="apple-mobile-web-app-title" content="TenantFlow" />
				<meta name="application-name" content="TenantFlow" />
				<meta name="msapplication-TileColor" content="#0064ef" />
				{/* Meta Business domain verification for tenantflow.app (the
				    Hudson Digital Solutions portfolio). Meta reads it from the
				    server-rendered home page head and can re-check it, so keep
				    it while the domain stays verified there. */}
				<meta
					name="facebook-domain-verification"
					content="t80dukh4msc6jhdavabhex5lleye68"
				/>
				{/* Blog discovery: every RSS-aware reader (Feedly, NetNewsWire,
				    Slack/Discord bots, AI crawlers fetching fresh content) checks
				    for this <link>. Cheap to ship and there's a real ecosystem
				    on the receiving side. */}
				<link
					rel="alternate"
					type="application/rss+xml"
					title="TenantFlow Blog"
					href="/feed.xml"
				/>
				<SeoJsonLd />
			</head>
			<body className="font-sans antialiased">
				{/* Skip-to-content for keyboard and screen-reader users. The
				    target id="main-content" is set on <main> in PageLayout, the
				    dashboard app-shell, the login + auth layouts, the admin
				    route-group layout, and the /sign/[token] page. CLAUDE.md
				    mandates this link. */}
				<a
					href="#main-content"
					className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-md focus:outline-none focus:ring-[3px] focus:ring-ring"
				>
					Skip to main content
				</a>
				<Providers>
					<div className="min-h-screen bg-background text-foreground flex flex-col">
						<ErrorBoundary>{children} </ErrorBoundary>
						{/* Register service worker silently for performance/offline */}
						<RegisterServiceWorker />
						<UtmCapture />
						{/* Meta's pixel, on the public pages only (P0-1). */}
						<MetaPixel />
						{/* Toasts start below the owner shell's 56px sticky header (16px
						    under it): at Sonner's 24px offset they sat over the bell and the
						    avatar, and a toast pauses while the pointer is over it
						    (QA 2026-11-28 E-03 / L-18). */}
						<Toaster
							position="top-right"
							richColors
							closeButton
							offset={{ top: TOAST_TOP_OFFSET_PX }}
							mobileOffset={{ top: TOAST_TOP_OFFSET_PX }}
						/>
					</div>
				</Providers>
				{process.env.NODE_ENV === "production" && (
					<>
						<Analytics />
						<SpeedInsights />
					</>
				)}
			</body>
		</html>
	);
}
