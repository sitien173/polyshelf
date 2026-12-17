import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

const stamp = Date.now();
const OWNER = { email: `collector-${stamp}@example.test`, name: "Collector" };
const OTHER = { email: `visitor-${stamp}@example.test`, name: "Visitor" };

test.describe("collections", () => {
  const consoleErrors: string[] = [];

  test.beforeEach(({ page }) => {
    consoleErrors.length = 0;
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));
  });

  test.afterEach(() => {
    expect(consoleErrors).toEqual([]);
  });

  test("a private collection is closed to other users", async ({ page }) => {
    const name = `Shelf ${stamp}`;
    await loginAs(page, OWNER);
    await page.goto("/search?q=reindeer");
    await page
      .getByRole("link", { name: /Cute Reindeer with Red Scarf/ })
      .first()
      .click();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Cute Reindeer with Red Scarf",
      }),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Save to collection" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("New collection name").fill(name);
    await dialog.getByRole("button", { name: "Create and save" }).click();
    await expect(dialog.getByRole("checkbox", { name })).toBeChecked();
    await page.keyboard.press("Escape");

    await page.goto("/collections");
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Cute Reindeer with Red Scarf/ }),
    ).toBeVisible();
    const url = page.url();

    await loginAs(page, OTHER);
    await page.goto(url);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
    // Next.js logs the 404 resource load as a console error.
    consoleErrors.length = 0;
  });

  test("a collection made on the collections page shows in the list and the form resets", async ({
    page,
  }) => {
    const name = `Listed ${stamp}`;
    await loginAs(page, OWNER);
    await page.goto("/collections");
    const field = page.getByLabel("Collection name");
    await field.fill(name);
    await page.getByRole("button", { name: "Create collection" }).click();
    await expect(
      page.getByRole("link", { name: new RegExp(name) }),
    ).toBeVisible();
    await expect(field).toHaveValue("");
  });
});
