# Phase 4: Storage, model CRUD, uploads, and downloads

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: The full model lifecycle works at the service layer against real Postgres and SeaweedFS, up to the point where the worker takes over.

## Phase Request
Add the S3 storage adapter for SeaweedFS, the pg-boss queue client, and the model, file, and download services. Users and agents create, edit, list, get, and soft-delete their own models, request presigned upload URLs, mark uploads complete, and get presigned download URLs.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-04/base`
- Prior State: Phases 1 to 3 done. Phase 3 created src/server/auth/{auth.ts (createAuth, getAuth; use getAuth(), not the lazy auth Proxy), actor.ts (actorFromHeaders, requireActor, getWebActor ignores Bearer), rate-limit.ts (checkRateLimit sliding window), ip.ts (hashIp)}, src/server/services/api-keys.ts (service functions use getDb()), src/app/api/auth/[...all]/route.ts, src/app/api/test/login/route.ts (active only with TEST_AUTH=1 and localhost BETTER_AUTH_URL), tests/integration/helpers/auth.ts (createTestUser, createTestApiKey). Phase 2 services take db: Db first (categories ensureCategory, tags setModelTags, audit). Integration helper setupTestDb in tests/integration/helpers/db.ts. compose.test.yaml runs seaweedfs-test with S3 API on host port 58333 and credentials from .env.test. pg-boss, @aws-sdk/client-s3 and @aws-sdk/s3-request-presigner are not installed yet: add them at pinned versions (pg-boss 12.42.1, @aws-sdk/client-s3 3.1191.0, presigner same minor).
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `Db`, `Actor`, `AppError`, `Page`, `ensureCategory`, `setModelTags`, `audit`, `toSlug` from Phase 2. `checkRateLimit` from Phase 3.
- Creates: `src/server/storage/s3.ts`: `export interface Storage { presignPut(key: string, contentType: string, expiresIn: number): Promise<string>; presignGet(key: string, downloadName: string, expiresIn: number): Promise<string>; head(key: string): Promise<{ size: number } | null>; getBuffer(key: string): Promise<Buffer>; put(key: string, body: Buffer, contentType: string): Promise<void>; move(from: string, to: string): Promise<void>; remove(key: string): Promise<void>; listOlderThan(prefix: string, olderThan: Date): Promise<string[]> }`, `export function getStorage(): Storage`, `export function createStorage(cfg: StorageConfig): Storage`
- Creates: `src/server/queue/jobs.ts`: `export const JOBS = { validateUpload: "validate-upload", embedModel: "embed-model", renderThumbnail: "render-thumbnail", cleanupStaging: "cleanup-staging", purgeDeleted: "purge-deleted" } as const`, `export type JobPayloads = { "validate-upload": { modelId: string; uploadId: string; target: "file" | "media" }; "embed-model": { modelId: string }; "render-thumbnail": { modelId: string }; "cleanup-staging": Record<string, never>; "purge-deleted": Record<string, never> }`
- Creates: `src/server/queue/boss.ts`: `export async function getBoss(): Promise<PgBoss>`, `export async function enqueue<N extends keyof JobPayloads>(name: N, payload: JobPayloads[N], opts?: { singletonKey?: string }): Promise<void>`, `export type Enqueue = typeof enqueue`
- Creates: `src/server/services/schemas.ts`: Zod 4 schemas `createModelInput`, `updateModelInput`, `listModelsQuery`, `createUploadInput`, `downloadQuery` and their inferred types. `createModelInput` requires `title` (1 to 120 chars). Optional: `description` (max 2000), `prompt` (max 4000), `notes` (max 4000), `tags`, `category` (name), `license`, `visibility`.
- Creates: `src/server/services/models.ts`: `export async function createModel(db: Db, actor: Actor, input: CreateModelInput): Promise<ModelDetail>`, `export async function updateModel(db: Db, actor: Actor, idOrSlug: string, input: UpdateModelInput, deps: { enqueue: Enqueue }): Promise<ModelDetail>`, `export async function deleteModel(db: Db, actor: Actor, idOrSlug: string): Promise<void>`, `export async function getModel(db: Db, viewer: Actor | null, idOrSlug: string): Promise<ModelDetail>`, `export async function listModels(db: Db, viewer: Actor | null, query: ListModelsQuery): Promise<Page<ModelCard>>`, `export async function setModelHidden(db: Db, actor: Actor, idOrSlug: string, hidden: boolean): Promise<void>`. `ModelDetail` holds every DESIGN.md field, owner name, category, tags, files, media with presigned GET URLs for images, stats, license, visibility, status, timestamps. `ModelCard` holds id, slug, title, thumbnail URL, category, owner name, download count.
- Creates: `src/server/services/files.ts`: `export async function createUpload(db: Db, storage: Storage, actor: Actor, modelIdOrSlug: string, input: CreateUploadInput): Promise<{ uploadId: string; target: "file" | "media"; uploadUrl: string; method: "PUT"; headers: Record<string, string>; expiresAt: string }>`, `export async function completeUpload(db: Db, storage: Storage, actor: Actor, modelIdOrSlug: string, uploadId: string, deps: { enqueue: Enqueue }): Promise<{ status: "processing" }>`. `CreateUploadInput` is `{ kind: "glb" | "fbx" | "obj" | "stl" | "usdz" | "zip" | "image"; filename: string; sizeBytes: number; contentType: string; role?: "reference" | "gallery" | "thumbnail" }`.
- Creates: `src/server/services/downloads.ts`: `export async function createDownload(db: Db, storage: Storage, actor: Actor, modelIdOrSlug: string, format: FileKind): Promise<{ url: string; expiresAt: string; sizeBytes: number; sha256: string | null; filename: string }>`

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
- Preserve: Uploads go only to `staging/`. Presigned PUT expires in 900 seconds, presigned GET in 300 seconds. Presigned URLs use `S3_PUBLIC_ENDPOINT`. Download responses set `Content-Disposition: attachment`. No URL import. Hidden and soft-deleted models are visible only to the owner and admins. Unlisted models never appear in `listModels` unless the viewer is the owner listing their own models.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/server/storage/s3.ts`, `src/server/queue/boss.ts`, `src/server/queue/jobs.ts`
- Modify: `package.json`, `pnpm-lock.yaml` (add pg-boss, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner)
- Create: `src/server/services/models.ts`, `src/server/services/files.ts`, `src/server/services/downloads.ts`, `src/server/services/schemas.ts`
- Create: `tests/integration/helpers/storage.ts`, `tests/integration/models.test.ts`, `tests/integration/files.test.ts`, `tests/integration/downloads.test.ts`, `tests/unit/schemas.test.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-04/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-04/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 2: tags.ts setModelTags: lock the model row with for("update") to avoid duplicate model_tag PK errors
- From Phase 2: categories.ts ensureCategory: reject names longer than 80 chars with AppError("invalid_input")
- From Phase 2: categories.ts: remove `tx as unknown as Db` cast by exporting a Tx type from client.ts and accepting Db | Tx in audit

## Tasks
task-1: Write `s3.ts` with `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` using path-style addressing. Ensure the bucket exists on first use. Write `boss.ts` and `jobs.ts`. Write `tests/integration/helpers/storage.ts` against the test SeaweedFS.
task-2: Write `schemas.ts` and `models.ts` test-first. A new model starts as `draft`. Owners and admins edit and delete. Edits that change title, description, tags, or prompt enqueue `embed-model` with `singletonKey` equal to the model id. Slugs are `toSlug(title)` plus the first 8 characters of the id. `listModels` supports `category`, `tag`, `owner` (`"me"` or a user id), `sort` (`newest | downloads`), `cursor`, `limit` (1 to 60, default 24), and returns only `ready`, `public`, not hidden, not deleted models unless the owner rule applies.
task-3: Write `files.ts` test-first. `createUpload` checks the size caps from `getEnv()`, the per-user storage cap, the daily upload cap, and `checkRateLimit("upload", actor.userId)`. It inserts a `pending` row with key `staging/<modelId>/<uploadId>/<safe filename>`. A second file of the same kind replaces the old row after validation. `completeUpload` calls `storage.head`, deletes the object and rejects with `payload_too_large` when it exceeds the declared or capped size, sets the model to `processing` for a GLB, and enqueues `validate-upload`.
task-4: Write `downloads.ts` test-first. It requires an actor, checks `checkRateLimit("download", actor.userId)`, requires a `ready` file of the requested format, inserts `download_event` with the actor channel and key id, increments `download_count`, and returns a presigned GET with the filename `<model slug>.<ext>`.

## Done When
- A user creates a model with only a title. The model is `draft` and has no category.
- A second user cannot update or delete it (`forbidden`). An admin can.
- `createUpload` with `sizeBytes` above `MAX_GLB_BYTES` throws `payload_too_large`.
- Upload to the presigned URL, then `completeUpload`, leaves the file `pending`, the model `processing`, and one `validate-upload` job queued.
- `createDownload` without an actor throws `unauthorized`. With an actor it records one `download_event` and increments `download_count` by 1.
- `listModels` for an anonymous viewer excludes draft, hidden, unlisted, and deleted models.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm vitest run --project unit tests/unit/schemas.test.ts`
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/models.test.ts tests/integration/files.test.ts tests/integration/downloads.test.ts`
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
- The storage key uses a sanitized filename. No path traversal.
- No service builds SQL by string concatenation with user input.
- `notes` is never part of an enqueued payload or an embedding input.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-04/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-04/journal.md`, then return that block and the matching status line from `erp.md`.
