# Phase 1: Project scaffold, tooling, and Compose baseline

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: An empty but buildable app with lint, typecheck, unit, integration, e2e, and build scripts, and a valid Compose setup.

## Phase Request
Create the Next.js 16 project with the pinned stack and the tooling that every later phase uses. Create the Dockerfile and both Compose files. After this phase every Verification Check command exists and passes.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-01/base`
- Prior State: Repository holds only docs/plans/model-library-v1 (DESIGN.md, PLAN.md, .handover.md). No package.json, no code. This phase creates the project.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Creates: `src/lib/env.ts`: `export type Env = z.infer<typeof envSchema>` and `export function getEnv(): Env`. It parses `process.env` once, lazily, with Zod. Keys: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS` (comma list, default empty), `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `VOYAGE_API_KEY` (optional), `IP_HASH_SALT`, `MAX_GLB_BYTES` (default 209715200), `MAX_EXTRA_FILE_BYTES` (default 209715200), `MAX_IMAGE_BYTES` (default 20971520), `USER_STORAGE_CAP_BYTES` (default 5368709120), `USER_DAILY_UPLOADS` (default 50), `TEST_AUTH` (`"1"` enables the test login helper, default off).
- Creates: `src/lib/utils.ts`: `export function cn(...inputs: ClassValue[]): string`
- Creates: package scripts `dev`, `build`, `start`, `lint` (`biome check .`), `format`, `typecheck` (`tsc --noEmit`), `test`, `test:integration`, `test:e2e`, `worker` (`tsx src/worker/index.ts`), `db:generate`, `db:migrate`, `db:seed`. Scripts `worker`, `db:migrate`, and `db:seed` point at files that later phases create.

### Plan-level scope, invariants, pinned versions, and shared conventions
## Outcome & Scope

Build the self-hosted 3D model library that DESIGN.md describes: a Next.js 16 app with web UI, REST API `/api/v1`, and MCP server `/api/mcp`, plus a worker container, Postgres with pgvector, SeaweedFS, and Caddy in Docker Compose.

**Preserved invariants for every phase:**
- Notes never go into embeddings and never go to Voyage AI or another external service.
- API keys are stored only as hashes and are shown once. Keys are read only from `Authorization: Bearer`. The MCP route never accepts session cookies.
- The system never stores raw IP addresses. Rate limits use a salted SHA-256 hash of the IP.
- All domain logic lives in `src/server/services/`. Pages, server actions, REST handlers, and MCP tools call these functions and contain no SQL.
- Tests never call the real Voyage AI API or Google OAuth.
- Workers never read, print, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` with fake values are in scope.
- No Tripo brand assets: no logo, name, images, or models.

**Pinned versions (verified on npm and Docker Hub on 2026-12-16):** `next` 16.5.2, `react` and `react-dom` 19.3.1, `typescript` 6.0.3 (not 7.x), `tailwindcss` 4.3.5, `better-auth` and `@better-auth/api-key` 1.7.30, `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `pg` 8.23.1, `pg-boss` 12.42.1, `@modelcontextprotocol/server` 2.5.0, `@google/model-viewer` 4.4.0, `@gltf-transform/core` 4.5.1, `gltf-validator` 2.0.0-dev.3.10, `sharp` 0.35.6, `@aws-sdk/client-s3` 3.1191.0, `zod` 4.6.7, `react-hook-form` 7.93.0, `@base-ui/react` 1.9.0, `lucide-react` 1.93.0, `@biomejs/biome` 2.6.11, `vitest` 5.1.2, `@playwright/test` and `playwright-core` 1.66.0. Images: `pgvector/pgvector:pg18`, `chrislusf/seaweedfs:4.58`, `caddy:2`, `node:24-bookworm-slim`. A worker may use a newer patch version. A worker must not change a major version.

**Out of scope:** every DESIGN.md non-goal. Also out of scope: CI pipelines, cloud deployment, and email sending.

**Plan rulings on DESIGN.md details:**
- `model_media` gets a `status` column (`pending | ready | rejected`) so that image uploads follow the same validation flow as files.
- "Featured" on the home page means public ready models with the highest `download_count`. "Popular now" chips are the 8 tags with the most public ready models.
- Voyage AI is called with `fetch` on `POST https://api.voyageai.com/v1/embeddings`. No Voyage SDK.
- The worker runs TypeScript through `tsx`.

## Shared Conventions

- Path alias `@/*` maps to `src/*`.
- `pnpm test` runs the Vitest project `unit` (`tests/unit/**/*.test.ts`). `pnpm test:integration` runs the Vitest project `integration` (`tests/integration/**/*.test.ts`) against `compose.test.yaml` services. `pnpm test:e2e` runs Playwright (`tests/e2e/**/*.spec.ts`).
- `compose.test.yaml` exposes Postgres on host port 55432 and the SeaweedFS S3 API on host port 58333. `.env.test` holds matching fake values and is committed.
- Every service function takes `db: Db` as its first argument so that integration tests can pass a test database.
- Every service error is an `AppError` with a code from `AppErrorCode`.



## Invariants & Boundaries
- Preserve: No domain logic, no database schema, no auth. The home page is a placeholder.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` (approves build scripts for `sharp`, `esbuild`, and other native dependencies), `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `biome.json`, `components.json`, `vitest.config.ts`, `playwright.config.ts`
- Create: `.gitignore`, `.dockerignore`, `.env.example`, `.env.test`, `Dockerfile`, `compose.yaml`, `compose.test.yaml`, `Caddyfile`
- Create: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/lib/utils.ts`, `src/lib/env.ts`
- Create: `tests/unit/env.test.ts`, `tests/integration/smoke.test.ts`, `tests/e2e/smoke.spec.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-01/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-01/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Tasks
task-1: Scaffold Next.js 16.5 with App Router, `src/` directory, Turbopack, React 19, TypeScript 6.0.3, Tailwind CSS v4 with CSS-first config in `src/app/globals.css`. Initialize shadcn/ui on Base UI with `components.json` and `cn`. Set `output: "standalone"` in `next.config.ts`.
task-2: Add Biome, Vitest with projects `unit` and `integration` (integration loads `.env.test`, runs files serially, and passes with no tests), and Playwright config. Playwright starts the app with `pnpm build && pnpm start` on port 3100 with `.env.test` values. Write `tests/unit/env.test.ts` for `getEnv` defaults and validation errors, `tests/integration/smoke.test.ts` that connects to the test Postgres and runs `select 1`, and `tests/e2e/smoke.spec.ts` that loads `/`.
task-3: Write `compose.yaml` with services `caddy`, `app`, `worker`, `postgres` (`pgvector/pgvector:pg18`), `seaweedfs` (`chrislusf/seaweedfs:4.58` in `server -s3` mode with an S3 identity config built from env), named volumes, health checks, and `env_file` entries for `.env` with `required: false` so that the config check passes without `.env`. Write `compose.test.yaml` with `postgres-test` and `seaweedfs-test` on the shared-convention ports, with health checks. Write a placeholder `Caddyfile` with `{$APP_DOMAIN}` to `app:3000` and `{$FILES_DOMAIN}` to `seaweedfs:8333`.
task-4: Write a multi-stage `Dockerfile` on `node:24-bookworm-slim` with pnpm. The runtime stage holds the Next.js standalone output, the full source needed by `tsx` for the worker, and Chromium from `playwright-core` with its system dependencies. `app` runs `node server.js`. `worker` runs `pnpm worker`.

## Done When
- Every Verification Check command below exits 0.
- `docker build -t model-library:check .` exits 0.
- `/` renders a placeholder page in dark theme.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm lint && pnpm typecheck && pnpm test`
  - `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`:
  - `pnpm install --frozen-lockfile`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `docker compose -f compose.test.yaml up -d --wait`
  - `pnpm test:integration`
  - `pnpm build`
  - `docker compose --env-file .env.example config --quiet`
  - `docker build -t model-library:check .`
  - `pnpm exec playwright install chromium`
  - `pnpm test:e2e`

## Reviewer Checklist (the reviewer will inspect these)
- Versions match the pinned list. TypeScript is 6.x.
- `.env` is in `.gitignore`. `.env.example` and `.env.test` hold no real secret.
- SeaweedFS S3 credentials come from env, not from committed values, in `compose.yaml`.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-01/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-01/journal.md`, then return that block and the matching status line from `erp.md`.
