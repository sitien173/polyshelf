import { expect, test } from "@playwright/test";
import pg from "pg";
import { loadTestEnv } from "../../env-test";
import { loginAs } from "./helpers";

async function query<T extends pg.QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  const client = new pg.Client({
    connectionString: loadTestEnv().DATABASE_URL,
  });
  await client.connect();
  try {
    return (await client.query<T>(text, values)).rows;
  } finally {
    await client.end();
  }
}

const READER = "snippet-reader@example.test";

const SEEDED_CATEGORIES = [
  "Character",
  "Vehicle",
  "Animal",
  "Architecture",
  "Furniture",
  "Props",
  "Weapon",
  "Clothing",
  "Machine",
  "Food",
  "Nature",
  "Abstract",
];

const REINDEER = "Cute Reindeer with Red Scarf";

test.describe("browse pages", () => {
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

  test("signed-in account menu opens without errors", async ({ page }) => {
    await loginAs(page, { email: "menu-user@example.test", name: "Menu User" });
    await page.goto("/");
    await page
      .getByRole("button", { name: "Account menu for Menu User" })
      .click();
    const menu = page.getByRole("menu");
    await expect(menu.getByText("menu-user@example.test")).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "My models" }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Sign out" }),
    ).toBeVisible();
  });

  test("home shows hero, popular chips, demo models, and all categories", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Find the 3D model you need",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Popular now" }).getByRole("link"),
    ).not.toHaveCount(0);
    await expect(page.getByTestId("model-card").first()).toBeVisible();
    await expect(
      page.getByRole("link", { name: new RegExp(REINDEER) }),
    ).toBeVisible();
    const categories = page.getByRole("list", { name: "Categories" });
    for (const name of SEEDED_CATEGORIES) {
      await expect(categories.getByRole("link", { name })).toBeVisible();
    }
    await expect(
      page.getByRole("heading", { name: "Browse by Tag" }),
    ).toBeVisible();
  });

  test("anonymous visitor sees Sign in and opens the dialog", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/?signin=1&next=/search");
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
  });

  test("search for reindeer shows the reindeer card", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("search")
      .first()
      .getByRole("searchbox")
      .fill("reindeer");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=reindeer/);
    await expect(
      page.getByRole("link", { name: new RegExp(REINDEER) }),
    ).toBeVisible();
    await expect(page.locator("[data-mode]")).toHaveAttribute(
      "data-mode",
      /^(hybrid|lexical)$/,
    );
  });

  test("direct search URL shows the reindeer card", async ({ page }) => {
    await page.goto("/search?q=reindeer");
    await expect(
      page.getByRole("link", { name: new RegExp(REINDEER) }),
    ).toBeVisible();
  });

  test("category page filters models", async ({ page }) => {
    await page.goto("/category/animal");
    await expect(
      page.getByRole("heading", { level: 1, name: "Animal" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: new RegExp(REINDEER) }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Simple Wooden Chair/ }),
    ).toHaveCount(0);
    const cards = page.getByTestId("model-card");
    expect(await cards.count()).toBeGreaterThan(0);
    for (const card of await cards.all()) {
      await expect(card).toContainText("Animal");
    }

    await page.goto("/category/vehicle");
    await expect(
      page.getByRole("heading", { level: 1, name: "Vehicle" }),
    ).toBeVisible();
    await expect(page.getByTestId("model-card")).toHaveCount(0);
    await expect(page.getByText("No Vehicle models yet.")).toBeVisible();
  });

  test("tag page lists models with the tag", async ({ page }) => {
    await page.goto("/tag/reindeer");
    await expect(
      page.getByRole("link", { name: new RegExp(REINDEER) }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Simple Wooden Chair/ }),
    ).toHaveCount(0);
  });

  test("unknown category shows the not found page", async ({ page }) => {
    await page.goto("/category/does-not-exist");
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    // Next.js logs the 404 resource load as a console error.
    consoleErrors.length = 0;
  });

  test("keyboard focus is visible on cards", async ({ page }) => {
    await page.goto("/");
    const link = page.getByTestId("model-card").first().getByRole("link");
    await link.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    const shadow = await link.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(shadow).not.toBe("none");
  });

  // Public models of this test would push the demo models off the home page.
  test.afterAll(async () => {
    await query(
      'update model set deleted_at = now() where deleted_at is null and owner_id in (select id from "user" where email = $1)',
      [READER],
    );
  });

  test("search for dron shows a highlighted snippet", async ({ page }) => {
    const stamp = Date.now();
    await loginAs(page, { email: READER, name: "Snippet Reader" });
    const [owner] = await query<{ id: string }>(
      'select id from "user" where email = $1',
      [READER],
    );
    await query(
      "insert into model (slug, owner_id, title, description, status, visibility) values ($1, $2, $3, $4, 'ready', 'public')",
      [
        `dron-${stamp}`,
        owner.id,
        `Folding frame ${stamp}`,
        "A small drone with four rotors and folding arms.",
      ],
    );
    await page.goto("/search?q=dron");
    const mark = page.getByTestId("search-snippet").locator("mark").first();
    await expect(mark).toHaveText(/^dron/i);
  });
});
