import type { ReactNode } from "react";
import { ClickTracker } from "#components/analytics/click-tracker";
import Footer from "#components/layout/footer";
import { Navbar } from "#components/layout/navbar";
import { TrialSignupProvider } from "#components/pricing/trial-signup";
import { GridPattern } from "#components/ui/grid-pattern";
import { cn } from "#lib/utils";

interface PageLayoutProps {
	children: ReactNode;
	/** Show the marketing navbar. Default: true */
	showNavbar?: boolean;
	/** Show the marketing footer. Default: true */
	showFooter?: boolean;
	/** Show the grid pattern background. Default: true */
	showGridPattern?: boolean;
	/** Additional classes for the main content area */
	containerClass?: string;
	/** Additional classes for the root wrapper */
	className?: string;
}

/**
 * Marketing Page Layout
 *
 * Provides consistent structure for all marketing pages:
 * - GridPattern background
 * - Navbar with page-offset-navbar spacing
 * - Footer
 * - The sign-up form that every "Start free" on the page opens, unless the page
 *   holds one of its own
 *
 * Usage:
 * ```tsx
 * <PageLayout>
 *   <section className="section-spacing">...</section>
 * </PageLayout>
 * ```
 */
export function PageLayout({
	children,
	showNavbar = true,
	showFooter = true,
	showGridPattern = true,
	containerClass,
	className,
}: PageLayoutProps) {
	return (
		<TrialSignupProvider onDemand>
			<div className={cn("relative min-h-screen flex flex-col", className)}>
				{showGridPattern && (
					<GridPattern
						patternId="page-layout-grid"
						className="fixed inset-0 -z-10"
					/>
				)}
				{showNavbar && <Navbar />}
				<main
					id="main-content"
					className={cn(
						"flex-1",
						showNavbar && "page-offset-navbar",
						containerClass,
					)}
				>
					{children}
				</main>
				{showFooter && <Footer />}
				<ClickTracker />
			</div>
		</TrialSignupProvider>
	);
}

export default PageLayout;
