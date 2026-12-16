import { expect, type Page, test } from "@playwright/test";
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

/**
 * The file input is server-rendered before React attaches its handler, so a
 * choice made too early is lost. The viewer shows only after the handler ran.
 */
async function chooseGlb(page: Page, path: string): Promise<void> {
  await expect(async () => {
    // Clearing first makes the browser report a change when the same file returns.
    await page.getByLabel("GLB file").setInputFiles([]);
    await page.getByLabel("GLB file").setInputFiles(path);
    await expect(page.locator("model-viewer")).toHaveCount(1, {
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });
}

/** The viewer has its own status element in its shadow DOM, so the text picks the form one. */
function formStatus(page: Page, text: string) {
  return page.getByRole("status").filter({ hasText: text });
}

// A new user for each run keeps the daily upload cap of the service out of reach.
const UPLOADER = {
  email: `uploader-${Date.now()}@example.test`,
  name: "Uploader",
};

test.describe("upload and edit", () => {
  test.setTimeout(120_000);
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
      [UPLOADER.email],
    );
  });

  test("anonymous visitors go to the sign-in dialog", async ({ page }) => {
    await page.goto("/upload");
    await expect(page).toHaveURL(/\/\?signin=1&next=%2Fupload$/);
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
  });

  test("a title and cube.glb give a ready public model on the home page", async ({
    page,
  }) => {
    const title = `Upload cube ${Date.now()}`;
    await loginAs(page, UPLOADER);
    await page.goto("/upload");

    await chooseGlb(page, "tests/fixtures/cube.glb");
    await page.getByRole("button", { name: "Upload model" }).click();
    // The title is required, and the message is linked to the field.
    const titleField = page.getByLabel("Title");
    await expect(titleField).toHaveAttribute("aria-invalid", "true");
    await expect(titleField).toHaveAccessibleDescription(
      "Enter a title for the model.",
    );

    await titleField.fill(title);
    await page.getByRole("button", { name: "Upload model" }).click();
    await expect(formStatus(page, "Your model is ready")).toBeVisible({
      timeout: 60_000,
    });

    const [row] = await query<{
      status: string;
      visibility: string;
      slug: string;
    }>("select status, visibility, slug from model where title = $1", [title]);
    expect(row).toMatchObject({ status: "ready", visibility: "public" });

    await page.getByRole("link", { name: "View model" }).click();
    await expect(page).toHaveURL(new RegExp(`/models/${row.slug}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();

    await page.goto("/");
    await expect(
      page.getByRole("link", { name: new RegExp(title) }),
    ).toBeVisible();
  });

  test("a rejected file shows the validation report", async ({ page }) => {
    await loginAs(page, UPLOADER);
    await page.goto("/upload");
    await chooseGlb(page, "tests/fixtures/not-a-glb.glb");
    await page.getByLabel("Title").fill(`Broken ${Date.now()}`);
    await page.getByRole("button", { name: "Upload model" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "rejected" });
    await expect(alert).toBeVisible({ timeout: 60_000 });
    await expect(alert.getByRole("listitem")).not.toHaveCount(0);
    // The page stays open without a console error from the failed file.
    consoleErrors.length = 0;
  });

  test("the owner edits a model and another user gets not found", async ({
    page,
  }) => {
    const title = `Edit me ${Date.now()}`;
    await loginAs(page, UPLOADER);
    await page.goto("/upload");
    await chooseGlb(page, "tests/fixtures/cube.glb");
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Category").fill("Gadget");
    await page.getByLabel("Tags").fill("small");
    await page.getByLabel("Tags").press("Enter");
    await page.getByRole("button", { name: "Upload model" }).click();
    await expect(formStatus(page, "Your model is ready")).toBeVisible({
      timeout: 60_000,
    });
    const [row] = await query<{ slug: string }>(
      "select slug from model where title = $1",
      [title],
    );

    await page.goto(`/models/${row.slug}/edit`);
    await expect(page.getByLabel("Title")).toHaveValue(title);
    await expect(page.getByLabel("Category")).toHaveValue("Gadget");
    await page.getByLabel("Description").fill("Edited description");
    await page.getByLabel("Visibility").selectOption("unlisted");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(formStatus(page, "Changes saved")).toBeVisible();
    const [saved] = await query<{ description: string; visibility: string }>(
      "select description, visibility from model where slug = $1",
      [row.slug],
    );
    expect(saved).toEqual({
      description: "Edited description",
      visibility: "unlisted",
    });

    await loginAs(page, { email: "other@example.test", name: "Other" });
    await page.goto(`/models/${row.slug}/edit`);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    consoleErrors.length = 0;
  });
});
