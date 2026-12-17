import { expect, test } from "@playwright/test";

test("home page loads in dark theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Polyshelf" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

for (const [path, title] of [
  ["/privacy", "Privacy Policy"],
  ["/terms", "Terms of Service"],
] as const) {
  test(`${path} shows the legal page`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: title.split(" ")[0] }).click();
    await expect(page).toHaveURL(path);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
  });
}

test("/privacy describes Google user data", async ({ page }) => {
  await page.goto("/privacy");
  await expect(
    page.getByRole("heading", { name: "3. Google user data" }),
  ).toBeVisible();
  await expect(
    page.getByText("including the Limited Use requirements"),
  ).toBeVisible();
});

test("/privacy names request notes, request images, and server logs", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(page.getByText("Request notes.")).toBeVisible();
  await expect(page.getByText("Request images.")).toBeVisible();
  await expect(page.getByText("Server logs.", { exact: true })).toBeVisible();
  await expect(
    page.getByText("The note of a request stays private."),
  ).toBeVisible();
  await expect(
    page.getByText("Server logs never hold session cookies"),
  ).toBeVisible();
});
