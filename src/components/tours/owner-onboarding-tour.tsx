"use client";

import { useEffect, useState } from "react";
import { getSidebarTourTarget } from "#components/tours/sidebar-tour-target";
import { useSidebar } from "#components/ui/sidebar";
import {
	Tour,
	TourArrow,
	TourClose,
	TourDescription,
	TourFooter,
	TourHeader,
	TourNext,
	TourPortal,
	TourPrev,
	TourSkip,
	TourSpotlight,
	TourStep,
	TourStepCounter,
	TourTitle,
} from "#components/ui/tour";
import {
	getTourProgress,
	type TourKey,
	updateTourProgress,
} from "#hooks/api/use-tour-progress";
import { createLogger } from "#lib/frontend-logger";

const TOUR_KEY: TourKey = "owner-onboarding";
const TOUR_AUTO_START_DELAY_MS = 1000;

/** The block whose render means every step has its target (the trends row). */
const TOUR_READY_SELECTOR = "[data-tour='trends-section']";

/** An open dialog: the setup wizard, whose property step fills the dashboard. */
const OPEN_DIALOG_SELECTOR = "[data-slot='dialog-content']";

const logger = createLogger({ component: "OwnerOnboardingTour" });

interface OwnerOnboardingTourProps {
	/** Force show the tour even if previously completed */
	forceShow?: boolean;
}

export function OwnerOnboardingTour({
	forceShow = false,
}: OwnerOnboardingTourProps) {
	const [mounted, setMounted] = useState(false);
	const [open, setOpen] = useState(false);
	const [isMobile, setIsMobile] = useState(false);
	// Step 5 follows the sidebar, not the width flag above: the rail is only
	// on-screen when docked and expanded (D-39, ledger S7).
	const { isMobile: isSheetSidebar, state: sidebarState } = useSidebar();
	const navStep = getSidebarTourTarget({
		isMobile: isSheetSidebar,
		state: sidebarState,
	});

	// Track client-side mount to prevent hydration mismatch
	useEffect(() => {
		setMounted(true);
	}, []);

	// Detect mobile viewport
	useEffect(() => {
		if (!mounted) return undefined;

		const checkMobile = () => {
			setIsMobile(window.innerWidth < 768);
		};

		checkMobile();
		window.addEventListener("resize", checkMobile);
		return () => window.removeEventListener("resize", checkMobile);
	}, [mounted]);

	// Check if tour has been completed before
	useEffect(() => {
		if (!mounted) return undefined;

		let isActive = true;
		let timer: ReturnType<typeof setTimeout> | null = null;

		const loadProgress = async () => {
			try {
				const progress = await getTourProgress(TOUR_KEY);
				if (!isActive) return;

				const isCompleted =
					progress.status === "completed" || progress.status === "skipped";

				if (!isCompleted || forceShow) {
					// Wait for first step target to appear in DOM before opening tour
					// This prevents the spotlight from blocking UI when dashboard is still loading
					// Dashboard may take 5-10 seconds to load, so retry for up to 15 seconds
					const waitForTarget = (retriesLeft: number) => {
						if (!isActive) return;
						// The populated dashboard's trends row: every step's target
						// exists once it renders. The empty dashboard (the setup
						// checklist) and the loading skeleton have none of them, so
						// the tour waits for the owner's first data rather than
						// pointing at blocks that are not there (dashboard audit
						// 2026-12-12).
						// It also waits for the page's load: a reload restores the
						// page's scroll at load, and a restore after the tour opened
						// would move its first step's target (which the tour scrolls
						// into view as it opens) back off screen (66.5 review cycle 5).
						// It never opens over a dialog: the setup wizard's first saved
						// step fills the dashboard behind it, and the tour would cover
						// the steps still to do. Waiting on one uses up no retry.
						if (document.querySelector(OPEN_DIALOG_SELECTOR)) {
							timer = setTimeout(() => waitForTarget(retriesLeft), 500);
							return;
						}
						const firstTarget = document.querySelector(TOUR_READY_SELECTOR);
						if (firstTarget && document.readyState === "complete") {
							timer = setTimeout(() => {
								if (!isActive) return;
								if (document.querySelector(OPEN_DIALOG_SELECTOR)) {
									waitForTarget(retriesLeft);
								} else {
									setOpen(true);
								}
							}, TOUR_AUTO_START_DELAY_MS);
						} else if (retriesLeft > 0) {
							// Retry after 500ms, up to 30 times (15s total) to handle slow dashboard loads
							setTimeout(() => waitForTarget(retriesLeft - 1), 500);
						} else {
							logger.debug(
								"Tour skipped: first step target or page load not ready after retries",
							);
						}
					};
					waitForTarget(30);
				}
			} catch (error) {
				logger.error("Failed to load tour progress", { error });
				if (!isActive) return;
				// Only show tour if explicitly forced - don't show on API failure
				// This prevents broken tours from blocking the UI
				if (forceShow) {
					timer = setTimeout(() => setOpen(true), TOUR_AUTO_START_DELAY_MS);
				}
			}
		};

		void loadProgress();

		return () => {
			isActive = false;
			if (timer) clearTimeout(timer);
		};
	}, [forceShow, mounted]);

	const handleComplete = () => {
		void Promise.resolve(
			updateTourProgress(TOUR_KEY, { status: "completed" }),
		).catch((error) => {
			logger.error("Failed to persist tour completion", { error });
		});
		setOpen(false);
	};

	const handleSkip = () => {
		void Promise.resolve(
			updateTourProgress(TOUR_KEY, { status: "skipped" }),
		).catch((error) => {
			logger.error("Failed to persist tour skip", { error });
		});
		setOpen(false);
	};

	useEffect(() => {
		if (!open) return;

		void Promise.resolve(
			updateTourProgress(TOUR_KEY, { status: "in_progress" }),
		).catch((error) => {
			logger.error("Failed to mark tour in progress", { error });
		});
	}, [open]);

	// Don't render until mounted on client to prevent hydration mismatch
	if (!mounted) return null;

	return (
		<Tour
			open={open}
			onOpenChange={setOpen}
			onComplete={handleComplete}
			onSkip={handleSkip}
			onValueChange={(step) => {
				if (!open) return;
				void Promise.resolve(
					updateTourProgress(TOUR_KEY, {
						status: "in_progress",
						current_step: step,
					}),
				).catch((error) => {
					logger.error("Failed to persist tour step", { error });
				});
			}}
			stepFooter={
				<TourFooter className="w-full items-center sm:justify-between">
					<TourStepCounter />
					<div className="flex gap-2">
						<TourSkip variant="ghost" size="sm">
							Skip tour
						</TourSkip>
						<TourPrev size="sm" />
						<TourNext size="sm" />
					</div>
				</TourFooter>
			}
		>
			<TourPortal>
				<TourSpotlight />

				{/* Step 1: Welcome / Dashboard Stats */}
				<TourStep target="[data-testid='dashboard-stats']" side="bottom">
					<TourClose />
					<TourArrow />
					<TourHeader>
						<TourTitle>Welcome to TenantFlow</TourTitle>
						<TourDescription className={isMobile ? "text-sm" : ""}>
							{isMobile
								? "View your portfolio overview: scheduled rent, occupancy, open maintenance and collection rate."
								: "Your property management dashboard gives you a complete overview of your portfolio. See scheduled rent, occupancy, open maintenance and your collection rate at a glance; scheduled rent, occupancy and open maintenance each compare against 30 days ago."}
						</TourDescription>
					</TourHeader>
				</TourStep>

				{/* Step 2: Trends Section */}
				<TourStep
					target="[data-tour='trends-section']"
					side={isMobile ? "bottom" : "top"}
				>
					<TourClose />
					<TourArrow />
					<TourHeader>
						<TourTitle>Track Your Performance</TourTitle>
						<TourDescription className={isMobile ? "text-sm" : ""}>
							{isMobile
								? "Follow scheduled rent over time and see today's occupancy."
								: "Follow your scheduled rent over the last 30 days or 6 months, and see how many of your units are occupied today."}
						</TourDescription>
					</TourHeader>
				</TourStep>

				{/* Step 3: Needs attention. Its wider copy runs from 768px, where
				    the dock (lg, 1024px) may not be on screen, so it names the
				    search shortcut, which works at every width, in both its
				    keys (the handler takes Ctrl or ⌘). */}
				<TourStep
					target="[data-tour='needs-attention']"
					side={isMobile ? "bottom" : "top"}
				>
					<TourClose />
					<TourArrow />
					<TourHeader>
						<TourTitle>Needs Attention</TourTitle>
						<TourDescription className={isMobile ? "text-sm" : ""}>
							{isMobile
								? "Vacant units, open requests and leases ending soon, each a link to its list."
								: "Vacant units, open maintenance requests and leases ending within 60 days, each a link to the list that holds them. Press Ctrl+K (⌘K on a Mac) to search your properties, tenants and pages."}
						</TourDescription>
					</TourHeader>
				</TourStep>

				{/* Step 4: Portfolio (it targeted a 'charts-section' no element
				    carried until the 2026-12-12 audit, so the step had nothing
				    to point at) */}
				<TourStep
					target="[data-tour='portfolio-section']"
					side={isMobile ? "bottom" : "top"}
				>
					<TourClose />
					<TourArrow />
					<TourHeader>
						<TourTitle>Your Portfolio</TourTitle>
						<TourDescription className={isMobile ? "text-sm" : ""}>
							{isMobile
								? "Each property's occupancy, rent and open requests."
								: "Each property's occupancy, scheduled rent and open maintenance. Search, filter, switch to the grid, or save a view as a preset."}
						</TourDescription>
					</TourHeader>
				</TourStep>

				{/* Step 5: Sidebar Navigation */}
				<TourStep target={navStep.target} side={navStep.side}>
					<TourClose />
					<TourArrow />
					<TourHeader>
						<TourTitle>Navigate Your Portal</TourTitle>
						<TourDescription className={isMobile ? "text-sm" : ""}>
							{navStep.anchor === "trigger"
								? "Access Properties, Tenants, Leases, and more from the menu."
								: "Use the sidebar to access Properties, Tenants, Leases, Maintenance, Documents, Analytics, and Reports. You're all set to manage your properties!"}
						</TourDescription>
					</TourHeader>
				</TourStep>
			</TourPortal>
		</Tour>
	);
}
