import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { loadTestEnv } from "./env-test";

const alias = { "@": resolve(import.meta.dirname, "src") };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          // Tests never call Voyage AI, so a host key must not reach them.
          env: { VOYAGE_API_KEY: "" },
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          env: loadTestEnv(),
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
