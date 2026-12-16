# 3D Model Library v1 Plan

**Design:** [DESIGN.md](DESIGN.md)
**Context key:** `model-library-v1`
**Base:** `refs/plans/model-library-v1/base` (`42a56f83e3596715ac75d4112b8b0bed83e43a8a`)
**Commit:** `feat: build 3D model library v1 with web UI, REST API, and MCP server`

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

## Baseline Evidence

At plan base `42a56f8` the repository holds no `package.json`.
- `pnpm lint`: fails, exit 2. pnpm runs an unrelated system `lint` binary because no script exists.
- `pnpm test`: fails, exit 1. No `package.json`.
- All other Verification Checks fail for the same reason. Phase 1 repairs the baseline.

## Shared Conventions

- Path alias `@/*` maps to `src/*`.
- Playwright browsers live inside `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`), because the host sets `PLAYWRIGHT_BROWSERS_PATH` to a system browser directory. `pnpm e2e:install` installs Chromium. `test:e2e` and `test:integration` set `PLAYWRIGHT_BROWSERS_PATH=0`.
- `pnpm test` runs the Vitest project `unit` (`tests/unit/**/*.test.ts`). `pnpm test:integration` runs the Vitest project `integration` (`tests/integration/**/*.test.ts`) against `compose.test.yaml` services. `pnpm test:e2e` runs Playwright (`tests/e2e/**/*.spec.ts`).
- `compose.test.yaml` exposes Postgres on host port 55432 and the SeaweedFS S3 API on host port 58333. `.env.test` holds matching fake values and is committed.
- Every service function takes `db: Db` as its first argument so that integration tests can pass a test database.
- Every service error is an `AppError` with a code from `AppErrorCode`.

### Phase 1: Project scaffold, tooling, and Compose baseline

**Phase Request:** Create the Next.js 16 project with the pinned stack and the tooling that every later phase uses. Create the Dockerfile and both Compose files. After this phase every Verification Check command exists and passes.
**Goal:** An empty but buildable app with lint, typecheck, unit, integration, e2e, and build scripts, and a valid Compose setup.
**Depends on:** none
**Invariants & Boundaries:** No domain logic, no database schema, no auth. The home page is a placeholder.
**Files:**
- Create: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` (approves build scripts for `sharp`, `esbuild`, and other native dependencies), `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `biome.json`, `components.json`, `vitest.config.ts`, `playwright.config.ts`
- Create: `.gitignore`, `.dockerignore`, `.env.example`, `.env.test`, `Dockerfile`, `compose.yaml`, `compose.test.yaml`, `Caddyfile`
- Create: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/lib/utils.ts`, `src/lib/env.ts`
- Create: `tests/unit/env.test.ts`, `tests/integration/smoke.test.ts`, `tests/e2e/smoke.spec.ts`
**Interfaces:**
- Creates: `src/lib/env.ts`: `export type Env = z.infer<typeof envSchema>` and `export function getEnv(): Env`. It parses `process.env` once, lazily, with Zod. Keys: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS` (comma list, default empty), `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `VOYAGE_API_KEY` (optional), `IP_HASH_SALT`, `MAX_GLB_BYTES` (default 209715200), `MAX_EXTRA_FILE_BYTES` (default 209715200), `MAX_IMAGE_BYTES` (default 20971520), `USER_STORAGE_CAP_BYTES` (default 5368709120), `USER_DAILY_UPLOADS` (default 50), `TEST_AUTH` (`"1"` enables the test login helper, default off).
- Creates: `src/lib/utils.ts`: `export function cn(...inputs: ClassValue[]): string`
- Creates: package scripts `dev`, `build`, `start`, `lint` (`biome check .`), `format`, `typecheck` (`tsc --noEmit`), `test`, `test:integration`, `test:e2e`, `e2e:install` (`PLAYWRIGHT_BROWSERS_PATH=0 playwright install chromium`), `worker` (`tsx src/worker/index.ts`), `db:generate`, `db:migrate`, `db:seed`. Scripts `worker`, `db:migrate`, and `db:seed` point at files that later phases create.
**Tasks:**
1. Scaffold Next.js 16.5 with App Router, `src/` directory, Turbopack, React 19, TypeScript 6.0.3, Tailwind CSS v4 with CSS-first config in `src/app/globals.css`. Initialize shadcn/ui on Base UI with `components.json` and `cn`. Set `output: "standalone"` in `next.config.ts`.
2. Add Biome, Vitest with projects `unit` and `integration` (integration loads `.env.test`, runs files serially, and passes with no tests), and Playwright config. Playwright starts the app with `pnpm build && pnpm start` on port 3100 with `.env.test` values. Write `tests/unit/env.test.ts` for `getEnv` defaults and validation errors, `tests/integration/smoke.test.ts` that connects to the test Postgres and runs `select 1`, and `tests/e2e/smoke.spec.ts` that loads `/`.
3. Write `compose.yaml` with services `caddy`, `app`, `worker`, `postgres` (`pgvector/pgvector:pg18`), `seaweedfs` (`chrislusf/seaweedfs:4.58` in `server -s3` mode with an S3 identity config built from env), named volumes, health checks, and `env_file` entries for `.env` with `required: false` so that the config check passes without `.env`. Write `compose.test.yaml` with `postgres-test` and `seaweedfs-test` on the shared-convention ports, with health checks. Write a placeholder `Caddyfile` with `{$APP_DOMAIN}` to `app:3000` and `{$FILES_DOMAIN}` to `seaweedfs:8333`.
4. Write a multi-stage `Dockerfile` on `node:24-bookworm-slim` with pnpm. The runtime stage holds the Next.js standalone output, the full source needed by `tsx` for the worker, and Chromium from `playwright-core` with its system dependencies. `app` runs `node server.js`. `worker` runs `pnpm worker`.
**Acceptance Criteria:**
- Every Verification Check command below exits 0.
- `docker build -t model-library:check .` exits 0.
- `/` renders a placeholder page in dark theme.
**Reviewer Checklist:**
- Versions match the pinned list. TypeScript is 6.x.
- `.env` is in `.gitignore`. `.env.example` and `.env.test` hold no real secret.
- SeaweedFS S3 credentials come from env, not from committed values, in `compose.yaml`.
**Worker Checks:**
- `pnpm lint && pnpm typecheck && pnpm test`
- `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`
- `docker build -t model-library:check .`
- `pnpm e2e:install`
- `pnpm test:e2e`

### Phase 2: Database schema, migrations, seed, and category and tag services

**Phase Request:** Define the full Drizzle schema from DESIGN.md, generate the first migration, add migrate and seed scripts, and build the shared service foundations: the `Actor` type, `AppError`, slug normalization, and the category and tag services.
**Goal:** A migrated database with the 12 seeded categories and tested category and tag services.
**Depends on:** Phase 1
**Invariants & Boundaries:** No HTTP routes. Better Auth tables are generated for Better Auth 1.7.30 with the api-key and admin plugins, but the auth instance is configured in Phase 3.
**Files:**
- Create: `drizzle.config.ts`, `drizzle/` (generated migration files), `src/server/db/schema.ts`, `src/server/db/auth-schema.ts`, `src/server/db/client.ts`, `src/server/db/migrate.ts`, `src/server/db/seed.ts`
- Create: `src/server/services/types.ts`, `src/server/services/errors.ts`, `src/server/services/slug.ts`, `src/server/services/categories.ts`, `src/server/services/tags.ts`, `src/server/services/audit.ts`
- Create: `tests/integration/helpers/db.ts`, `tests/unit/slug.test.ts`, `tests/integration/schema.test.ts`, `tests/integration/categories.test.ts`, `tests/integration/tags.test.ts`
**Interfaces:**
- Creates: `src/server/db/client.ts`: `export type Db = NodePgDatabase<typeof schema>`, `export function getDb(): Db`, `export function createDb(url: string): { db: Db; close: () => Promise<void> }`
- Creates: `src/server/db/migrate.ts`: `export async function runMigrations(url: string): Promise<void>`. It creates extensions `vector` and `pg_trgm` before migrations. Run as a script, it migrates `DATABASE_URL`.
- Creates: `src/server/db/seed.ts`: `export const SEED_CATEGORIES: readonly string[]` (Character, Vehicle, Animal, Architecture, Furniture, Props, Weapon, Clothing, Machine, Food, Nature, Abstract) and `export async function seedCategories(db: Db): Promise<void>` (idempotent).
- Creates: `src/server/services/types.ts`: `export type Channel = "web" | "rest" | "mcp"`, `export type Permission = "read" | "read+write"`, `export type Actor = { userId: string; role: "user" | "admin"; apiKeyId: string | null; permission: Permission; channel: Channel }`, `export type Page<T> = { items: T[]; nextCursor: string | null }`
- Creates: `src/server/services/errors.ts`: `export type AppErrorCode = "unauthorized" | "forbidden" | "not_found" | "invalid_input" | "conflict" | "payload_too_large" | "rate_limited" | "unavailable" | "internal"`, `export class AppError extends Error { constructor(code: AppErrorCode, message: string, details?: unknown) }`, `export function httpStatus(code: AppErrorCode): number`
- Creates: `src/server/services/slug.ts`: `export function toSlug(input: string): string` (lowercase, NFKD, strip diacritics, non-alphanumeric to `-`, trim, max 80 chars, throws `AppError("invalid_input")` on empty result)
- Creates: `src/server/services/categories.ts`: `export async function ensureCategory(db: Db, actor: Actor, name: string): Promise<Category>`, `export async function listCategories(db: Db): Promise<CategoryWithCount[]>`, `export async function getCategoryBySlug(db: Db, slug: string): Promise<Category>`, `export async function mergeCategories(db: Db, actor: Actor, fromId: string, intoId: string): Promise<void>`
- Creates: `src/server/services/tags.ts`: `export function normalizeTags(input: string[]): { slug: string; name: string }[]` (dedupe, max 20 tags, max 40 chars each), `export async function setModelTags(db: Db, modelId: string, tags: string[]): Promise<void>` (also updates `model.tags_text`), `export async function listTags(db: Db, opts: { limit: number }): Promise<TagWithCount[]>`
- Creates: `src/server/services/audit.ts`: `export async function audit(db: Db, actor: Actor, action: string, targetType: string, targetId: string): Promise<void>`
**Tasks:**
1. Write `src/server/db/schema.ts` with every table, column, enum, unique constraint, and index in DESIGN.md "Data model", plus `model_media.status`. `model.search_tsv` is a generated `tsvector` column with text search config `simple` and weights title A, `tags_text` B, description C, prompt D, and a GIN index. Add a pg_trgm GIN index on `model.title`. `model_embedding.embedding` is `vector(1024)` with an HNSW `vector_cosine_ops` index. Generate `src/server/db/auth-schema.ts` with the Better Auth CLI for the api-key and admin plugins. Generate the migration with `pnpm db:generate`.
2. Write `client.ts`, `migrate.ts`, `seed.ts`, and `tests/integration/helpers/db.ts`. The helper creates a fresh database per test file from the test server, runs `runMigrations`, and drops it after the file.
3. Write `types.ts`, `errors.ts`, `slug.ts`, `audit.ts`, `categories.ts`, `tags.ts` test-first. `ensureCategory` returns the existing row when the slug exists. `mergeCategories` requires an admin, moves models, sets `merged_into_id`, and writes an audit row.
**Acceptance Criteria:**
- `runMigrations` on an empty database creates all tables, the `vector` and `pg_trgm` extensions, and the indexes.
- `seedCategories` run twice leaves exactly 12 categories.
- `ensureCategory(db, actor, "  vehicle ")` returns the seeded Vehicle row.
- `mergeCategories` by a non-admin throws `AppError("forbidden")`.
- `toSlug("Xe Hơi Đẹp")` returns `"xe-hoi-dep"`.
**Reviewer Checklist:**
- Schema matches DESIGN.md names and enums exactly.
- `notes` is not part of `search_tsv`.
- Migrations are generated files, not hand-edited, except an added `CREATE EXTENSION` if drizzle-kit cannot express it.
**Worker Checks:**
- `pnpm vitest run --project unit tests/unit/slug.test.ts`
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/schema.test.ts tests/integration/categories.test.ts tests/integration/tags.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 3: Authentication, actor resolution, API keys, and rate limits

**Phase Request:** Configure Better Auth with Google sign-in, the api-key plugin, and the admin plugin. Resolve an `Actor` from a session cookie or from a Bearer API key. Add API key service functions, admin bootstrap from `ADMIN_EMAILS`, rate limiting, and a test-only login helper.
**Goal:** Every later route can call one function to get the current `Actor` or an `AppError`.
**Depends on:** Phase 2
**Invariants & Boundaries:** Keys are hashed by the plugin. Never enable `disableKeyHashing`. The test login route exists only when `TEST_AUTH=1` and the `BETTER_AUTH_URL` host is `localhost` or `127.0.0.1`. `next build` inlines `NODE_ENV=production`, so the route must not depend on `NODE_ENV`. `compose.yaml` and the Dockerfile never set `TEST_AUTH`. No UI pages in this phase.
**Files:**
- Create: `src/server/auth/auth.ts`, `src/server/auth/actor.ts`, `src/server/auth/rate-limit.ts`, `src/server/auth/ip.ts`, `src/server/services/api-keys.ts`, `src/lib/auth-client.ts`
- Create: `src/app/api/auth/[...all]/route.ts`, `src/app/api/test/login/route.ts`
- Create: `tests/unit/rate-limit.test.ts`, `tests/unit/ip.test.ts`, `tests/integration/actor.test.ts`, `tests/integration/api-keys.test.ts`, `tests/integration/helpers/auth.ts`**Interfaces:**
- Uses: `Db`, `getDb` from Phase 2. `Actor`, `Permission`, `Channel`, `AppError` from Phase 2. `getEnv` from Phase 1.
- Creates: `src/server/auth/auth.ts`: `export const auth` (Better Auth instance). A user whose email is in `ADMIN_EMAILS` gets `role = "admin"` at sign-up and at each sign-in.
- Creates: `src/server/auth/actor.ts`: `export async function actorFromHeaders(headers: Headers, channel: Channel, opts: { allowSession: boolean }): Promise<Actor | null>`, `export function requireActor(actor: Actor | null, need: Permission): Actor` (throws `unauthorized` or `forbidden`), `export async function getWebActor(): Promise<Actor | null>` (server components and actions, channel `web`, permission `read+write`)
- Creates: `src/server/services/api-keys.ts`: `export async function createApiKey(actor: Actor, input: { name: string; permission: Permission; expiresInDays: number | null }): Promise<{ id: string; key: string; start: string }>`, `export async function listApiKeys(actor: Actor): Promise<ApiKeySummary[]>`, `export async function revokeApiKey(actor: Actor, id: string): Promise<void>`. Only channel `web` actors can manage keys.
- Creates: `src/server/auth/ip.ts`: `export function hashIp(headers: Headers): string` (salted SHA-256 of the first `x-forwarded-for` value set by Caddy)
- Creates: `src/server/auth/rate-limit.ts`: `export function checkRateLimit(bucket: "search_anon" | "upload" | "download" | "request" | "report", key: string): void` (in-memory sliding window per bucket and key with a bounded map, throws `AppError("rate_limited")`). Limits: `search_anon` 30 per minute, `upload` 60 per hour, `download` 120 per hour, `request` 30 per hour, `report` 20 per hour.
- Creates: `src/app/api/test/login/route.ts`: `POST` with `{ email, name, role }` creates or finds the user and sets a session cookie. Returns 404 unless `TEST_AUTH=1` and the `BETTER_AUTH_URL` host is `localhost` or `127.0.0.1`.
**Tasks:**
1. Configure `auth.ts` with the Drizzle adapter, Google social provider, `@better-auth/api-key` plugin with permissions mapped as `read` to `{ models: ["read"] }` and `read+write` to `{ models: ["read", "write"] }`, and the admin plugin. Mount `src/app/api/auth/[...all]/route.ts`. Write `src/lib/auth-client.ts` for the browser.
2. Write `actor.ts` and `api-keys.ts` test-first. A Bearer key resolves to its user and permission. A revoked or expired key returns `null`. With `allowSession: false`, a session cookie alone returns `null`. Keys in the query string are ignored.
3. Write `ip.ts`, `rate-limit.ts`, and the test login route test-first. Write `tests/integration/helpers/auth.ts` with `createTestUser(db, opts)` and `createTestApiKey(userId, permission)`.
**Acceptance Criteria:**
- `actorFromHeaders` with a valid `read` key returns an actor with permission `read`. `requireActor(actor, "read+write")` then throws `forbidden`.
- `listApiKeys` never returns the full key.
- A user in `ADMIN_EMAILS` has `role = "admin"` after the test login.
- The 31st anonymous search call within one minute throws `rate_limited`.
- `POST /api/test/login` returns 404 when `TEST_AUTH` is unset.
**Reviewer Checklist:**
- No log line prints a key or an auth header.
- Hashing stays enabled in the api-key plugin.
- The test login route cannot activate in production.
**Worker Checks:**
- `pnpm vitest run --project unit tests/unit/rate-limit.test.ts tests/unit/ip.test.ts`
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/actor.test.ts tests/integration/api-keys.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 4: Storage, model CRUD, uploads, and downloads

**Phase Request:** Add the S3 storage adapter for SeaweedFS, the pg-boss queue client, and the model, file, and download services. Users and agents create, edit, list, get, and soft-delete their own models, request presigned upload URLs, mark uploads complete, and get presigned download URLs.
**Goal:** The full model lifecycle works at the service layer against real Postgres and SeaweedFS, up to the point where the worker takes over.
**Depends on:** Phase 3
**Invariants & Boundaries:** Uploads go only to `staging/`. Presigned PUT expires in 900 seconds, presigned GET in 300 seconds. Presigned URLs use `S3_PUBLIC_ENDPOINT`. Download responses set `Content-Disposition: attachment`. No URL import. Hidden and soft-deleted models are visible only to the owner and admins. Unlisted models never appear in `listModels` unless the viewer is the owner listing their own models.
**Files:**
- Create: `src/server/storage/s3.ts`, `src/server/queue/boss.ts`, `src/server/queue/jobs.ts`
- Modify: `package.json`, `pnpm-lock.yaml` (add pg-boss, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner)
- Create: `src/server/services/models.ts`, `src/server/services/files.ts`, `src/server/services/downloads.ts`, `src/server/services/schemas.ts`
- Create: `tests/integration/helpers/storage.ts`, `tests/integration/models.test.ts`, `tests/integration/files.test.ts`, `tests/integration/downloads.test.ts`, `tests/unit/schemas.test.ts`
**Interfaces:**
- Uses: `Db`, `Actor`, `AppError`, `Page`, `ensureCategory`, `setModelTags`, `audit`, `toSlug` from Phase 2. `checkRateLimit` from Phase 3.
- Creates: `src/server/storage/s3.ts`: `export interface Storage { presignPut(key: string, contentType: string, expiresIn: number): Promise<string>; presignGet(key: string, downloadName: string, expiresIn: number): Promise<string>; head(key: string): Promise<{ size: number } | null>; getBuffer(key: string): Promise<Buffer>; put(key: string, body: Buffer, contentType: string): Promise<void>; move(from: string, to: string): Promise<void>; remove(key: string): Promise<void>; listOlderThan(prefix: string, olderThan: Date): Promise<string[]> }`, `export function getStorage(): Storage`, `export function createStorage(cfg: StorageConfig): Storage`
- Creates: `src/server/queue/jobs.ts`: `export const JOBS = { validateUpload: "validate-upload", embedModel: "embed-model", renderThumbnail: "render-thumbnail", cleanupStaging: "cleanup-staging", purgeDeleted: "purge-deleted" } as const`, `export type JobPayloads = { "validate-upload": { modelId: string; uploadId: string; target: "file" | "media" }; "embed-model": { modelId: string }; "render-thumbnail": { modelId: string }; "cleanup-staging": Record<string, never>; "purge-deleted": Record<string, never> }`
- Creates: `src/server/queue/boss.ts`: `export async function getBoss(): Promise<PgBoss>`, `export async function enqueue<N extends keyof JobPayloads>(name: N, payload: JobPayloads[N], opts?: { singletonKey?: string }): Promise<void>`, `export type Enqueue = typeof enqueue`
- Creates: `src/server/services/schemas.ts`: Zod 4 schemas `createModelInput`, `updateModelInput`, `listModelsQuery`, `createUploadInput`, `downloadQuery` and their inferred types. `createModelInput` requires `title` (1 to 120 chars). Optional: `description` (max 2000), `prompt` (max 4000), `notes` (max 4000), `tags`, `category` (name), `license`, `visibility`.
- Creates: `src/server/services/models.ts`: `export async function createModel(db: Db, actor: Actor, input: CreateModelInput): Promise<ModelDetail>`, `export async function updateModel(db: Db, actor: Actor, idOrSlug: string, input: UpdateModelInput, deps: { enqueue: Enqueue }): Promise<ModelDetail>`, `export async function deleteModel(db: Db, actor: Actor, idOrSlug: string): Promise<void>`, `export async function getModel(db: Db, viewer: Actor | null, idOrSlug: string): Promise<ModelDetail>`, `export async function listModels(db: Db, viewer: Actor | null, query: ListModelsQuery): Promise<Page<ModelCard>>`, `export async function setModelHidden(db: Db, actor: Actor, idOrSlug: string, hidden: boolean): Promise<void>`. `ModelDetail` holds every DESIGN.md field, owner name, category, tags, files, media with presigned GET URLs for images, stats, license, visibility, status, timestamps. `ModelCard` holds id, slug, title, thumbnail URL, category, owner name, download count.
- Creates: `src/server/services/files.ts`: `export async function createUpload(db: Db, storage: Storage, actor: Actor, modelIdOrSlug: string, input: CreateUploadInput): Promise<{ uploadId: string; target: "file" | "media"; uploadUrl: string; method: "PUT"; headers: Record<string, string>; expiresAt: string }>`, `export async function completeUpload(db: Db, storage: Storage, actor: Actor, modelIdOrSlug: string, uploadId: string, deps: { enqueue: Enqueue }): Promise<{ status: "processing" }>`. `CreateUploadInput` is `{ kind: "glb" | "fbx" | "obj" | "stl" | "usdz" | "zip" | "image"; filename: string; sizeBytes: number; contentType: string; role?: "reference" | "gallery" | "thumbnail" }`.
- Creates: `src/server/services/downloads.ts`: `export async function createDownload(db: Db, storage: Storage, actor: Actor, modelIdOrSlug: string, format: FileKind): Promise<{ url: string; expiresAt: string; sizeBytes: number; sha256: string | null; filename: string }>`
**Tasks:**
1. Write `s3.ts` with `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` using path-style addressing. Ensure the bucket exists on first use. Write `boss.ts` and `jobs.ts`. Write `tests/integration/helpers/storage.ts` against the test SeaweedFS.
2. Write `schemas.ts` and `models.ts` test-first. A new model starts as `draft`. Owners and admins edit and delete. Edits that change title, description, tags, or prompt enqueue `embed-model` with `singletonKey` equal to the model id. Slugs are `toSlug(title)` plus the first 8 characters of the id. `listModels` supports `category`, `tag`, `owner` (`"me"` or a user id), `sort` (`newest | downloads`), `cursor`, `limit` (1 to 60, default 24), and returns only `ready`, `public`, not hidden, not deleted models unless the owner rule applies.
3. Write `files.ts` test-first. `createUpload` checks the size caps from `getEnv()`, the per-user storage cap, the daily upload cap, and `checkRateLimit("upload", actor.userId)`. It inserts a `pending` row with key `staging/<modelId>/<uploadId>/<safe filename>`. A second file of the same kind replaces the old row after validation. `completeUpload` calls `storage.head`, deletes the object and rejects with `payload_too_large` when it exceeds the declared or capped size, sets the model to `processing` for a GLB, and enqueues `validate-upload`.
4. Write `downloads.ts` test-first. It requires an actor, checks `checkRateLimit("download", actor.userId)`, requires a `ready` file of the requested format, inserts `download_event` with the actor channel and key id, increments `download_count`, and returns a presigned GET with the filename `<model slug>.<ext>`.
**Acceptance Criteria:**
- A user creates a model with only a title. The model is `draft` and has no category.
- A second user cannot update or delete it (`forbidden`). An admin can.
- `createUpload` with `sizeBytes` above `MAX_GLB_BYTES` throws `payload_too_large`.
- Upload to the presigned URL, then `completeUpload`, leaves the file `pending`, the model `processing`, and one `validate-upload` job queued.
- `createDownload` without an actor throws `unauthorized`. With an actor it records one `download_event` and increments `download_count` by 1.
- `listModels` for an anonymous viewer excludes draft, hidden, unlisted, and deleted models.
**Reviewer Checklist:**
- The storage key uses a sanitized filename. No path traversal.
- No service builds SQL by string concatenation with user input.
- `notes` is never part of an enqueued payload or an embedding input.
**Worker Checks:**
- `pnpm vitest run --project unit tests/unit/schemas.test.ts`
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/models.test.ts tests/integration/files.test.ts tests/integration/downloads.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 5: Worker, file validation, mesh stats, images, thumbnails, and cleanup

**Phase Request:** Create the worker process that consumes the pg-boss jobs from Phase 4. Validate GLB, extra files, and images, extract mesh stats, re-encode images, render thumbnails in headless Chromium, and clean up staging objects and soft-deleted models.
**Goal:** An uploaded GLB becomes a `ready` model with stats and a thumbnail, and invalid files end `rejected` with a validation report.
**Depends on:** Phase 4
**Invariants & Boundaries:** The worker never unpacks ZIP or USDZ files. Thumbnail rendering blocks all network requests except the local GLB and the local model-viewer script. SVG images are rejected. The `embed-model` handler is a registered stub that Phase 6 fills.
**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` (add `@gltf-transform/core`, `gltf-validator`, `sharp`, `playwright-core`, `@google/model-viewer` at pinned versions)
- Modify: `src/server/services/files.ts` (only for the Phase 4 debt items)
- Create: `src/worker/index.ts`, `src/worker/jobs/validate-upload.ts`, `src/worker/jobs/render-thumbnail.ts`, `src/worker/jobs/cleanup.ts`, `src/worker/jobs/embed-model.ts`
- Create: `src/worker/glb/validate.ts`, `src/worker/glb/stats.ts`, `src/worker/files/sniff.ts`, `src/worker/images.ts`, `src/worker/render/thumbnail.ts`, `src/worker/render/viewer.html`
- Create: `tests/fixtures/README.md`, `tests/fixtures/cube.glb`, `tests/fixtures/chair.glb`, `tests/fixtures/external-uri.glb`, `tests/fixtures/not-a-glb.glb`, `tests/fixtures/reference.png`, `tests/fixtures/evil.svg`, `scripts/make-fixtures.ts`
- Create: `tests/unit/glb-validate.test.ts`, `tests/unit/glb-stats.test.ts`, `tests/unit/sniff.test.ts`, `tests/unit/images.test.ts`, `tests/integration/worker-validate.test.ts`, `tests/integration/thumbnail.test.ts`
**Interfaces:**
- Uses: `JOBS`, `JobPayloads`, `getBoss`, `enqueue` from Phase 4. `Storage`, `getStorage` from Phase 4. `Db` from Phase 2.
- Creates: `src/worker/glb/validate.ts`: `export async function validateGlb(buf: Buffer, limits: { maxTextureSize: number; maxVertices: number }): Promise<{ ok: boolean; report: GlbReport }>` (magic `glTF`, version 2, declared length equals buffer length, gltf-validator has no errors, no external `uri` in buffers or images, texture size and vertex limits; defaults 8192 and 5000000)
- Creates: `src/worker/glb/stats.ts`: `export async function glbStats(buf: Buffer): Promise<ModelStats>` where `ModelStats = { vertices: number; triangles: number; materials: number; textures: number; bbox: { x: number; y: number; z: number }; sizeBytes: number }`
- Creates: `src/worker/files/sniff.ts`: `export function sniffFile(kind: FileKind, filename: string, head: Buffer): { ok: boolean; reason?: string }` (extension check, magic bytes for zip, usdz (zip), fbx binary header, stl ascii or binary, obj text)
- Creates: `src/worker/images.ts`: `export async function reencodeImage(buf: Buffer): Promise<{ webp: Buffer; width: number; height: number }>` (sharp, strips metadata, rejects SVG and non-raster input, max 4096 px side)
- Creates: `src/worker/render/thumbnail.ts`: `export async function renderThumbnail(glb: Buffer): Promise<Buffer>` (1024 by 1024 WebP)
- Creates: `src/worker/index.ts`: `export async function startWorker(): Promise<{ stop: () => Promise<void> }>`. It registers handlers for every `JOBS` name and schedules `cleanup-staging` hourly and `purge-deleted` daily.
**Tasks:**
1. Write `scripts/make-fixtures.ts` and the fixtures. Create `cube.glb` and `chair.glb` with `sculta eval --strict --out <file>.glb`. Create `external-uri.glb` with `@gltf-transform/core` so that its image references an external `uri`. Document each fixture, its command, and its triangle count from `sculta inspect --json` in `tests/fixtures/README.md`.
2. Write `validate.ts`, `stats.ts`, `sniff.ts`, `images.ts` test-first with the fixtures.
3. Write `validate-upload.ts`: load from `staging/`, validate by target and kind, move a valid object to `models/<modelId>/<fileId>.<ext>` or `media/<modelId>/<mediaId>.webp`, store `sha256`, `size_bytes`, `validation_report`, and `stats`. A valid GLB sets the model `ready` and enqueues `render-thumbnail` when the model has no thumbnail, then `embed-model`. An invalid GLB sets the file `rejected` and the model `failed`. Write `cleanup.ts`: remove `staging/` objects older than 24 hours and purge files and rows of models deleted more than 30 days ago.
4. Write `viewer.html`, `thumbnail.ts`, and `render-thumbnail.ts` with `playwright-core` Chromium. Serve the GLB and `@google/model-viewer` from in-memory routes. Abort every other request. Use a neutral studio background, auto-framing, and a 30 second timeout. On failure, log the error and leave the thumbnail empty.
**Acceptance Criteria:**
- `validateGlb` accepts `cube.glb` and `chair.glb`, and rejects `external-uri.glb` and `not-a-glb.glb` with a reason in the report.
- `reencodeImage` rejects `evil.svg` and returns WebP without EXIF for `reference.png`.
- After `completeUpload` of `cube.glb` and one worker run, the model is `ready`, `stats.triangles` equals the triangle count recorded in `tests/fixtures/README.md`, and a thumbnail media row exists with status `ready`.
- `renderThumbnail(cube.glb)` returns a non-empty 1024 by 1024 WebP and makes no external network request.
- `cleanup-staging` removes a staging object older than 24 hours and keeps a newer one.
**Reviewer Checklist:**
- Chromium request routing aborts all non-local requests.
- Validation reads at most the capped size into memory.
- No job handler swallows an error without setting a rejected or failed status.
**Worker Checks:**
- `pnpm vitest run --project unit tests/unit/glb-validate.test.ts tests/unit/glb-stats.test.ts tests/unit/sniff.test.ts tests/unit/images.test.ts`
- `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/worker-validate.test.ts tests/integration/thumbnail.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm e2e:install`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`
- `docker build -t model-library:check .`

### Phase 6: Embeddings, hybrid search, related models, and demo seed

**Phase Request:** Implement Voyage AI embeddings for models and queries, the hybrid search with Reciprocal Rank Fusion and lexical fallback, related models, and a demo seed that creates sample models from the fixtures.
**Goal:** `searchModels` returns hybrid results when Voyage AI works and lexical results when it does not.
**Depends on:** Phase 5
**Invariants & Boundaries:** The embedding text is title, description, tags, and prompt only. Never notes. Tests mock `fetch` for Voyage AI. Query embedding timeout is 2000 ms. The circuit breaker opens after 3 consecutive failures for 60 seconds.
**Files:**
- Create: `src/server/services/embeddings.ts`, `src/server/services/search.ts`, `src/server/db/seed-demo.ts`
- Modify: `src/worker/jobs/embed-model.ts`, `package.json` (add script `db:seed:demo`)
- Create: `tests/unit/embeddings.test.ts`, `tests/unit/rrf.test.ts`, `tests/integration/search.test.ts`, `tests/integration/embed-job.test.ts`
**Interfaces:**
- Uses: `Db`, `Actor`, `Page`, `checkRateLimit`, `hashIp` from Phases 2 and 3. `ModelCard`, `listModels` rules, `createModel`, `createUpload`, `completeUpload` from Phase 4. `startWorker` from Phase 5.
- Creates: `src/server/services/embeddings.ts`: `export const EMBED_MODEL = "voyage-4"`, `export const EMBED_DIM = 1024`, `export function buildEmbeddingText(m: { title: string; description: string | null; tags: string[]; prompt: string | null }): string`, `export function contentHash(text: string): string`, `export async function embedTexts(texts: string[], inputType: "query" | "document", opts?: { timeoutMs?: number }): Promise<number[][]>`, `export async function getQueryEmbedding(query: string): Promise<number[] | null>` (normalized-text LRU cache of 500 entries, breaker, returns `null` when the key is missing or Voyage fails)
- Creates: `src/server/services/search.ts`: `export function rrfMerge(lists: string[][], k?: number): string[]`, `export async function searchModels(db: Db, viewer: Actor | null, query: SearchQuery): Promise<{ mode: "hybrid" | "lexical"; items: ModelCard[]; nextCursor: string | null }>` where `SearchQuery = { q: string; category?: string; tags?: string[]; limit?: number; cursor?: string }`, `export async function relatedModels(db: Db, viewer: Actor | null, modelId: string, limit: number): Promise<ModelCard[]>`
- Creates: `src/server/db/seed-demo.ts`: `export async function seedDemo(db: Db): Promise<void>`, idempotent, creating 6 public demo models owned by a demo user, including "Cute Reindeer with Red Scarf" with the DESIGN.md example description, tags, and prompt, each with `cube.glb` or `chair.glb`.
**Tasks:**
1. Write `embeddings.ts` test-first with a mocked `fetch`. Request body: `{ input, model: "voyage-4", input_type, output_dimension: 1024 }`. Verify the REST field names against https://docs.voyageai.com/reference/embeddings-api before coding.
2. Fill `src/worker/jobs/embed-model.ts`: build the text, skip when `content_hash` is unchanged, upsert `model_embedding`, retry with backoff through pg-boss retry options.
3. Write `search.ts` test-first. Lexical: `websearch_to_tsquery('simple', q)` on `search_tsv` with `ts_rank_cd`, plus `similarity(title, q) > 0.3`, top 50. Vector: cosine distance on `model_embedding` with `SET LOCAL hnsw.iterative_scan = relaxed_order`, top 50. Both apply the `listModels` visibility rules and filters. Merge with `rrfMerge`, k = 60. Anonymous viewers call `checkRateLimit("search_anon", ip hash)` at the route layer, not here. `relatedModels` orders by cosine distance to the model embedding and falls back to the same category by downloads.
4. Write `seed-demo.ts` and the `db:seed:demo` script. It uploads fixtures through the storage adapter and runs validation inline, so it does not need a running worker.
**Acceptance Criteria:**
- `rrfMerge([["a","b"],["b","c"]])` returns `["b","a","c"]`.
- `buildEmbeddingText` output never contains the notes value in a test with notes set.
- With mocked embeddings where the query vector equals the reindeer vector, `searchModels({ q: "christmas deer" })` returns the reindeer model first with `mode: "hybrid"`.
- With `VOYAGE_API_KEY` unset, `searchModels({ q: "reindeer" })` returns the reindeer model with `mode: "lexical"`.
- Search never returns hidden, unlisted, draft, or deleted models to anonymous viewers.
- The embed job does not call Voyage AI a second time when the content hash is unchanged.
**Reviewer Checklist:**
- The Voyage API key never appears in logs or errors.
- Filters apply inside both candidate queries, before the limit.
- The 2000 ms timeout uses `AbortSignal.timeout`.
**Worker Checks:**
- `pnpm vitest run --project unit tests/unit/embeddings.test.ts tests/unit/rrf.test.ts`
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/search.test.ts tests/integration/embed-job.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 7: Request queue and moderation services

**Phase Request:** Implement the model request queue and the report and moderation services from DESIGN.md.
**Goal:** Users and agents create, list, claim, fulfill, and cancel requests. Users report models. Admins resolve reports and hide models.
**Depends on:** Phase 6
**Invariants & Boundaries:** A claim is one atomic `UPDATE ... WHERE status = 'open'`. Only the requester or an admin cancels. Only the claimer or an admin fulfills, and only with a model they own or any model for an admin. Hidden models stay visible to owner and admins.
**Files:**
- Create: `src/server/services/requests.ts`, `src/server/services/reports.ts`
- Create: `tests/integration/requests.test.ts`, `tests/integration/reports.test.ts`
**Interfaces:**
- Uses: `Db`, `Actor`, `AppError`, `Page`, `audit`, `ensureCategory` from Phase 2. `checkRateLimit` from Phase 3. `setModelHidden`, `deleteModel`, `ModelCard` from Phase 4.
- Creates: `src/server/services/requests.ts`: `export async function createRequest(db: Db, actor: Actor, input: { title: string; prompt: string; category?: string }): Promise<ModelRequest>`, `export async function listRequests(db: Db, query: { status?: RequestStatus; mine?: Actor; cursor?: string; limit?: number }): Promise<Page<ModelRequest>>`, `export async function getRequest(db: Db, id: string): Promise<ModelRequest>`, `export async function claimRequest(db: Db, actor: Actor, id: string): Promise<ModelRequest>`, `export async function fulfillRequest(db: Db, actor: Actor, id: string, modelIdOrSlug: string): Promise<ModelRequest>`, `export async function cancelRequest(db: Db, actor: Actor, id: string): Promise<ModelRequest>`
- Creates: `src/server/services/reports.ts`: `export async function createReport(db: Db, actor: Actor, modelIdOrSlug: string, input: { reason: "copyright" | "illegal" | "offensive" | "spam" | "other"; details?: string }): Promise<void>`, `export async function listReports(db: Db, actor: Actor, query: { status?: ReportStatus; cursor?: string }): Promise<Page<ReportRow>>`, `export async function resolveReport(db: Db, actor: Actor, reportId: string, action: "hide" | "delete" | "dismiss"): Promise<void>`
**Tasks:**
1. Write `requests.ts` test-first, including `checkRateLimit("request", actor.userId)` in `createRequest` and an audit row for claim, fulfill, and cancel.
2. Write `reports.ts` test-first, including `checkRateLimit("report", actor.userId)`. `resolveReport` requires an admin, applies the action through Phase 4 functions, sets the report status, and writes an audit row.
**Acceptance Criteria:**
- Two concurrent `claimRequest` calls on one open request: exactly one succeeds and the other throws `conflict`.
- `cancelRequest` by a user who is not the requester or an admin throws `forbidden`.
- `fulfillRequest` sets `fulfilled_model_id` and status `fulfilled`.
- `resolveReport(..., "hide")` by an admin makes the model absent from anonymous `listModels` and `searchModels`.
- `listReports` by a non-admin throws `forbidden`.
**Reviewer Checklist:**
- State transitions reject invalid moves, such as fulfill on an `open` request.
- Every moderation action writes `audit_log`.
**Worker Checks:**
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/requests.test.ts tests/integration/reports.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 8: REST API v1 and OpenAPI

**Phase Request:** Expose every service through the REST API in DESIGN.md "REST API /api/v1", with one error shape and an OpenAPI document generated from the Zod schemas.
**Goal:** An HTTP client with an API key can do everything the services allow.
**Depends on:** Phase 7
**Invariants & Boundaries:** Route handlers parse input with the Phase 4 Zod schemas, resolve the actor with `actorFromHeaders(headers, "rest", { allowSession: false })` for `read` and `write` routes (DESIGN.md: download and write endpoints need a key; the web UI uses server actions), and with `allowSession: true` only for `public` routes, call one service function, and map `AppError` to `{ error: { code, message } }` with `httpStatus`. No SQL in route files. Anonymous search applies `checkRateLimit("search_anon", hashIp(headers))`.
**Files:**
- Create: `src/server/api/handler.ts`, `src/server/api/openapi.ts`
- Create: `src/app/api/v1/models/route.ts`, `src/app/api/v1/models/search/route.ts`, `src/app/api/v1/models/[id]/route.ts`, `src/app/api/v1/models/[id]/files/route.ts`, `src/app/api/v1/models/[id]/files/[fileId]/complete/route.ts`, `src/app/api/v1/models/[id]/download/route.ts`, `src/app/api/v1/models/[id]/related/route.ts`, `src/app/api/v1/models/[id]/reports/route.ts`
- Create: `src/app/api/v1/categories/route.ts`, `src/app/api/v1/tags/route.ts`, `src/app/api/v1/requests/route.ts`, `src/app/api/v1/requests/[id]/route.ts`, `src/app/api/v1/requests/[id]/claim/route.ts`, `src/app/api/v1/requests/[id]/fulfill/route.ts`, `src/app/api/v1/requests/[id]/cancel/route.ts`, `src/app/api/v1/openapi.json/route.ts`
- Create: `tests/integration/helpers/http.ts`, `tests/integration/rest-models.test.ts`, `tests/integration/rest-requests.test.ts`, `tests/integration/rest-errors.test.ts`
**Interfaces:**
- Uses: every service function from Phases 2 to 7. `actorFromHeaders`, `requireActor`, `hashIp`, `checkRateLimit` from Phase 3.
- Creates: `src/server/api/handler.ts`: `export function apiRoute<P>(opts: { auth: "public" | "read" | "write"; channel?: "rest" | "mcp" }, fn: (ctx: { req: Request; actor: Actor | null; params: P }) => Promise<unknown>): (req: Request, ctx: { params: Promise<P> }) => Promise<Response>`, `export function errorResponse(err: unknown): Response`
- Creates: `src/server/api/openapi.ts`: `export function buildOpenApi(): object` (OpenAPI 3.1 built with `z.toJSONSchema` from the Phase 4 schemas)
- Creates: REST paths exactly as DESIGN.md lists, plus `GET /models/{id}/related` and `POST /models/{id}/reports`. `POST /models/{id}/files` returns the `createUpload` result. The `{fileId}` path segment is the `uploadId`.
**Tasks:**
1. Write `handler.ts` and `tests/integration/helpers/http.ts` (calls route handlers directly with `Request` objects) test-first. Unknown errors return `internal` with no stack trace in the body.
2. Write the model, file, download, related, and report routes test-first.
3. Write the category, tag, request routes and `openapi.ts` test-first.
**Acceptance Criteria:**
- `GET /api/v1/models` without a key returns 200 with public ready models.
- `POST /api/v1/models` without a key returns 401 `{ error: { code: "unauthorized" } }`. With a `read` key returns 403. With a `read+write` key returns 201.
- `GET /api/v1/models/{id}/download?format=glb` with a key returns 200 with a `url` and records a `download_event` with channel `rest`.
- `GET /api/v1/models/search?q=reindeer` returns `mode` and `items`.
- `GET /api/v1/openapi.json` returns a document that lists every route in this phase.
- A key passed as `?api_key=` is ignored.
**Reviewer Checklist:**
- Every write route uses `auth: "write"`. Download uses `auth: "read"`.
- Error bodies never contain stack traces or SQL.
- Route files contain no SQL.
**Worker Checks:**
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/rest-models.test.ts tests/integration/rest-requests.test.ts tests/integration/rest-errors.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 9: MCP server

**Phase Request:** Expose the MCP tools in DESIGN.md "MCP server /api/mcp" over Streamable HTTP in stateless mode with API key auth.
**Goal:** An MCP client with an API key lists and calls every tool.
**Depends on:** Phase 8
**Invariants & Boundaries:** Use `@modelcontextprotocol/server` 2.5.0 with `WebStandardStreamableHTTPServerTransport` and `sessionIdGenerator: undefined`. Create a new server and transport per request. Verify the SDK API with `npx ctx7@latest docs /modelcontextprotocol/typescript-sdk "<question>"` before coding. Resolve the actor with `actorFromHeaders(headers, "mcp", { allowSession: false })`. A request without a valid key gets HTTP 401. Tool input schemas reuse the Phase 4 Zod schemas. `download_model` returns a URL, never binary content. `upload_model` accepts no URL fields.
**Files:**
- Create: `src/server/mcp/server.ts`, `src/server/mcp/tools/models.ts`, `src/server/mcp/tools/uploads.ts`, `src/server/mcp/tools/requests.ts`, `src/server/mcp/tools/categories.ts`, `src/app/api/mcp/route.ts`
- Create: `tests/integration/mcp.test.ts`
- Modify: `package.json`, `pnpm-lock.yaml`
**Interfaces:**
- Uses: every service function from Phases 2 to 7. `actorFromHeaders`, `requireActor` from Phase 3. `errorResponse` from Phase 8.
- Creates: `src/server/mcp/server.ts`: `export function createMcpServer(ctx: { actor: Actor; db: Db; storage: Storage; enqueue: Enqueue }): McpServer`
- Creates: tools `search_models`, `list_models`, `get_model`, `download_model`, `request_new_model`, `list_requests`, `claim_request`, `fulfill_request`, `cancel_request`, `upload_model`, `complete_upload`, `update_model`, `delete_model`, `list_categories`, `create_category`. `upload_model` input: model fields plus `files: { kind, filename, sizeBytes, contentType, role? }[]` (1 to 10 entries). It returns `{ model, uploads: createUpload result[] }`. `complete_upload` input: `{ model, uploadId }`.
- Creates: `src/app/api/mcp/route.ts`: `POST`, `GET`, and `DELETE` handlers.
**Tasks:**
1. Write `server.ts` and `route.ts` test-first. Each tool description is one or two plain sentences that tell an agent when to use it. Tool errors return `isError: true` with `code` and `message` text.
2. Write the four tool modules test-first. Write `tests/integration/mcp.test.ts` with the `@modelcontextprotocol/client` 2.5.0 client over Streamable HTTP against the route handler. Add `@modelcontextprotocol/client` as a dev dependency.
3. Test the full agent upload flow: `upload_model`, PUT to the returned URL, `complete_upload`, run the worker job inline, then `get_model` shows status `ready`.
**Acceptance Criteria:**
- `tools/list` returns exactly the 15 tool names above.
- A request with no key or a session cookie only returns HTTP 401.
- A `read` key can call `search_models` and `download_model`, and `upload_model` returns `isError: true` with code `forbidden`.
- `download_model` records a `download_event` with channel `mcp`.
- The agent upload flow ends with a `ready` model.
**Reviewer Checklist:**
- No tool accepts a URL to fetch.
- A new server and transport are created per request.
- The MCP route rejects cookie-only auth.
**Worker Checks:**
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/mcp.test.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`

### Phase 10: UI foundation and browse pages

**Phase Request:** Build the design system, site layout, sign-in dialog, and the browse pages `/`, `/search`, `/category/[slug]`, `/tag/[slug]` in the dark gallery style that DESIGN.md "Web UI" describes.
**Goal:** Visitors browse and search the library on a fast, accessible, dark gallery UI.
**Depends on:** Phase 9
**Invariants & Boundaries:** Server components call services directly. Grid cards show static thumbnails, never WebGL. Respect `prefers-reduced-motion`. Do not copy the Tripo logo, name, or images. English UI only. Use shadcn/ui components on Base UI and lucide-react icons.
**Design direction:** near-black background (`oklch(0.14 0.005 270)`), raised surfaces one step lighter, 1px low-contrast borders, one accent color for primary actions, a geometric sans for UI text, 12 px card radius, 4:3 card thumbnails on a subtle radial studio gradient, hover lifts the card by 2 px and shows a Download pill, 150 to 200 ms ease-out transitions. The hero has a large heading, a wide pill search input, and "Popular now" tag chips. Layout max width 1440 px with a responsive grid of 2 to 6 columns.
**Files:**
- Create: `src/app/(site)/layout.tsx`, `src/app/(site)/page.tsx`, `src/app/(site)/search/page.tsx`, `src/app/(site)/category/[slug]/page.tsx`, `src/app/(site)/tag/[slug]/page.tsx`, `src/app/(site)/loading.tsx`, `src/app/(site)/not-found.tsx`
- Create: `src/components/site/header.tsx`, `src/components/site/footer.tsx`, `src/components/site/sign-in-dialog.tsx`, `src/components/site/user-menu.tsx`, `src/components/site/search-box.tsx`, `src/components/models/model-card.tsx`, `src/components/models/model-grid.tsx`, `src/components/models/load-more.tsx`, `src/components/models/filter-bar.tsx`, `src/components/browse/category-section.tsx`, `src/components/browse/tag-cloud.tsx`
- Create: `src/components/ui/` (shadcn components added by the CLI)
- Modify: `src/app/layout.tsx`, `src/app/globals.css`
- Delete: `src/app/page.tsx` (replaced by `src/app/(site)/page.tsx`)
- Create: `tests/e2e/browse.spec.ts`, `tests/e2e/helpers.ts`
- Modify: `playwright.config.ts` (global setup runs migrations, `seedCategories`, and `seedDemo` on the test database, and starts the worker beside the app)
**Interfaces:**
- Uses: `listModels`, `searchModels`, `listCategories`, `listTags`, `getCategoryBySlug` from Phases 2, 4, 6. `getWebActor` from Phase 3. `authClient` from `src/lib/auth-client.ts`. `seedDemo` from Phase 6.
- Creates: `src/components/models/model-card.tsx`: `export function ModelCard(props: { model: ModelCard; priority?: boolean }): JSX.Element`
- Creates: `src/components/site/sign-in-dialog.tsx`: `export function SignInDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; reason?: string }): JSX.Element`
- Creates: `tests/e2e/helpers.ts`: `export async function loginAs(page: Page, user: { email: string; name: string; role?: "user" | "admin" }): Promise<void>` (calls `/api/test/login`)
**Tasks:**
1. Set design tokens in `globals.css` with Tailwind v4 `@theme`. Build the header with logo text "Model Library", search box, "Upload" button, and sign-in or user menu. Build the sign-in dialog with one "Continue with Google" button. The header opens the dialog when the URL has `signin=1` and returns to the `next` path after sign-in. Build the footer.
2. Build `ModelCard`, `ModelGrid`, `LoadMore`, `FilterBar`, `CategorySection`, `TagCloud`. Use `next/image` with presigned thumbnail URLs and a category placeholder when no thumbnail exists. `LoadMore` fetches the next page from `GET /api/v1/models` or `GET /api/v1/models/search` with the cursor.
3. Build `/` (hero, Popular now chips, Explore grid of newest and featured, Browse by Category, Browse by Tag), `/search` (query, category and tag filters, sort, mode badge hidden from users but present as `data-mode`), `/category/[slug]`, `/tag/[slug]`.
4. Write `tests/e2e/browse.spec.ts`: home renders seeded demo models, search for "reindeer" shows the reindeer card, category page filters, keyboard focus is visible on cards.
**Acceptance Criteria:**
- `/` shows the hero, at least 1 Popular now chip, the Explore grid with demo models, and all 12 seeded categories.
- `/search?q=reindeer` shows "Cute Reindeer with Red Scarf".
- `/category/vehicle` shows only Vehicle models.
- An anonymous visitor sees "Sign in" in the header.
- Playwright records no console errors on these pages.
**Reviewer Checklist:**
- No live 3D viewer in grids.
- Interactive elements have accessible names and visible focus.
- No Tripo brand asset or name in UI text.
**Worker Checks:**
- `pnpm lint && pnpm typecheck`
- `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/browse.spec.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`
- `pnpm e2e:install`
- `pnpm test:e2e`

### Phase 11: Model detail page

**Phase Request:** Build `/models/[slug]` exactly as DESIGN.md "Web UI" describes: 3D viewer, media strip, information panel, Download menu with the sign-in gate, Prompt copy, Notes, Model Info, Report dialog, and related models.
**Goal:** A visitor inspects a model in 3D and a signed-in user downloads it in any available format.
**Depends on:** Phase 10
**Invariants & Boundaries:** `<model-viewer>` loads only on this page, through a client component with dynamic import. The viewer shows the thumbnail as poster until the GLB loads. Download calls a server action that uses `createDownload` with the web actor. Unlisted models render for anyone with the link. Hidden and deleted models return 404 except to owner and admins.
**Files:**
- Create: `src/app/(site)/models/[slug]/page.tsx`, `src/app/(site)/models/[slug]/actions.ts`
- Create: `src/components/models/model-viewer.tsx`, `src/components/models/media-strip.tsx`, `src/components/models/download-menu.tsx`, `src/components/models/prompt-block.tsx`, `src/components/models/model-info.tsx`, `src/components/models/report-dialog.tsx`, `src/components/models/related-models.tsx`, `src/types/model-viewer.d.ts`
- Create: `tests/e2e/model-detail.spec.ts`
- Modify: `src/server/services/models.ts` (ruling during Phase 11: add `getModelViewUrl` for the anonymous viewer)
- Create: `tests/integration/model-view-url.test.ts`
**Interfaces:**
- Uses: `getModel`, `relatedModels`, `createDownload`, `createReport` from Phases 4, 6, 7. `getWebActor` from Phase 3. `ModelCard`, `ModelGrid`, `SignInDialog`, `loginAs` from Phase 10.
- Creates: `src/app/(site)/models/[slug]/actions.ts`: `export async function downloadAction(modelId: string, format: FileKind): Promise<{ url: string } | { error: AppErrorCode }>`, `export async function reportAction(modelId: string, input: { reason: ReportReason; details?: string }): Promise<{ ok: true } | { error: AppErrorCode }>`
- Creates: `src/components/models/model-viewer.tsx`: `export function ModelViewer(props: { src: string; poster: string | null; alt: string }): JSX.Element`
**Tasks:**
1. Build `ModelViewer` with orbit controls, auto-rotate off when reduced motion is set, neutral environment lighting, and a fullscreen button. Build `MediaStrip` that switches between the 3D view and reference or gallery images.
2. Build the info panel: owner, title, description, tag chips linking to `/tag/[slug]`, `DownloadMenu` listing ready formats with sizes, reference images, `PromptBlock` with a copy button, Notes when present, `ModelInfo` with vertices, triangles, materials, textures, file size, formats, license, created date, and a Report button.
3. Build `downloadAction` and `reportAction`. Anonymous Download opens `SignInDialog`. Build `RelatedModels` below the main area. Add `generateMetadata` with title and description.
4. Write `tests/e2e/model-detail.spec.ts`: anonymous Download opens the sign-in dialog, signed-in Download returns a URL that serves the GLB, Prompt copy works, Report submits.
**Acceptance Criteria:**
- The reindeer demo page shows title, description, tags, prompt, Model Info with triangle count, and a rendered `model-viewer` element.
- Anonymous Download shows the sign-in dialog and starts no download.
- Signed-in Download of GLB fetches a file whose first 4 bytes are `glTF`.
- A Report submission returns success and creates one `model_report` row.
**Reviewer Checklist:**
- `model-viewer` is not in the shared client bundle of other pages.
- Download goes through the server action and records channel `web`.
**Worker Checks:**
- `pnpm lint && pnpm typecheck`
- `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/model-detail.spec.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`
- `pnpm e2e:install`
- `pnpm test:e2e`

### Phase 12: Upload, edit, dashboard, and requests pages

**Phase Request:** Build `/upload`, `/models/[slug]/edit`, `/dashboard`, and `/requests` as DESIGN.md "Web UI" describes.
**Goal:** A signed-in user uploads and edits models, manages API keys, and works with the request queue in the browser.
**Depends on:** Phase 11
**Invariants & Boundaries:** Forms use React Hook Form with the Phase 4 Zod schemas. Files go straight from the browser to the presigned PUT URL. The browser captures a thumbnail with `model-viewer` `toBlob` and uploads it as an image with role `thumbnail`. A new API key is shown once in a dialog with a copy button. These pages redirect anonymous visitors to `/?signin=1&next=<path>`.
**Files:**
- Create: `src/app/(site)/upload/page.tsx`, `src/app/(site)/models/[slug]/edit/page.tsx`, `src/app/(site)/dashboard/page.tsx`, `src/app/(site)/requests/page.tsx`, `src/app/(site)/requests/actions.ts`, `src/app/(site)/dashboard/actions.ts`, `src/app/(site)/upload/actions.ts`
- Create: `src/components/upload/model-form.tsx`, `src/components/upload/glb-dropzone.tsx`, `src/components/upload/file-uploader.ts`, `src/components/upload/category-combobox.tsx`, `src/components/upload/tag-input.tsx`, `src/components/upload/image-list.tsx`, `src/components/dashboard/api-keys.tsx`, `src/components/dashboard/my-models.tsx`, `src/components/requests/request-list.tsx`, `src/components/requests/request-form.tsx`
- Create: `tests/e2e/upload.spec.ts`, `tests/e2e/dashboard.spec.ts`, `tests/e2e/requests.spec.ts`
- Modify: `src/server/services/files.ts`, `src/server/services/models.ts` (rulings during Phase 12: add `getUploadStatus` and `listMyModels`)
- Create: `tests/integration/upload-status.test.ts`, `tests/integration/my-models.test.ts`
**Interfaces:**
- Uses: `createModel`, `updateModel`, `deleteModel`, `createUpload`, `completeUpload`, `listModels` from Phase 4. `ensureCategory`, `listCategories` from Phase 2. `createApiKey`, `listApiKeys`, `revokeApiKey` from Phase 3. Request functions from Phase 7. `ModelViewer` from Phase 11. `loginAs` from Phase 10.
- Creates: `src/components/upload/file-uploader.ts`: `export async function uploadFile(modelId: string, file: File, input: Omit<CreateUploadInput, "filename" | "sizeBytes" | "contentType">, onProgress: (pct: number) => void): Promise<string>` (returns the upload id after `complete`)
**Tasks:**
1. Build `/upload` and `/models/[slug]/edit` with `ModelForm`: GLB drop zone with live `ModelViewer` preview and thumbnail capture, title, category combobox that creates a category, tag input, description, prompt, notes, reference images, extra files, license select, visibility select. Show upload progress and the processing status. Show the validation report when a file is rejected.
2. Build `/dashboard` with tabs My models (status, visibility, edit, delete), My requests, and API keys (create with name, permission, expiry; show once; list; revoke). Include an MCP client config example that uses the key placeholder `<YOUR_API_KEY>`.
3. Build `/requests` with status filter, request form, claim, cancel, and fulfill with a picker of the user's ready models.
4. Write the three e2e specs: upload `cube.glb` with a title and see the model reach `ready` on its page; create a key, see it once, revoke it; create, claim, and fulfill a request.
**Acceptance Criteria:**
- Uploading `tests/fixtures/cube.glb` with only a title produces a `ready` public model visible on `/` within 60 seconds in e2e.
- A new API key appears in full exactly once. After reload, only its prefix shows.
- A revoked key gets 401 from `GET /api/v1/models/{id}/download`.
- A request moves open, claimed, fulfilled through the UI.
**Reviewer Checklist:**
- The full API key never reaches logs or server-rendered HTML after creation.
- File uploads never pass through the Next.js server.
- Form validation messages are readable and linked to fields.
**Worker Checks:**
- `pnpm lint && pnpm typecheck`
- `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/upload.spec.ts tests/e2e/dashboard.spec.ts tests/e2e/requests.spec.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`
- `pnpm e2e:install`
- `pnpm test:e2e`

### Phase 13: Admin, docs page, production deployment, and README

**Phase Request:** Build `/admin` and `/docs`, finish the production Compose and Caddy setup with migrations and seed on start, and write the README with setup, Google OAuth configuration, MCP client setup, and backup steps.
**Goal:** An operator deploys the full stack with `docker compose up -d` and manages it, and an agent developer connects an MCP client from the docs.
**Depends on:** Phase 12
**Invariants & Boundaries:** Admin pages require `role = "admin"` and return 404 otherwise. The README never contains real secrets. The SeaweedFS S3 endpoint is public only through the `files.` domain in Caddy. Postgres and the SeaweedFS admin ports are not published on the host in `compose.yaml`.
**Files:**
- Create: `src/app/(site)/admin/page.tsx`, `src/app/(site)/admin/actions.ts`, `src/components/admin/reports-table.tsx`, `src/components/admin/users-table.tsx`, `src/components/admin/category-merge.tsx`, `src/app/(site)/docs/page.tsx`
- Create: `src/server/services/users.ts`, `scripts/start-app.sh`, `scripts/backup.sh`, `README.md`
- Modify: `compose.yaml`, `Caddyfile`, `Dockerfile`, `.env.example`
- Create: `tests/integration/users.test.ts`, `tests/e2e/admin.spec.ts`, `tests/e2e/docs.spec.ts`
**Interfaces:**
- Uses: `listReports`, `resolveReport` from Phase 7. `setModelHidden`, `mergeCategories`, `listCategories` from Phases 2 and 4. `buildOpenApi` from Phase 8. `loginAs` from Phase 10.
- Creates: `src/server/services/users.ts`: `export async function listUsers(db: Db, actor: Actor, query: { q?: string; cursor?: string }): Promise<Page<UserRow>>`, `export async function setUserRole(db: Db, actor: Actor, userId: string, role: "user" | "admin"): Promise<void>` (admin only, an admin cannot demote themselves)
- Creates: `scripts/start-app.sh`: runs `runMigrations`, `seedCategories`, then `node server.js`.
**Tasks:**
1. Write `users.ts` test-first. Build `/admin` with tabs Reports (resolve hide, delete, dismiss), Models (hide and unhide by slug), Users (search, set role), Categories (merge).
2. Build `/docs` with REST overview, auth header usage, a link to `/api/v1/openapi.json`, the MCP endpoint URL, the tool list with one line each, and a client config example for Streamable HTTP with `Authorization: Bearer <YOUR_API_KEY>`.
3. Finish `compose.yaml` and `Caddyfile`: `app` runs `scripts/start-app.sh`, `worker` runs `pnpm worker`, health checks and `depends_on` conditions, `files.` domain proxies to SeaweedFS S3, upload body size allows the GLB cap, `x-forwarded-for` is set, and the `files.` domain adds `X-Content-Type-Options: nosniff`. Write `scripts/backup.sh` with `pg_dump` and a SeaweedFS volume archive.
4. Write `README.md`: requirements, `.env` setup from `.env.example`, Google OAuth client setup with the redirect URI `<BETTER_AUTH_URL>/api/auth/callback/google`, `docker compose up -d`, first admin through `ADMIN_EMAILS`, demo seed command, MCP client setup, backup and restore, and the data transfer note that Voyage AI receives titles, descriptions, tags, and prompts. Write the admin and docs e2e specs.
**Acceptance Criteria:**
- A non-admin gets 404 on `/admin`. An admin resolves a report with "hide" and the model disappears from `/`.
- `/docs` shows the MCP endpoint and all 15 tool names.
- `docker compose --env-file .env.example config --quiet` exits 0 and the config publishes only Caddy ports 80 and 443 on the host.
- `docker build -t model-library:check .` exits 0.
- The README lists every variable in `.env.example`.
**Reviewer Checklist:**
- No real secret in any committed file.
- Admin actions all write `audit_log`.
- The README explains the moderation and external data transfer risks from DESIGN.md.
**Worker Checks:**
- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/users.test.ts`
- `pnpm e2e:install && pnpm exec playwright test tests/e2e/admin.spec.ts tests/e2e/docs.spec.ts`
**Verification Checks:**
- `pnpm install --frozen-lockfile`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `docker compose -f compose.test.yaml up -d --wait`
- `pnpm test:integration`
- `pnpm build`
- `docker compose --env-file .env.example config --quiet`
- `pnpm e2e:install`
- `pnpm test:e2e`
- `docker build -t model-library:check .`
