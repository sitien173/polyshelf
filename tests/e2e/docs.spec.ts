import { expect, test } from "@playwright/test";

const TOOLS = [
  "search_models",
  "list_models",
  "get_model",
  "download_model",
  "request_new_model",
  "list_requests",
  "claim_request",
  "fulfill_request",
  "cancel_request",
  "upload_model",
  "complete_upload",
  "update_model",
  "delete_model",
  "list_categories",
  "create_category",
];

test("the docs page shows the MCP endpoint, all 15 tools, and a client config", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/docs");

  await expect(page.getByTestId("mcp-url")).toHaveText(
    "http://localhost:3100/api/mcp",
  );
  for (const name of TOOLS) {
    await expect(
      page
        .getByRole("listitem")
        .locator("code", { hasText: new RegExp(`^${name}$`) }),
    ).toHaveCount(1);
  }
  await expect(page.getByText("Bearer <YOUR_API_KEY>").first()).toBeVisible();
  await expect(
    page.getByRole("link", { name: "OpenAPI document" }),
  ).toHaveAttribute("href", "/api/v1/openapi.json");
  expect(errors).toEqual([]);
});
