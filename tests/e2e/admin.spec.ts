import { randomUUID } from "node:crypto";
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

const ADMIN = {
  email: "admin-e2e@example.test",
  name: "Admin E2E",
  role: "admin" as const,
};

/** Creates a user through the test login route and returns its id. */
async function ensureUser(
  page: import("@playwright/test").Page,
  user: { email: string; name: string; role?: "user" | "admin" },
): Promise<string> {
  await loginAs(page, user);
  const [row] = await query<{ id: string }>(
    'select id from "user" where email = $1',
    [user.email],
  );
  return row.id;
}

/** Inserts a public ready model, so that it shows on the home page. */
async function insertModel(ownerId: string, title: string): Promise<string> {
  const slug = `${title.toLowerCase().replace(/\W+/g, "-")}-${randomUUID().slice(0, 8)}`;
  await query(
    "insert into model (slug, owner_id, title, status, visibility) values ($1, $2, $3, 'ready', 'public')",
    [slug, ownerId, title],
  );
  return slug;
}

test.describe("admin", () => {
  const consoleErrors: string[] = [];

  test.beforeEach(({ page }) => {
    consoleErrors.length = 0;
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));
  });

  test.afterEach(() => {
    // A 404 response logs one resource error. Other errors fail the test.
    expect(consoleErrors.filter((text) => !text.includes("404"))).toEqual([]);
  });

  test("shows the not found page to an anonymous visitor and to a non-admin", async ({
    page,
  }) => {
    // Next streams the not-found page with status 200 here, because of loading.tsx.
    for (const signedIn of [false, true]) {
      if (signedIn) {
        await loginAs(page, { email: "plain-e2e@example.test", name: "Plain" });
      }
      await page.goto("/admin");
      await expect(
        page.getByRole("heading", { name: "Page not found" }),
      ).toBeVisible();
      await expect(page.getByRole("heading", { name: "Admin" })).toHaveCount(0);
      await expect(page.getByRole("tab")).toHaveCount(0);
    }
  });

  test("an admin hides a reported model and it leaves the home page", async ({
    page,
  }) => {
    const ownerId = await ensureUser(page, {
      email: "owner-e2e@example.test",
      name: "Owner",
    });
    const title = `Reported Teapot ${randomUUID().slice(0, 6)}`;
    const slug = await insertModel(ownerId, title);
    const [{ id: modelId }] = await query<{ id: string }>(
      "select id from model where slug = $1",
      [slug],
    );
    const [{ id: reportId }] = await query<{ id: string }>(
      "insert into model_report (model_id, reporter_id, reason, details) values ($1, $2, 'spam', 'e2e report') returning id",
      [modelId, ownerId],
    );

    await page.goto("/");
    await expect(page.getByRole("link", { name: title }).first()).toBeVisible();

    await loginAs(page, ADMIN);
    await page.goto("/admin");
    await page.getByRole("button", { name: `Hide ${title}` }).click();
    await expect(
      page.getByRole("button", { name: `Hide ${title}` }),
    ).toBeHidden();

    // The home page lists hidden models for an admin, so check as a visitor.
    await page.context().clearCookies();
    await page.goto("/");
    await expect(page.getByRole("link", { name: title })).toHaveCount(0);

    const [report] = await query<{ status: string }>(
      "select status from model_report where id = $1",
      [reportId],
    );
    expect(report.status).toBe("resolved");
    const audit = await query<{ action: string }>(
      "select action from audit_log where target_id = $1",
      [reportId],
    );
    expect(audit.map((row) => row.action)).toEqual(["report.hide"]);
  });

  test("an admin hides and unhides a model by slug", async ({ page }) => {
    const ownerId = await ensureUser(page, {
      email: "owner-e2e@example.test",
      name: "Owner",
    });
    const title = `Slug Lamp ${randomUUID().slice(0, 6)}`;
    const slug = await insertModel(ownerId, title);

    await loginAs(page, ADMIN);
    await page.goto("/admin?tab=models");
    await page.getByLabel("Model slug").fill(slug);
    await page.getByRole("button", { name: "Hide model", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Model hidden.");
    const [hidden] = await query<{ status: string }>(
      "select status from model where slug = $1",
      [slug],
    );
    expect(hidden.status).toBe("hidden");

    await page
      .getByRole("button", { name: "Unhide model", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Model unhidden.");
    const actions = await query<{ action: string }>(
      "select a.action from audit_log a join model m on m.id::text = a.target_id where m.slug = $1 order by a.created_at",
      [slug],
    );
    expect(actions.map((row) => row.action)).toEqual([
      "model.hide",
      "model.unhide",
    ]);
  });

  test("an admin searches users and changes a role, but not their own", async ({
    page,
  }) => {
    const email = `promote-${randomUUID().slice(0, 6)}@example.test`;
    const targetId = await ensureUser(page, { email, name: "Promotable" });

    await loginAs(page, ADMIN);
    await page.goto("/admin?tab=users");
    await page.getByLabel("Search users").fill(email);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/tab=users/);
    const row = page.getByRole("row", { name: new RegExp(email) });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: `Make ${email} an admin` }).click();
    await expect(
      row.getByRole("button", { name: `Make ${email} a user` }),
    ).toBeVisible();
    const [updated] = await query<{ role: string }>(
      'select role from "user" where id = $1',
      [targetId],
    );
    expect(updated.role).toBe("admin");

    await page.getByLabel("Search users").fill(ADMIN.email);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(
      page.getByRole("button", { name: `Make ${ADMIN.email} a user` }),
    ).toBeDisabled();
  });

  test("an admin merges two categories", async ({ page }) => {
    const suffix = randomUUID().slice(0, 6);
    const [from] = await query<{ id: string }>(
      "insert into category (slug, name) values ($1, $2) returning id",
      [`merge-from-${suffix}`, `Merge From ${suffix}`],
    );
    const [into] = await query<{ id: string }>(
      "insert into category (slug, name) values ($1, $2) returning id",
      [`merge-into-${suffix}`, `Merge Into ${suffix}`],
    );

    await loginAs(page, ADMIN);
    await page.goto("/admin?tab=categories");
    await page.getByLabel("Source category").selectOption(from.id);
    await page.getByLabel("Target category").selectOption(into.id);
    await page.getByRole("button", { name: "Merge categories" }).click();
    await expect(page.getByRole("status")).toHaveText("Categories merged.");

    const [merged] = await query<{ merged_into_id: string }>(
      "select merged_into_id from category where id = $1",
      [from.id],
    );
    expect(merged.merged_into_id).toBe(into.id);
    const audit = await query<{ action: string }>(
      "select action from audit_log where target_id = $1",
      [from.id],
    );
    expect(audit.map((row) => row.action)).toEqual(["category.merge"]);
  });

  test("the status tab shows unavailable for Loki and Prometheus", async ({
    page,
  }) => {
    await loginAs(page, ADMIN);
    await page.goto("/admin");
    await page.getByRole("tab", { name: "Status" }).click();
    await expect(page.getByRole("heading", { name: "Queues" })).toBeVisible();
    for (const title of ["Recent errors", "Voyage usage, 24 hours"]) {
      const section = page.locator("section", {
        has: page.getByRole("heading", { name: title }),
      });
      await expect(section.getByText("unavailable")).toBeVisible();
    }
  });
});
