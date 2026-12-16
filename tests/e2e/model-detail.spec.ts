import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { loadTestEnv } from "../../env-test";
import { loginAs } from "./helpers";

const REINDEER = "Cute Reindeer with Red Scarf";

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

async function reindeer(): Promise<{
  id: string;
  slug: string;
  prompt: string;
  description: string;
}> {
  const [row] = await query<{
    id: string;
    slug: string;
    prompt: string;
    description: string;
  }>(
    "select id, slug, prompt, description from model where title = $1 and deleted_at is null",
    [REINDEER],
  );
  return row;
}

async function openReindeer(page: Page): Promise<void> {
  const { slug } = await reindeer();
  await page.goto(`/models/${slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: REINDEER }),
  ).toBeVisible();
  // The viewer defines its element in an effect, so the page has hydrated by then.
  await page.waitForFunction(() => customElements.get("model-viewer"));
}

test.describe("model detail page", () => {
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

  test("shows the reindeer details and a loaded 3D viewer", async ({
    page,
  }) => {
    await openReindeer(page);
    await expect(
      page.getByText((await reindeer()).description, { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("list", { name: "Tags" })
        .getByRole("link", { name: "reindeer" }),
    ).toHaveAttribute("href", "/tag/reindeer");
    await expect(page.getByTestId("prompt-text")).toHaveText(
      (await reindeer()).prompt,
    );
    const info = page.getByRole("region", { name: "Model Info" });
    await expect(info.getByText("Triangles")).toBeVisible();
    await expect(info.locator("dd").nth(1)).toHaveText(/^\d[\d,]*$/);
    await expect(info.getByText("CC BY 4.0")).toBeVisible();

    const viewer = page.locator("model-viewer");
    await expect(viewer).toHaveCount(1);
    await expect(viewer).toHaveAttribute("camera-controls", "");
    await page.waitForFunction(
      () =>
        (document.querySelector("model-viewer") as { loaded?: boolean })
          ?.loaded === true,
    );
  });

  test("anonymous Download opens the sign-in dialog and starts no download", async ({
    page,
  }) => {
    let downloads = 0;
    page.on("download", () => downloads++);
    await openReindeer(page);
    await page.getByRole("button", { name: "Download", exact: true }).click();
    await expect(
      page.getByRole("dialog").getByText("Sign in to download this model."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
    expect(downloads).toBe(0);
  });

  test("signed-in Download serves a GLB file", async ({ page }) => {
    await loginAs(page, {
      email: "downloader@example.invalid",
      name: "Downloader",
    });
    const { id } = await reindeer();
    const before = await query<{ count: string }>(
      "select count(*) from download_event where model_id = $1 and channel = 'web'",
      [id],
    );
    await openReindeer(page);
    await page.getByRole("button", { name: "Download", exact: true }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /GLB/ }).click();
    const download = await downloadPromise;
    const path = await download.path();
    const bytes = await readFile(path);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
    const after = await query<{ count: string }>(
      "select count(*) from download_event where model_id = $1 and channel = 'web'",
      [id],
    );
    expect(Number(after[0].count)).toBe(Number(before[0].count) + 1);
  });

  test("Copy prompt puts the prompt on the clipboard", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openReindeer(page);
    await page.getByRole("button", { name: "Copy prompt" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      (await reindeer()).prompt,
    );
  });

  test("Report submits and creates one report row", async ({ page }) => {
    await loginAs(page, {
      email: "reporter@example.invalid",
      name: "Reporter",
    });
    const { id } = await reindeer();
    const count = async () =>
      Number(
        (
          await query<{ count: string }>(
            "select count(*) from model_report where model_id = $1",
            [id],
          )
        )[0].count,
      );
    const before = await count();
    await openReindeer(page);
    await page.getByRole("button", { name: "Report", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Report this model" });
    await dialog.getByLabel("Reason").selectOption("spam");
    await dialog.getByLabel(/Details/).fill("Posted again and again.");
    await dialog.getByRole("button", { name: "Submit report" }).click();
    await expect(dialog.getByText("Report sent. Thank you.")).toBeVisible();
    expect(await count()).toBe(before + 1);
  });
});
