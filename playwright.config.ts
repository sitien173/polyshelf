import { defineConfig } from "@playwright/test";
import { loadTestEnv } from "./env-test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: { baseURL: "http://localhost:3100" },
  webServer: {
    // Migrates and seeds the test database, builds the app, and runs the worker
    // beside the standalone server. The shell stops the worker on exit.
    command:
      "pnpm db:migrate && pnpm db:seed:demo && pnpm build && (pnpm worker & worker=$!; trap 'kill $worker' EXIT INT TERM; pnpm start)",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
      ...loadTestEnv(),
      PORT: "3100",
      HOSTNAME: "0.0.0.0",
    },
  },
});
