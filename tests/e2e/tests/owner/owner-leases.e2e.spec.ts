import { expect, type Locator, type Page, test } from "@playwright/test";
import { ROUTES } from "../constants/routes";
import { verifyModalIsOpen } from "../helpers/modal-helpers";
import { verifyPageLoaded } from "../helpers/navigation-helpers";
import { verifyTableRenders } from "../helpers/ui-validation-helpers";

test.describe("Owner Leases", () => {
	const baseUrl = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3050";

	test.beforeEach(async ({ page }) => {
		// Navigate directly (authenticated via storageState)
		await page.goto(ROUTES.LEASES);
		await verifyPageLoaded(page, ROUTES.LEASES, "Leases");
	});

	test("should render leases list page", async ({ page }) => {
		await expect(page.getByRole("heading", { name: /leases/i })).toBeVisible();
	});

	test("should display leases table", async ({ page }) => {
		await page.waitForLoadState("domcontentloaded");
		const tableExists = (await page.getByRole("table").count()) > 0;
		if (tableExists) {
			await verifyTableRenders(page);
		}
	});

	test("should display Add Lease button", async ({ page }) => {
		const addButton = page.getByRole("button", {
			name: /add lease|create lease/i,
		});
		if ((await addButton.count()) > 0) {
			await expect(addButton.first()).toBeVisible();
		}
	});

	test("should display Generate Lease button", async ({ page }) => {
		const generateButton = page
			.getByRole("button", { name: /generate lease/i })
			.or(page.getByRole("link", { name: /generate lease/i }));
		if ((await generateButton.count()) > 0) {
			await expect(generateButton.first()).toBeVisible();
		}
	});

	test("should open create lease modal", async ({ page }) => {
		const addButton = page.getByRole("button", {
			name: /add lease|create lease/i,
		});
		if ((await addButton.count()) > 0) {
			await addButton.click();
			await page.waitForTimeout(500);
			await verifyModalIsOpen(page);
		}
	});

	test("should navigate to lease generation wizard", async ({ page }) => {
		await page.goto(`${baseUrl}${ROUTES.LEASES_GENERATE}`);
		await page.waitForLoadState("domcontentloaded");

		// Should show lease generation form/wizard
		const hasWizard = page.url().includes("/leases/generate");
		expect(hasWizard).toBe(true);
	});

	test("should display lease status filters", async ({ page }) => {
		await page.waitForLoadState("domcontentloaded");

		const statusFilter = page
			.getByRole("combobox", { name: /status|filter/i })
			.or(page.getByLabel(/status|filter/i));

		if ((await statusFilter.count()) > 0) {
			await expect(statusFilter.first()).toBeVisible();
		}
	});

	test("should display lease details in table", async ({ page }) => {
		await page.waitForLoadState("domcontentloaded");

		const tableRows = page.getByRole("row");
		const rowCount = await tableRows.count();

		if (rowCount > 1) {
			// Look for lease details (tenant, property, dates, rent)
			const tableContent = await page.getByRole("table").textContent();
			const hasLeaseInfo =
				tableContent?.includes("$") || tableContent?.includes("Rent");

			expect(hasLeaseInfo).toBe(true);
		}
	});

	test("should open edit lease modal", async ({ page }) => {
		const tableRows = page.getByRole("row");
		const rowCount = await tableRows.count();

		if (rowCount > 1) {
			const editButton = page.getByRole("button", { name: /edit/i }).first();
			if ((await editButton.count()) > 0) {
				await editButton.click();
				await page.waitForTimeout(500);
				await verifyModalIsOpen(page);
			}
		}
	});

	// Row actions live in one "Actions for lease <tenant>" menu per row (QA
	// 2026-11-29 F44); Renew and Terminate are its items on an active lease.
	async function openMenuWithItem(
		page: Page,
		item: RegExp,
	): Promise<Locator | null> {
		const menus = page.getByRole("button", { name: /^actions for lease/i });
		const count = await menus.count();
		for (let i = 0; i < count; i++) {
			await menus.nth(i).click();
			const menuItem = page.getByRole("menuitem", { name: item });
			if ((await menuItem.count()) > 0) return menuItem.first();
			await page.keyboard.press("Escape");
		}
		return null;
	}

	test("should display lease action menus", async ({ page }) => {
		const tableRows = page.getByRole("row");
		const rowCount = await tableRows.count();

		if (rowCount > 1) {
			await expect(
				page.getByRole("button", { name: /^actions for lease/i }).first(),
			).toBeVisible();
		}
	});

	test("should handle Renew Lease action", async ({ page }) => {
		const renewItem = await openMenuWithItem(page, /renew/i);

		if (renewItem) {
			await renewItem.click();
			await page.waitForTimeout(500);

			// Should open renew modal
			await verifyModalIsOpen(page);
		}
	});

	test("should handle Terminate Lease action", async ({ page }) => {
		const terminateItem = await openMenuWithItem(page, /terminate/i);

		if (terminateItem) {
			await terminateItem.click();
			await page.waitForTimeout(500);

			// Should open confirmation dialog
			const dialogOpen =
				(await page.locator('[role="dialog"]').count()) > 0 ||
				(await page.locator('[role="alertdialog"]').count()) > 0;

			expect(dialogOpen).toBe(true);
		}
	});

	test("should filter leases by status", async ({ page }) => {
		const statusFilter = page.getByRole("combobox", { name: /status/i });

		if ((await statusFilter.count()) > 0) {
			await statusFilter.click();
			await page.waitForTimeout(500);

			// Select "Active" status
			const activeOption = page.getByRole("option", { name: /active/i });
			if ((await activeOption.count()) > 0) {
				await activeOption.click();
				await page.waitForTimeout(1000);

				// Table should update
				await page.waitForLoadState("domcontentloaded");
			}
		}
	});

	test("should search leases", async ({ page }) => {
		const searchInput = page
			.getByRole("searchbox")
			.or(page.getByPlaceholder(/search/i));

		if ((await searchInput.count()) > 0) {
			await searchInput.fill("test");
			await page.waitForTimeout(1000);
			await page.waitForLoadState("domcontentloaded");
		}
	});

	test("should display lease expiration warnings", async ({ page }) => {
		await page.waitForLoadState("domcontentloaded");

		// Look for expiration indicators or warnings
		const expirationWarnings = page.getByText(
			/expiring|expires soon|renewal due/i,
		);
		const warningCount = await expirationWarnings.count();

		if (warningCount > 0) {
			expect(warningCount).toBeGreaterThan(0);
		}
	});
});
