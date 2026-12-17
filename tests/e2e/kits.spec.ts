import { readFile } from "node:fs/promises";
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

const stamp = Date.now();
// A kit holds only models of its owner, so the test gives the owner 2 models.
const FIRST = `Kit lamp ${stamp}`;
const SECOND = `Kit vase ${stamp}`;

// A new user for each run keeps the write limits of the service out of reach.
const OWNER = {
  email: `kit-owner-${stamp}@example.test`,
  name: "Kit Owner",
};

test.describe("kits", () => {
  // The ZIP build starts 30 seconds after the last change.
  test.setTimeout(180_000);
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
      [OWNER.email],
    );
  });

  test("anonymous visitors go to the sign-in dialog", async ({ page }) => {
    await page.goto("/kits/new");
    await expect(page).toHaveURL(/\/\?signin=1&next=%2Fkits%2Fnew$/);
  });

  test("a kit of 2 models can be reordered and downloaded as a ZIP", async ({
    page,
  }) => {
    const title = `Desk kit ${Date.now()}`;
    await loginAs(page, OWNER);
    const [owner] = await query<{ id: string }>(
      'select id from "user" where email = $1',
      [OWNER.email],
    );
    for (const [index, modelTitle] of [FIRST, SECOND].entries()) {
      await query(
        "insert into model (slug, owner_id, title, status, visibility) values ($1, $2, $3, 'ready', 'public')",
        [`kit-model-${stamp}-${index}`, owner.id, modelTitle],
      );
    }
    await page.goto("/kits/new");
    await page.getByLabel("Kit title").fill(title);
    await page.getByRole("checkbox", { name: FIRST }).check();
    await page.getByRole("checkbox", { name: SECOND }).check();
    await page.getByRole("button", { name: "Create kit" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();

    const members = page.getByRole("list", { name: "Kit models" });
    await expect(members.getByRole("listitem")).toHaveCount(2);
    const firstBefore = await members.getByRole("listitem").first().innerText();

    await page.getByRole("link", { name: "Edit kit" }).click();
    const order = page.getByRole("list", { name: "Kit models" });
    const firstTitle = firstBefore.includes(FIRST) ? FIRST : SECOND;
    await order
      .getByRole("button", { name: `Move ${firstTitle} down` })
      .click();
    await expect(order.getByRole("listitem").last()).toContainText(firstTitle);

    await page.getByRole("link", { name: "View kit" }).click();
    await expect(
      page
        .getByRole("list", { name: "Kit models" })
        .getByRole("listitem")
        .last(),
    ).toContainText(firstTitle);

    // The server builds the ZIP after the last change. The button polls until it is ready.
    const download = page.waitForEvent("download", { timeout: 150_000 });
    await page.getByRole("button", { name: "Download ZIP" }).click();
    await expect(page.getByText("Preparing ZIP")).toBeVisible();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.zip$/);
    const path = await file.path();
    const bytes = await readFile(path);
    expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
    expect(bytes.toString("latin1")).toContain("manifest.json");
  });
});
