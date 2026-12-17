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

test.describe("requests", () => {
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

  // Public models of this file would push the demo models off the home page.
  test.afterAll(async () => {
    await query(
      'update model set deleted_at = now() where deleted_at is null and owner_id in (select id from "user" where email = $1)',
      ["maker@example.test"],
    );
  });

  test("anonymous visitors go to the sign-in dialog", async ({ page }) => {
    await page.goto("/requests");
    await expect(page).toHaveURL(/\/\?signin=1&next=%2Frequests$/);
  });

  test("a request moves from open to claimed to fulfilled", async ({
    page,
  }) => {
    const stamp = Date.now();
    const title = `Need a lamp ${stamp}`;
    const modelTitle = `Lamp model ${stamp}`;

    await loginAs(page, { email: "asker@example.test", name: "Asker" });
    await page.goto("/requests");
    await page.getByLabel("Request title").fill(title);
    await page
      .getByLabel("Prompt")
      .fill("A small desk lamp with a round base.");
    await page.getByRole("button", { name: "Create request" }).click();
    const item = page.getByRole("listitem").filter({ hasText: title });
    await expect(item).toContainText("open");
    // The requester can cancel the request.
    await expect(
      item.getByRole("button", { name: "Cancel request" }),
    ).toBeVisible();

    await loginAs(page, { email: "maker@example.test", name: "Maker" });
    const [maker] = await query<{ id: string }>(
      'select id from "user" where email = $1',
      ["maker@example.test"],
    );
    await query(
      "insert into model (slug, owner_id, title, status, visibility) values ($1, $2, $3, 'ready', 'public')",
      [`lamp-${stamp}`, maker.id, modelTitle],
    );
    await page.goto("/requests");
    await page.getByLabel("Status").selectOption("open");
    const open = page.getByRole("listitem").filter({ hasText: title });
    await open.getByRole("button", { name: "Claim" }).click();
    // The open filter drops the claimed request. The claimed filter shows it.
    await expect(open).toHaveCount(0);
    await page.getByLabel("Status").selectOption("claimed");
    const claimed = page.getByRole("listitem").filter({ hasText: title });
    await expect(claimed).toContainText("claimed");

    await claimed.getByLabel("Model to fulfill with").selectOption({
      label: modelTitle,
    });
    await claimed.getByRole("button", { name: "Fulfill" }).click();
    await expect(claimed).toHaveCount(0);
    await page.getByLabel("Status").selectOption("fulfilled");
    await expect(
      page.getByRole("listitem").filter({ hasText: title }),
    ).toContainText("fulfilled");
    const [row] = await query<{ status: string; fulfilled: string | null }>(
      "select status, fulfilled_model_id as fulfilled from model_request where title = $1",
      [title],
    );
    expect(row.status).toBe("fulfilled");
    expect(row.fulfilled).not.toBeNull();
  });

  test("another user sees the reference image of a request but not the note", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const title = `Need a vase ${Date.now()}`;
    const note = `Keep it secret ${Date.now()}`;
    await loginAs(page, { email: "asker@example.test", name: "Asker" });
    await page.goto("/requests");
    await page.getByLabel("Request title").fill(title);
    await page.getByLabel("Prompt").fill("A tall vase with a narrow neck.");
    await page.getByLabel("Private note").fill(note);
    await page
      .getByLabel("Reference images")
      .setInputFiles("tests/fixtures/reference.png");
    await page.getByRole("button", { name: "Create request" }).click();
    const own = page.getByRole("listitem").filter({ hasText: title });
    await expect(own).toContainText(note);

    // The worker validates the image first. The page shows it only when it is ready.
    await loginAs(page, { email: "maker@example.test", name: "Maker" });
    await expect(async () => {
      await page.goto("/requests");
      const seen = page.getByRole("listitem").filter({ hasText: title });
      await expect(
        seen.getByRole("img", { name: /Reference image 1/ }),
      ).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 90_000 });
    const seen = page.getByRole("listitem").filter({ hasText: title });
    await expect(seen).not.toContainText(note);
    // The image must load from storage, not only render as an element.
    await expect
      .poll(() =>
        seen
          .getByRole("img", { name: /Reference image 1/ })
          .evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
  });
});
