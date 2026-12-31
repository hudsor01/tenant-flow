"use client";

import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useOpenTrialSignup } from "#components/pricing/open-trial-signup";
import { Button } from "#components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
} from "#components/ui/sheet";
import { ctaTrackAttributes } from "#lib/analytics/cta-attributes";
import { isActiveLink, navAriaCurrent } from "#lib/is-active-link";
import { cn } from "#lib/utils";
import type { NavItem } from "./types";

interface NavbarMobileMenuProps {
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	onClose: () => void;
	navItems: readonly NavItem[];
	pathname: string;
	ctaText: string;
	ctaHref: string;
	isAuthenticated: boolean;
}

export function NavbarMobileMenu({
	isOpen,
	onOpenChange,
	onClose,
	navItems,
	pathname,
	ctaText,
	ctaHref,
	isAuthenticated,
}: NavbarMobileMenuProps) {
	const openTrialSignup = useOpenTrialSignup();
	const [openDropdown, setOpenDropdown] = useState<string | null>(null);

	const handleDropdownToggle = (itemName: string) => {
		setOpenDropdown(openDropdown === itemName ? null : itemName);
	};

	return (
		<Sheet open={isOpen} onOpenChange={onOpenChange}>
			<SheetContent side="right">
				<SheetHeader>
					<SheetTitle className="text-left">Menu</SheetTitle>
				</SheetHeader>
				<div className="mt-6">
					<nav className="flex flex-col gap-1">
						{navItems.map((item) => (
							<div key={item.name}>
								<div className="flex items-center">
									<Link
										href={item.href}
										onClick={() => !item.hasDropdown && onClose()}
										aria-current={navAriaCurrent(
											item.href,
											pathname,
											isActiveLink(item.href, pathname),
										)}
										className={cn(
											"flex-1 flex items-center px-4 py-3 text-foreground/70 hover:text-foreground hover:bg-muted/50 rounded-lg transition-colors duration-fast",
											isActiveLink(item.href, pathname) &&
												"text-foreground bg-muted/50",
										)}
									>
										{item.name}
									</Link>
									{item.hasDropdown && (
										<button
											type="button"
											aria-label={`Toggle ${item.name} submenu`}
											aria-expanded={openDropdown === item.name}
											aria-controls={`mobile-submenu-${item.name}`}
											onClick={() => handleDropdownToggle(item.name)}
											className="p-3 text-foreground/70 hover:text-foreground rounded-lg transition-colors duration-fast"
										>
											<ChevronDown
												aria-hidden="true"
												className={cn(
													"size-4 transition-transform duration-fast",
													openDropdown === item.name && "rotate-180",
												)}
											/>
										</button>
									)}
								</div>

								{/* Mobile Dropdown */}
								{item.hasDropdown && openDropdown === item.name && (
									<div
										id={`mobile-submenu-${item.name}`}
										className="ml-4 mt-1 space-y-1"
									>
										{item.dropdownItems?.map((dropdownItem) => (
											<Link
												key={dropdownItem.name}
												href={dropdownItem.href}
												onClick={() => onClose()}
												aria-current={navAriaCurrent(
													dropdownItem.href,
													pathname,
													isActiveLink(dropdownItem.href, pathname),
												)}
												className="block px-4 py-2.5 text-foreground/60 hover:text-foreground hover:bg-muted/30 rounded-lg transition-colors duration-fast text-sm"
											>
												{dropdownItem.name}
											</Link>
										))}
									</div>
								)}
							</div>
						))}

						{/* Divider */}
						<div className="my-2 border-t border-border/50" />

						{isAuthenticated ? (
							<>
								{/* The one owner page a lapsed subscription still reaches
								    (owner, 2026-11-09), as in the desktop bar. */}
								<Link
									href="/settings"
									onClick={() => onClose()}
									className="block px-4 py-3 text-foreground/70 hover:text-foreground hover:bg-muted/50 rounded-lg transition-colors duration-fast"
								>
									Settings
								</Link>
								<Button asChild size="lg" className="mt-2 w-full">
									<Link href="/dashboard" onClick={() => onClose()}>
										Dashboard
										<ArrowRight className="size-4" aria-hidden="true" />
									</Link>
								</Button>
							</>
						) : (
							<>
								<Link
									href="/login"
									onClick={() => onClose()}
									className="block px-4 py-3 text-foreground/70 hover:text-foreground hover:bg-muted/50 rounded-lg transition-colors duration-fast"
								>
									Sign In
								</Link>
								{openTrialSignup ? (
									<Button
										type="button"
										size="lg"
										className="mt-2 w-full"
										{...ctaTrackAttributes("navbar-mobile")}
										onClick={() => {
											onClose();
											openTrialSignup();
										}}
									>
										{ctaText}
										<ArrowRight className="size-4" aria-hidden="true" />
									</Button>
								) : (
									<Button asChild size="lg" className="mt-2 w-full">
										<Link
											href={ctaHref}
											{...ctaTrackAttributes("navbar-mobile")}
											onClick={() => onClose()}
										>
											{ctaText}
											<ArrowRight className="size-4" aria-hidden="true" />
										</Link>
									</Button>
								)}
							</>
						)}
					</nav>
				</div>
			</SheetContent>
		</Sheet>
	);
}
