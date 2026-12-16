# Phase 3: Authentication, actor resolution, API keys, and rate limits

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: Every later route can call one function to get the current `Actor` or an `AppError`.

## Phase Request
Configure Better Auth with Google sign-in, the api-key plugin, and the admin plugin. Resolve an `Actor` from a session cookie or from a Bearer API key. Add API key service functions, admin bootstrap from `ADMIN_EMAILS`, rate limiting, and a test-only login helper.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-03/base`
- Prior State: Phases 1 and 2 done. Phase 2 created src/server/db/{schema.ts (re-exports auth-schema.ts), auth-schema.ts (generated with `npx auth@1.7.30 generate` for api-key and admin plugins; apikey table uses reference_id and config_id), client.ts (getDb, createDb, Db), migrate.ts (runMigrations), seed.ts}, src/server/services/{types.ts (Actor, Permission, Channel, Page), errors.ts (AppError, httpStatus), slug.ts, categories.ts, tags.ts, audit.ts}, tests/integration/helpers/db.ts (setupTestDb creates a fresh test_<random> database per file). better-auth and @better-auth/api-key 1.7.30 are installed. The generated user.role column is nullable text: this phase must make every user get role "user" by default (and "admin" for ADMIN_EMAILS). Vitest integration env comes from .env.test via root env-test.ts. biome.json ignores drizzle/meta.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `Db`, `getDb` from Phase 2. `Actor`, `Permission`, `Channel`, `AppError` from Phase 2. `getEnv` from Phase 1.
- Creates: `src/server/auth/auth.ts`: `export const auth` (Better Auth instance). A user whose email is in `ADMIN_EMAILS` gets `role = "admin"` at sign-up and at each sign-in.
- Creates: `src/server/auth/actor.ts`: `export async function actorFromHeaders(headers: Headers, channel: Channel, opts: { allowSession: boolean }): Promise<Actor | null>`, `export function requireActor(actor: Actor | null, need: Permission): Actor` (throws `unauthorized` or `forbidden`), `export async function getWebActor(): Promise<Actor | null>` (server components and actions, channel `web`, permission `read+write`)
- Creates: `src/server/services/api-keys.ts`: `export async function createApiKey(actor: Actor, input: { name: string; permission: Permission; expiresInDays: number | null }): Promise<{ id: string; key: string; start: string }>`, `export async function listApiKeys(actor: Actor): Promise<ApiKeySummary[]>`, `export async function revokeApiKey(actor: Actor, id: string): Promise<void>`. Only channel `web` actors can manage keys.
- Creates: `src/server/auth/ip.ts`: `export function hashIp(headers: Headers): string` (salted SHA-256 of the first `x-forwarded-for` value set by Caddy)
- Creates: `src/server/auth/rate-limit.ts`: `export function checkRateLimit(bucket: "search_anon" | "upload" | "download" | "request" | "report", key: string): void` (in-memory token bucket, throws `AppError("rate_limited")`). Limits: `search_anon` 30 per minute, `upload` 60 per hour, `download` 120 per hour, `request` 30 per hour, `report` 20 per hour.
- Creates: `src/app/api/test/login/route.ts`: `POST` with `{ email, name, role }` creates or finds the user and sets a session cookie. Returns 404 unless test auth is enabled.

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
- Playwright browsers live inside `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`), because the host sets `PLAYWRIGHT_BROWSERS_PATH` to a system browser directory. `pnpm e2e:install` installs Chromium. `test:e2e` and `test:integration` set `PLAYWRIGHT_BROWSERS_PATH=0`.
- `pnpm test` runs the Vitest project `unit` (`tests/unit/**/*.test.ts`). `pnpm test:integration` runs the Vitest project `integration` (`tests/integration/**/*.test.ts`) against `compose.test.yaml` services. `pnpm test:e2e` runs Playwright (`tests/e2e/**/*.spec.ts`).
- `compose.test.yaml` exposes Postgres on host port 55432 and the SeaweedFS S3 API on host port 58333. `.env.test` holds matching fake values and is committed.
- Every service function takes `db: Db` as its first argument so that integration tests can pass a test database.
- Every service error is an `AppError` with a code from `AppErrorCode`.



## Invariants & Boundaries
- Preserve: Keys are hashed by the plugin. Never enable `disableKeyHashing`. The test login route exists only when `TEST_AUTH=1` and `NODE_ENV` is not `production`. No UI pages in this phase.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/server/auth/auth.ts`, `src/server/auth/actor.ts`, `src/server/auth/rate-limit.ts`, `src/server/auth/ip.ts`, `src/server/services/api-keys.ts`, `src/lib/auth-client.ts`
- Create: `src/app/api/auth/[...all]/route.ts`, `src/app/api/test/login/route.ts`
- Create: `tests/unit/rate-limit.test.ts`, `tests/unit/ip.test.ts`, `tests/integration/actor.test.ts`, `tests/integration/api-keys.test.ts`, `tests/integration/helpers/auth.ts`**Interfaces:**
- Uses: `Db`, `getDb` from Phase 2. `Actor`, `Permission`, `Channel`, `AppError` from Phase 2. `getEnv` from Phase 1.
- Creates: `src/server/auth/auth.ts`: `export const auth` (Better Auth instance). A user whose email is in `ADMIN_EMAILS` gets `role = "admin"` at sign-up and at each sign-in.
- Creates: `src/server/auth/actor.ts`: `export async function actorFromHeaders(headers: Headers, channel: Channel, opts: { allowSession: boolean }): Promise<Actor | null>`, `export function requireActor(actor: Actor | null, need: Permission): Actor` (throws `unauthorized` or `forbidden`), `export async function getWebActor(): Promise<Actor | null>` (server components and actions, channel `web`, permission `read+write`)
- Creates: `src/server/services/api-keys.ts`: `export async function createApiKey(actor: Actor, input: { name: string; permission: Permission; expiresInDays: number | null }): Promise<{ id: string; key: string; start: string }>`, `export async function listApiKeys(actor: Actor): Promise<ApiKeySummary[]>`, `export async function revokeApiKey(actor: Actor, id: string): Promise<void>`. Only channel `web` actors can manage keys.
- Creates: `src/server/auth/ip.ts`: `export function hashIp(headers: Headers): string` (salted SHA-256 of the first `x-forwarded-for` value set by Caddy)
- Creates: `src/server/auth/rate-limit.ts`: `export function checkRateLimit(bucket: "search_anon" | "upload" | "download" | "request" | "report", key: string): void` (in-memory token bucket, throws `AppError("rate_limited")`). Limits: `search_anon` 30 per minute, `upload` 60 per hour, `download` 120 per hour, `request` 30 per hour, `report` 20 per hour.
- Creates: `src/app/api/test/login/route.ts`: `POST` with `{ email, name, role }` creates or finds the user and sets a session cookie. Returns 404 unless test auth is enabled.

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-03/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-03/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Tasks
task-1: Configure `auth.ts` with the Drizzle adapter, Google social provider, `@better-auth/api-key` plugin with permissions mapped as `read` to `{ models: ["read"] }` and `read+write` to `{ models: ["read", "write"] }`, and the admin plugin. Mount `src/app/api/auth/[...all]/route.ts`. Write `src/lib/auth-client.ts` for the browser.
task-2: Write `actor.ts` and `api-keys.ts` test-first. A Bearer key resolves to its user and permission. A revoked or expired key returns `null`. With `allowSession: false`, a session cookie alone returns `null`. Keys in the query string are ignored.
task-3: Write `ip.ts`, `rate-limit.ts`, and the test login route test-first. Write `tests/integration/helpers/auth.ts` with `createTestUser(db, opts)` and `createTestApiKey(userId, permission)`.

## Done When
- `actorFromHeaders` with a valid `read` key returns an actor with permission `read`. `requireActor(actor, "read+write")` then throws `forbidden`.
- `listApiKeys` never returns the full key.
- A user in `ADMIN_EMAILS` has `role = "admin"` after the test login.
- The 31st anonymous search call within one minute throws `rate_limited`.
- `POST /api/test/login` returns 404 when `TEST_AUTH` is unset.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm vitest run --project unit tests/unit/rate-limit.test.ts tests/unit/ip.test.ts`
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/actor.test.ts tests/integration/api-keys.test.ts`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`:
  - `pnpm install --frozen-lockfile`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `docker compose -f compose.test.yaml up -d --wait`
  - `pnpm test:integration`
  - `pnpm build`
  - `docker compose --env-file .env.example config --quiet`

## Reviewer Checklist (the reviewer will inspect these)
- No log line prints a key or an auth header.
- Hashing stays enabled in the api-key plugin.
- The test login route cannot activate in production.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-03/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-03/journal.md`, then return that block and the matching status line from `erp.md`.
