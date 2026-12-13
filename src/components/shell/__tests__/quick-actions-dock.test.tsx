/**
 * QuickActionsDock Component Tests
 *
 * Tests the floating quick actions dock that provides
 * shortcuts to common actions like adding properties,
 * creating leases, and logging maintenance requests.
 */

import { render as rtlRender, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FileText, Plus, Wrench } from "lucide-react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "#components/ui/tooltip";
import { type QuickAction, QuickActionsDock } from "../quick-actions-dock";

/** The owner shell mounts a TooltipProvider (AccountProviders); so does this. */
const render = (ui: ReactElement) =>
	rtlRender(ui, { wrapper: TooltipProvider });

describe("QuickActionsDock", () => {
	describe("default actions", () => {
		it("should render all default quick actions", () => {
			render(<QuickActionsDock />);

			expect(screen.getByLabelText("Add Property")).toBeInTheDocument();
			expect(screen.getByLabelText("New Lease")).toBeInTheDocument();
			expect(screen.getByLabelText("New Request")).toBeInTheDocument();
			expect(screen.getByLabelText("Notifications")).toBeInTheDocument();
		});

		it("should render correct hrefs for default actions", () => {
			render(<QuickActionsDock />);

			expect(screen.getByLabelText("Add Property")).toHaveAttribute(
				"href",
				"/properties/new",
			);
			expect(screen.getByLabelText("New Lease")).toHaveAttribute(
				"href",
				"/leases/new",
			);
			expect(screen.getByLabelText("New Request")).toHaveAttribute(
				"href",
				"/maintenance/new",
			);
			expect(screen.getByLabelText("Notifications")).toHaveAttribute(
				"href",
				"/notifications",
			);
		});
	});

	describe("custom actions", () => {
		it("should render custom actions when provided", () => {
			const customActions: QuickAction[] = [
				{ id: "custom-1", label: "Custom Action", icon: Plus, href: "/custom" },
			];

			render(<QuickActionsDock actions={customActions} />);

			expect(screen.getByLabelText("Custom Action")).toBeInTheDocument();
			expect(screen.getByLabelText("Custom Action")).toHaveAttribute(
				"href",
				"/custom",
			);
		});

		it("should only render custom actions, not defaults", () => {
			const customActions: QuickAction[] = [
				{ id: "custom-1", label: "Custom Only", icon: Plus, href: "/custom" },
			];

			render(<QuickActionsDock actions={customActions} />);

			expect(screen.getByLabelText("Custom Only")).toBeInTheDocument();
			expect(screen.queryByLabelText("Add Property")).not.toBeInTheDocument();
		});

		it("should render multiple custom actions", () => {
			const customActions: QuickAction[] = [
				{ id: "action-1", label: "First Action", icon: Plus, href: "/first" },
				{
					id: "action-2",
					label: "Second Action",
					icon: FileText,
					href: "/second",
				},
				{ id: "action-3", label: "Third Action", icon: Wrench, href: "/third" },
			];

			render(<QuickActionsDock actions={customActions} />);

			expect(screen.getByLabelText("First Action")).toBeInTheDocument();
			expect(screen.getByLabelText("Second Action")).toBeInTheDocument();
			expect(screen.getByLabelText("Third Action")).toBeInTheDocument();
		});
	});

	describe("styling and accessibility", () => {
		it("should have aria-label on each action for accessibility", () => {
			render(<QuickActionsDock />);

			const links = screen.getAllByRole("link");
			for (const link of links) {
				expect(link).toHaveAttribute("aria-label");
			}
		});

		it("should apply custom className when provided", () => {
			const { container } = render(
				<QuickActionsDock className="custom-class" />,
			);

			const wrapper = container.firstChild as HTMLElement;
			expect(wrapper.className).toContain("custom-class");
		});

		it("shows an action's label in a tooltip on focus, dismissed by Escape", async () => {
			const user = userEvent.setup();
			render(<QuickActionsDock />);

			await user.tab();
			expect(await screen.findByRole("tooltip")).toHaveTextContent(
				"Add Property",
			);
			await user.keyboard("{Escape}");
			expect(screen.queryByRole("tooltip")).toBeNull();
		});

		it("names its actions in Title Case, as the pages' buttons do", () => {
			render(<QuickActionsDock />);

			expect(
				screen
					.getAllByRole("link")
					.map((link) => link.getAttribute("aria-label")),
			).toEqual(["Add Property", "New Lease", "New Request", "Notifications"]);
		});

		it("names the maintenance action for what it opens", () => {
			render(<QuickActionsDock />);

			const link = screen.getByRole("link", { name: "New Request" });
			expect(link).toHaveAttribute("href", "/maintenance/new");
			expect(screen.queryByRole("link", { name: "Maintenance" })).toBeNull();
		});

		it("drops the hover scale under reduced motion", () => {
			render(<QuickActionsDock />);

			const classes = screen
				.getByRole("link", { name: "Add Property" })
				.className.split(/\s+/);
			expect(classes).toContain("hover:scale-110");
			expect(classes).toContain("motion-reduce:hover:scale-100");
			expect(classes).toContain("motion-reduce:transition-none");
		});
	});

	describe("before the first property", () => {
		it("offers Add Property and Notifications, not the actions a property must exist for", () => {
			render(<QuickActionsDock hasProperties={false} />);

			expect(
				screen.getAllByRole("link").map((link) => link.getAttribute("href")),
			).toEqual(["/properties/new", "/notifications"]);
			expect(screen.queryByRole("link", { name: "New Lease" })).toBeNull();
			expect(screen.queryByRole("link", { name: "New Request" })).toBeNull();
		});

		it("keeps every action once a property exists", () => {
			render(<QuickActionsDock hasProperties />);

			expect(screen.getAllByRole("link")).toHaveLength(4);
		});
	});

	describe("responsive behavior", () => {
		it("should have lg:block class for desktop visibility", () => {
			const { container } = render(<QuickActionsDock />);

			const wrapper = container.firstChild as HTMLElement;
			expect(wrapper.className).toContain("lg:block");
			// The E2E hook sits on the root, the element that carries lg:block.
			expect(screen.getByTestId("quick-actions-dock")).toBe(wrapper);
		});

		it("should have hidden class for mobile", () => {
			const { container } = render(<QuickActionsDock />);

			const wrapper = container.firstChild as HTMLElement;
			expect(wrapper.className).toContain("hidden");
		});
	});

	// The dock centers on the main column: half the --sidebar-width rail off
	// center while the rail is docked and expanded, the viewport center when the
	// offcanvas rail is collapsed, moving with the rail's transition.
	describe("sidebar-aware centering (D-39, D-51)", () => {
		const CENTERING_TOKENS = [
			"fixed",
			"bottom-(--dock-offset)",
			"left-1/2",
			"-translate-x-1/2",
			"z-50",
			"hidden",
			"lg:block",
			"lg:left-[calc(50%+var(--sidebar-width)/2)]",
			"group-has-data-[collapsible=offcanvas]/sidebar-wrapper:lg:left-1/2",
			"lg:transition-[left]",
			"lg:duration-200",
			"lg:ease-linear",
		];

		function wrapperTokens(className = ""): string[] {
			const { container } = render(<QuickActionsDock className={className} />);
			const wrapper = container.firstChild as HTMLElement;
			return wrapper.className.split(/\s+/).filter(Boolean);
		}

		it("carries every positioning and centering token", () => {
			const tokens = wrapperTokens();
			for (const token of CENTERING_TOKENS) {
				expect(tokens).toContain(token);
			}
		});

		it("no longer hard-codes the old half-rail offset", () => {
			const { container } = render(<QuickActionsDock />);
			const wrapper = container.firstChild as HTMLElement;
			expect(wrapper.className).not.toContain(`${7}rem`);
		});

		it("keeps the custom className last", () => {
			const tokens = wrapperTokens("custom-class");
			expect(tokens.at(-1)).toBe("custom-class");
		});
	});

	describe("empty actions", () => {
		it("should render empty dock with no actions", () => {
			render(<QuickActionsDock actions={[]} />);

			expect(screen.queryAllByRole("link")).toHaveLength(0);
		});
	});
});
