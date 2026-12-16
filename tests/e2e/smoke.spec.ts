import { expect, test } from "@playwright/test";

test("home page loads in dark theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Polyshelf" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
});
