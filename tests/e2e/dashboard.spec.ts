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

test.describe("dashboard", () => {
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

  test("anonymous visitors go to the sign-in dialog", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/\?signin=1&next=%2Fdashboard$/);
  });

  test("a new key shows in full once, then only its prefix, and a revoked key gets 401", async ({
    page,
    request,
  }) => {
    const keyName = `ci-${Date.now()}`.slice(0, 32);
    await loginAs(page, { email: "keys@example.test", name: "Key Owner" });
    await page.goto("/dashboard");
    await page.getByRole("tab", { name: "API keys" }).click();

    // The MCP example uses a placeholder and never a real key.
    await expect(page.getByTestId("mcp-config")).toContainText(
      "<YOUR_API_KEY>",
    );

    await page.getByLabel("Key name").fill(keyName);
    await page.getByLabel("Permission").selectOption("read");
    await page.getByLabel("Expires").selectOption("30");
    await page.getByRole("button", { name: "Create key" }).click();

    const dialog = page.getByRole("dialog", { name: "Copy your API key" });
    const fullKey = (
      await dialog.getByTestId("new-api-key").textContent()
    )?.trim() as string;
    expect(fullKey).toMatch(/^mlk_\S{20,}$/);
    await dialog.getByRole("button", { name: "Copy key" }).click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();

    // The full key is no longer in the page.
    const row = page.getByRole("row", { name: new RegExp(keyName) });
    await expect(row).toBeVisible();
    expect(await page.content()).not.toContain(fullKey);
    await page.reload();
    await page.getByRole("tab", { name: "API keys" }).click();
    expect(await page.content()).not.toContain(fullKey);
    const prefix = await page
      .getByRole("row", { name: new RegExp(keyName) })
      .getByTestId("key-prefix")
      .textContent();
    expect(prefix?.length).toBeGreaterThanOrEqual(4);
    expect(prefix?.length).toBeLessThan(fullKey.length);
    expect(fullKey.startsWith(prefix as string)).toBe(true);

    const [target] = await query<{ id: string }>(
      "select id from model where status = 'ready' and visibility = 'public' and deleted_at is null limit 1",
    );
    const url = `/api/v1/models/${target.id}/download?format=glb`;
    const auth = { Authorization: `Bearer ${fullKey}` };
    expect((await request.get(url, { headers: auth })).status()).toBe(200);

    await page
      .getByRole("row", { name: new RegExp(keyName) })
      .getByRole("button", { name: `Revoke ${keyName}` })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Revoke key" })
      .click();
    await expect(
      page.getByRole("row", { name: new RegExp(keyName) }),
    ).toHaveCount(0);
    expect((await request.get(url, { headers: auth })).status()).toBe(401);
  });

  test("My models lists status and visibility and deletes a model", async ({
    page,
  }) => {
    const email = "mine@example.test";
    await loginAs(page, { email, name: "Model Owner" });
    const [owner] = await query<{ id: string }>(
      'select id from "user" where email = $1',
      [email],
    );
    const title = `Dash model ${Date.now()}`;
    await query(
      "insert into model (slug, owner_id, title, status, visibility) values ($1, $2, $3, 'ready', 'unlisted')",
      [`dash-${Date.now()}`, owner.id, title],
    );
    await page.goto("/dashboard");
    const row = page.getByRole("row", { name: new RegExp(title) });
    await expect(row).toContainText("ready");
    await expect(row).toContainText("unlisted");
    await expect(
      row.getByRole("link", { name: `Edit ${title}` }),
    ).toBeVisible();
    await row.getByRole("button", { name: `Delete ${title}` }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete model" })
      .click();
    await expect(
      page.getByRole("row", { name: new RegExp(title) }),
    ).toHaveCount(0);
    const [deleted] = await query<{ deleted_at: Date | null }>(
      "select deleted_at from model where title = $1",
      [title],
    );
    expect(deleted.deleted_at).not.toBeNull();
  });
});
