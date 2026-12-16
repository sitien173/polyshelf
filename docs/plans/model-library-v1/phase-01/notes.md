<!-- refract-shared-version: 4.1.13 -->

# Phase 1 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- Wrote `package.json` by hand with the pinned versions. Added `clsx` 2.1.1, `tailwind-merge` 3.7.3, `tw-animate-css` 1.5.0, `postcss` 8.5.35, `@tailwindcss/postcss` 4.3.5, `@types/*`, `tsx` 4.23.16, `pg` 8.23.1, `drizzle-orm`, `drizzle-kit`. These versions exist on npm.
- Set `pnpm-workspace.yaml` `allowBuilds` for `esbuild`, `sharp`, `unrs-resolver`. pnpm 11.22.0 rejects `onlyBuiltDependencies`. pnpm also added `minimumReleaseAgeExclude` entries for `next@16.5.2` and `lucide-react@1.93.0`.
- Dark theme: `className="dark"` on `<html>` and dark `:root` tokens in `globals.css`.
- `components.json` uses style `base-nova`, the shadcn Base UI style. The shadcn CLI was not run. No component files exist yet.

### Spec deviations
- none

### Tradeoffs accepted
- `@base-ui/react` is installed but unused in this phase. The plan pins it.
- `src/app/globals.css` is excluded from Biome, because Biome does not parse Tailwind `@theme` and `@custom-variant` at-rules by default.

### Assumptions
- The shadcn CLI is not required to produce `components.json` and `cn`. Both files exist and match the CLI layout.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: none. Task 1 has no behavior test. `pnpm typecheck` and `pnpm lint` act as the checks.
  - GREEN: `pnpm typecheck` -> exit 0. `pnpm lint` -> exit 0.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- Vitest 5 `projects` config. Project `integration` loads `.env.test` through `process.loadEnvFile` and sets `fileParallelism: false`.
- `test:integration` passes `--passWithNoTests`.
- Playwright `webServer` runs `pnpm build && pnpm start` with `.env.test` values and `PORT=3100`.
- RED for `getEnv` came from a temporary inert stub of `src/lib/env.ts`. The real file was restored before GREEN.

### Spec deviations
- none

### Tradeoffs accepted
- `TEST_AUTH` is parsed to a boolean (`"1"` is true). The Interfaces text says only that `"1"` enables the helper.
- `ADMIN_EMAILS` is parsed to `string[]`.

### Assumptions
- `VOYAGE_API_KEY` set to an empty string fails validation. `.env.example` leaves it empty, so `.env` copies must remove or fill that line. Reviewer: confirm this is acceptable.

### Follow-ups for human
- Decide whether an empty `VOYAGE_API_KEY` should count as unset. Phase 1 does not decide it.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm test` (stub `getEnv` returning `{}`) -> `AssertionError: expected undefined to deeply equal []`, `AssertionError: expected [Function] to throw an error`, `Tests  5 failed (5)`.
  - GREEN: `pnpm test` -> `Test Files  1 passed (1)`, `Tests  5 passed (5)`.
  - RED: `pnpm test:integration` (test Postgres not running) -> `Error: connect ECONNREFUSED 127.0.0.1:55432`.
  - GREEN: `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration` -> `Test Files  1 passed (1)`, `Tests  1 passed (1)`.
  - E2E: `tests/e2e/smoke.spec.ts` was written. `pnpm test:e2e` was not run. The phase assigns it to the Coordinator. The dark class and placeholder were checked against the built image instead.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- SeaweedFS credentials come from `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` env. A startup shell writes `/tmp/s3.json` and runs `weed server -s3 -s3.config`.
- `env_file` uses `required: false` for `.env` in `app` and `worker`.
- `compose.test.yaml` uses `tmpfs` for data, with fixed fake credentials matching `.env.test`.
- Caddy gets `APP_DOMAIN` and `FILES_DOMAIN` through `environment` with defaults.

### Spec deviations
- none

### Tradeoffs accepted
- The SeaweedFS health check treats any HTTP status line from port 8333 as healthy.

### Assumptions
- The pgvector pg18 image stores data under `/var/lib/postgresql`. The volume mounts there.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: none. Config files have no behavior test. The first check is the config validation.
  - GREEN: `docker compose --env-file .env.example config --quiet` -> exit 0. `docker compose config --quiet` without `.env` -> exit 0. `docker compose -f compose.test.yaml config --quiet` -> exit 0. `docker compose -f compose.test.yaml up -d --wait` -> both services `Healthy`.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- Multi-stage build: `base`, `deps`, `build`, `prod-deps`, `runtime`. The runtime stage copies production `node_modules`, `src`, `package.json`, `tsconfig.json`, and the standalone output. The standalone `node_modules` is removed, so one dependency tree remains.
- Chromium installs with `node node_modules/playwright-core/cli.js install --with-deps chromium` into `/ms-playwright`.
- No `--mount` cache flags. The local Docker uses the classic builder, and `docker build -t model-library:check .` must work.
- `corepack prepare pnpm@11.22.0 --activate` runs at build time. This stops a pnpm download at each container start.
- Default `CMD` is `node server.js`. The `worker` service overrides it with `pnpm worker`.

### Spec deviations
- none

### Tradeoffs accepted
- The runtime image is large, because of Chromium and system packages. The phase requires them.

### Assumptions
- `src/worker/index.ts` is created in a later phase. The worker container fails until then.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `docker build -t model-library:check .` with `RUN --mount` -> `the --mount option requires BuildKit.` Exit 1. This is an environment failure, not a behavior test.
  - GREEN: `docker build -t model-library:check .` -> `Successfully tagged model-library:check`, exit 0.
  - Smoke: `docker run model-library:check` served `/` with `class="dark"`. `/ms-playwright` held `chromium-1259`. `pnpm -v` printed `11.22.0` with no download.
- Root cause (bugfix only): none

## Final checks
- `pnpm lint && pnpm typecheck && pnpm test` -> exit 0, `Tests  5 passed (5)`.
- `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration` -> exit 0, `Tests  1 passed (1)`.
- `docker build -t model-library:check .` -> exit 0.

## Fix 1

### Decisions made
- Scripts: added `e2e:install`. Prefixed `test:e2e` and `test:integration` with `PLAYWRIGHT_BROWSERS_PATH=0`. The Dockerfile keeps `/ms-playwright`.
- `start` script: `mkdir -p .next/standalone/.next && cp -r .next/static .next/standalone/.next/ && node .next/standalone/server.js`. The Docker image does not use this script. It runs `node server.js`.
- Playwright `webServer` env sets `HOSTNAME=0.0.0.0`, so a host `HOSTNAME` value cannot change the bind address.
- `next.config.ts` sets `outputFileTracingRoot` and `turbopack.root` from `import.meta.dirname`.
- `getEnv` drops empty-string entries from `process.env` before parsing. This covers every optional key and every key with a default. An empty required key still fails.
- Edited `playwright.config.ts` only for `HOSTNAME`. Ran `biome check --write`, which reformatted 2 files.

### Spec deviations
- none

### Tradeoffs accepted
- The `start` script uses `cp` and `mkdir`, so it needs a POSIX shell.

### Assumptions
- none

### Follow-ups for human
- `git status` shows `PLAN.md` as modified. The worker did not edit it.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm test` -> `FAIL tests/unit/env.test.ts > getEnv > treats empty strings as unset for optional keys`, `ZodError`, `Tests  1 failed | 6 passed (7)`.
  - GREEN: `pnpm test` -> `Tests  7 passed (7)`.
  - Item 1 GREEN: `pnpm e2e:install && pnpm test:e2e` -> Chromium installed under `node_modules/.../.local-browsers`, `1 passed`.
  - Item 2 GREEN: the e2e log has no `next start` warning and no `standalone` warning. `.next/standalone/.next/static` exists. The built image served a CSS asset with HTTP 200.
  - Item 3 GREEN: the e2e log has no workspace warning.
- Root cause (bugfix only): Item 1: the host variable `PLAYWRIGHT_BROWSERS_PATH=/bin/brave-browser` points at a file, so the install and the run failed. Item 2: `next start` ignores `output: standalone`. Item 3: Next.js inferred the root from a parent lockfile. Item 4: `z.coerce.number()` and `z.string().min(1)` reject `""`, and `.env.example` sets `VOYAGE_API_KEY=`.

## Fix 1 final checks
- `pnpm lint && pnpm typecheck && pnpm test` -> exit 0, `Tests  7 passed (7)`.
- `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration` -> exit 0, `Tests  1 passed (1)`.
- `pnpm e2e:install && pnpm test:e2e` -> exit 0, `1 passed`.
- `docker build -t model-library:check .` -> exit 0.

## Fix 2

### Decisions made
- New `tests/env-test.ts` exports `loadTestEnv()`. It reads `.env.test` with `util.parseEnv(readFileSync(...))` and returns every key.
- `vitest.config.ts` passes the full result as the `env` option of project `integration`. `playwright.config.ts` spreads it after `process.env` in the `webServer` env. Both local `process.loadEnvFile` helpers are removed.
- `tests/integration/smoke.test.ts` has a new test: `process.env.DATABASE_URL` equals the `.env.test` value.

### Spec deviations
- none

### Tradeoffs accepted
- The Playwright check cannot prove the override. The placeholder page does not read `DATABASE_URL`. The override rests on the shared helper and the spread order.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `DATABASE_URL='postgres://nobody:nothing@127.0.0.1:1/x' pnpm test:integration` (old config, new assertion) -> `AssertionError: expected 'postgres://nobody:nothing@127.0.0.1:1…' to be 'postgres://test:test@localhost:55432/…'`, `Error: connect ECONNREFUSED 127.0.0.1:1`, `Tests  2 failed (2)`.
  - GREEN: `DATABASE_URL='postgres://nobody:nothing@127.0.0.1:1/x' pnpm test:integration` -> `Tests  2 passed (2)`.
  - GREEN: `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration` -> `Tests  2 passed (2)`.
  - GREEN: `pnpm lint && pnpm typecheck && pnpm test` -> exit 0, `Tests  7 passed (7)`.
  - GREEN: `DATABASE_URL='postgres://nobody:nothing@127.0.0.1:1/x' pnpm test:e2e` -> `1 passed`.
- Root cause (bugfix only): `process.loadEnvFile` does not override variables that already exist. Each config kept only keys whose value changed, so a host value hid the `.env.test` value.

## Fix 3

### Decisions made
- Moved `tests/env-test.ts` to `env-test.ts` at the repository root. The path is inside the Docker build context. The `.env.test` path is now `resolve(import.meta.dirname, ".env.test")`.
- Updated imports in `vitest.config.ts`, `playwright.config.ts`, and `tests/integration/smoke.test.ts`. `.dockerignore` is unchanged.

### Spec deviations
- none

### Tradeoffs accepted
- A test helper now sits at the repository root and goes into the Docker build stage. The runtime image does not copy it.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `docker build --target build -t model-library:red .` -> `playwright.config.ts(2,29): error TS2307: Cannot find module './tests/env-test'`, `vitest.config.ts(3,29): error TS2307`, exit 1.
  - GREEN: `docker build -t model-library:check .` -> `Successfully tagged model-library:check`, exit 0.
  - GREEN: `docker compose -f compose.test.yaml up -d --wait && DATABASE_URL='postgres://nobody:nothing@127.0.0.1:1/x' pnpm test:integration` -> `Tests  2 passed (2)`.
  - GREEN: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` -> exit 0, `Tests  7 passed (7)`, `Compiled successfully`.
  - GREEN: `DATABASE_URL='postgres://nobody:nothing@127.0.0.1:1/x' pnpm test:e2e` -> `1 passed`.
- Root cause (bugfix only): `.dockerignore` excludes `tests`. `next build` type-checks every `**/*.ts` file, and the config files import a helper that the build context did not hold.
