import type { Page } from "@playwright/test";

/** Signs in through the test-only login route. It needs TEST_AUTH=1 on the server. */
export async function loginAs(
  page: Page,
  user: { email: string; name: string; role?: "user" | "admin" },
): Promise<void> {
  const response = await page.request.post("/api/test/login", {
    data: { role: "user", ...user },
  });
  if (!response.ok()) {
    throw new Error(`Test login failed with status ${response.status()}`);
  }
}
