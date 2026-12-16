# Phase 2: Database schema, migrations, seed, and category and tag services

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: A migrated database with the 12 seeded categories and tested category and tag services.

## Phase Request
Define the full Drizzle schema from DESIGN.md, generate the first migration, add migrate and seed scripts, and build the shared service foundations: the `Actor` type, `AppError`, slug normalization, and the category and tag services.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-02/base`
- Prior State: Phase 1 done: Next.js 16.5.2 scaffold, Biome, Vitest projects unit and integration (integration env from root env-test.ts, .env.test keys override host env), Playwright (PLAYWRIGHT_BROWSERS_PATH=0, pnpm e2e:install), src/lib/env.ts getEnv (empty optional strings count as unset), src/lib/utils.ts cn, compose.yaml, compose.test.yaml (postgres-test 55432, seaweedfs-test 58333), Dockerfile, Caddyfile. drizzle-orm, drizzle-kit, pg, tsx are already installed.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Creates: `src/server/db/client.ts`: `export type Db = NodePgDatabase<typeof schema>`, `export function getDb(): Db`, `export function createDb(url: string): { db: Db; close: () => Promise<void> }`
- Creates: `src/server/db/migrate.ts`: `export async function runMigrations(url: string): Promise<void>`. It creates extensions `vector` and `pg_trgm` before migrations. Run as a script, it migrates `DATABASE_URL`.
- Creates: `src/server/db/seed.ts`: `export const SEED_CATEGORIES: readonly string[]` (Character, Vehicle, Animal, Architecture, Furniture, Props, Weapon, Clothing, Machine, Food, Nature, Abstract) and `export async function seedCategories(db: Db): Promise<void>` (idempotent).
- Creates: `src/server/services/types.ts`: `export type Channel = "web" | "rest" | "mcp"`, `export type Permission = "read" | "read+write"`, `export type Actor = { userId: string; role: "user" | "admin"; apiKeyId: string | null; permission: Permission; channel: Channel }`, `export type Page<T> = { items: T[]; nextCursor: string | null }`
- Creates: `src/server/services/errors.ts`: `export type AppErrorCode = "unauthorized" | "forbidden" | "not_found" | "invalid_input" | "conflict" | "payload_too_large" | "rate_limited" | "unavailable" | "internal"`, `export class AppError extends Error { constructor(code: AppErrorCode, message: string, details?: unknown) }`, `export function httpStatus(code: AppErrorCode): number`
- Creates: `src/server/services/slug.ts`: `export function toSlug(input: string): string` (lowercase, NFKD, strip diacritics, non-alphanumeric to `-`, trim, max 80 chars, throws `AppError("invalid_input")` on empty result)
- Creates: `src/server/services/categories.ts`: `export async function ensureCategory(db: Db, actor: Actor, name: string): Promise<Category>`, `export async function listCategories(db: Db): Promise<CategoryWithCount[]>`, `export async function getCategoryBySlug(db: Db, slug: string): Promise<Category>`, `export async function mergeCategories(db: Db, actor: Actor, fromId: string, intoId: string): Promise<void>`
- Creates: `src/server/services/tags.ts`: `export function normalizeTags(input: string[]): { slug: string; name: string }[]` (dedupe, max 20 tags, max 40 chars each), `export async function setModelTags(db: Db, modelId: string, tags: string[]): Promise<void>` (also updates `model.tags_text`), `export async function listTags(db: Db, opts: { limit: number }): Promise<TagWithCount[]>`
- Creates: `src/server/services/audit.ts`: `export async function audit(db: Db, actor: Actor, action: string, targetType: string, targetId: string): Promise<void>`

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
- Preserve: No HTTP routes. Better Auth tables are generated for Better Auth 1.7.30 with the api-key and admin plugins, but the auth instance is configured in Phase 3.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `drizzle.config.ts`, `drizzle/` (generated migration files), `src/server/db/schema.ts`, `src/server/db/auth-schema.ts`, `src/server/db/client.ts`, `src/server/db/migrate.ts`, `src/server/db/seed.ts`
- Create: `src/server/services/types.ts`, `src/server/services/errors.ts`, `src/server/services/slug.ts`, `src/server/services/categories.ts`, `src/server/services/tags.ts`, `src/server/services/audit.ts`
- Create: `tests/integration/helpers/db.ts`, `tests/unit/slug.test.ts`, `tests/integration/schema.test.ts`, `tests/integration/categories.test.ts`, `tests/integration/tags.test.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-02/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-02/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Tasks
task-1: Write `src/server/db/schema.ts` with every table, column, enum, unique constraint, and index in DESIGN.md "Data model", plus `model_media.status`. `model.search_tsv` is a generated `tsvector` column with text search config `simple` and weights title A, `tags_text` B, description C, prompt D, and a GIN index. Add a pg_trgm GIN index on `model.title`. `model_embedding.embedding` is `vector(1024)` with an HNSW `vector_cosine_ops` index. Generate `src/server/db/auth-schema.ts` with the Better Auth CLI for the api-key and admin plugins. Generate the migration with `pnpm db:generate`.
task-2: Write `client.ts`, `migrate.ts`, `seed.ts`, and `tests/integration/helpers/db.ts`. The helper creates a fresh database per test file from the test server, runs `runMigrations`, and drops it after the file.
task-3: Write `types.ts`, `errors.ts`, `slug.ts`, `audit.ts`, `categories.ts`, `tags.ts` test-first. `ensureCategory` returns the existing row when the slug exists. `mergeCategories` requires an admin, moves models, sets `merged_into_id`, and writes an audit row.

## Done When
- `runMigrations` on an empty database creates all tables, the `vector` and `pg_trgm` extensions, and the indexes.
- `seedCategories` run twice leaves exactly 12 categories.
- `ensureCategory(db, actor, "  vehicle ")` returns the seeded Vehicle row.
- `mergeCategories` by a non-admin throws `AppError("forbidden")`.
- `toSlug("Xe Hơi Đẹp")` returns `"xe-hoi-dep"`.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm vitest run --project unit tests/unit/slug.test.ts`
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/schema.test.ts tests/integration/categories.test.ts tests/integration/tags.test.ts`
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
- Schema matches DESIGN.md names and enums exactly.
- `notes` is not part of `search_tsv`.
- Migrations are generated files, not hand-edited, except an added `CREATE EXTENSION` if drizzle-kit cannot express it.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-02/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-02/journal.md`, then return that block and the matching status line from `erp.md`.
