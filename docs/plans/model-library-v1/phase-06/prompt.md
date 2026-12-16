# Phase 6: Embeddings, hybrid search, related models, and demo seed

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: `searchModels` returns hybrid results when Voyage AI works and lexical results when it does not.

## Phase Request
Implement Voyage AI embeddings for models and queries, the hybrid search with Reciprocal Rank Fusion and lexical fallback, related models, and a demo seed that creates sample models from the fixtures.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-06/base`
- Prior State: Phases 1 to 5 done. Phase 5 created src/worker/{index.ts (startWorker; queues created with the same policy as enqueue: short for embed-model and validate-upload), jobs/validate-upload.ts (validateUpload(deps, payload) with WorkerDeps { db, storage, enqueue }; final keys models/<modelId>/<fileId>.<ext>; after a valid GLB it enqueues render-thumbnail when no thumbnail, then embed-model), jobs/embed-model.ts (stub to fill now), jobs/render-thumbnail.ts, jobs/cleanup.ts, glb/validate.ts, glb/stats.ts, files/sniff.ts, images.ts, render/thumbnail.ts}. Fixtures tests/fixtures/cube.glb (12 triangles) and chair.glb (86). model.stats holds vertices/triangles and vertexCount/triangleCount. Phase 4 services: createModel, updateModel (enqueues embed-model with singletonKey model id when title/description/tags/prompt change), listModels visibility rules (anonymous: ready, public, not hidden, not deleted), createUpload, completeUpload, promoteValidatedFile. Integration helpers: setupTestDb, createTestUser, createTestApiKey, createTestStorage (shared bucket), putToUrl. Test integration env from .env.test (VOYAGE_API_KEY is empty there, so tests must mock fetch).
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `Db`, `Actor`, `Page`, `checkRateLimit`, `hashIp` from Phases 2 and 3. `ModelCard`, `listModels` rules, `createModel`, `createUpload`, `completeUpload` from Phase 4. `startWorker` from Phase 5.
- Creates: `src/server/services/embeddings.ts`: `export const EMBED_MODEL = "voyage-4"`, `export const EMBED_DIM = 1024`, `export function buildEmbeddingText(m: { title: string; description: string | null; tags: string[]; prompt: string | null }): string`, `export function contentHash(text: string): string`, `export async function embedTexts(texts: string[], inputType: "query" | "document", opts?: { timeoutMs?: number }): Promise<number[][]>`, `export async function getQueryEmbedding(query: string): Promise<number[] | null>` (normalized-text LRU cache of 500 entries, breaker, returns `null` when the key is missing or Voyage fails)
- Creates: `src/server/services/search.ts`: `export function rrfMerge(lists: string[][], k?: number): string[]`, `export async function searchModels(db: Db, viewer: Actor | null, query: SearchQuery): Promise<{ mode: "hybrid" | "lexical"; items: ModelCard[]; nextCursor: string | null }>` where `SearchQuery = { q: string; category?: string; tags?: string[]; limit?: number; cursor?: string }`, `export async function relatedModels(db: Db, viewer: Actor | null, modelId: string, limit: number): Promise<ModelCard[]>`
- Creates: `src/server/db/seed-demo.ts`: `export async function seedDemo(db: Db): Promise<void>`, idempotent, creating 6 public demo models owned by a demo user, including "Cute Reindeer with Red Scarf" with the DESIGN.md example description, tags, and prompt, each with `cube.glb` or `chair.glb`.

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
- Preserve: The embedding text is title, description, tags, and prompt only. Never notes. Tests mock `fetch` for Voyage AI. Query embedding timeout is 2000 ms. The circuit breaker opens after 3 consecutive failures for 60 seconds.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/server/services/embeddings.ts`, `src/server/services/search.ts`, `src/server/db/seed-demo.ts`
- Modify: `src/worker/jobs/embed-model.ts`, `package.json` (add script `db:seed:demo`)
- Create: `tests/unit/embeddings.test.ts`, `tests/unit/rrf.test.ts`, `tests/integration/search.test.ts`, `tests/integration/embed-job.test.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-06/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-06/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 5: storage getBuffer: add maxBytes and Range request so the worker never loads more than the cap (object can change after head)
- From Phase 5: validate-upload: rethrow non-Rejection errors so pg-boss retries transient S3/network failures; reject only after the last retry
- From Phase 5: cleanupStaging: mark pending model_file/model_media rows rejected when their abandoned staging object is removed (storage cap leak)
- From Phase 5: images.ts: allow only PNG/JPEG/WebP magic bytes before sharp; lower limitInputPixels to 8192*8192
- From Phase 5: sniff.ts: binary STL must satisfy length === 84 + 50 * triangleCount
- From Phase 5: validate.ts: avoid copying the GLB buffer (new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
- From Phase 5: validate-upload: a ready media row with role thumbnail must set model.thumbnailMediaId (isNull guard) so browser-captured thumbnails are used
- From Phase 5: createUpload reuses the open row id; give each upload a fresh file id so concurrent workers cannot collide on models/<modelId>/<fileId>.<ext>

## Tasks
task-1: Write `embeddings.ts` test-first with a mocked `fetch`. Request body: `{ input, model: "voyage-4", input_type, output_dimension: 1024 }`. Verify the REST field names against https://docs.voyageai.com/reference/embeddings-api before coding.
task-2: Fill `src/worker/jobs/embed-model.ts`: build the text, skip when `content_hash` is unchanged, upsert `model_embedding`, retry with backoff through pg-boss retry options.
task-3: Write `search.ts` test-first. Lexical: `websearch_to_tsquery('simple', q)` on `search_tsv` with `ts_rank_cd`, plus `similarity(title, q) > 0.3`, top 50. Vector: cosine distance on `model_embedding` with `SET LOCAL hnsw.iterative_scan = relaxed_order`, top 50. Both apply the `listModels` visibility rules and filters. Merge with `rrfMerge`, k = 60. Anonymous viewers call `checkRateLimit("search_anon", ip hash)` at the route layer, not here. `relatedModels` orders by cosine distance to the model embedding and falls back to the same category by downloads.
task-4: Write `seed-demo.ts` and the `db:seed:demo` script. It uploads fixtures through the storage adapter and runs validation inline, so it does not need a running worker.

## Done When
- `rrfMerge([["a","b"],["b","c"]])` returns `["b","a","c"]`.
- `buildEmbeddingText` output never contains the notes value in a test with notes set.
- With mocked embeddings where the query vector equals the reindeer vector, `searchModels({ q: "christmas deer" })` returns the reindeer model first with `mode: "hybrid"`.
- With `VOYAGE_API_KEY` unset, `searchModels({ q: "reindeer" })` returns the reindeer model with `mode: "lexical"`.
- Search never returns hidden, unlisted, draft, or deleted models to anonymous viewers.
- The embed job does not call Voyage AI a second time when the content hash is unchanged.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm vitest run --project unit tests/unit/embeddings.test.ts tests/unit/rrf.test.ts`
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/search.test.ts tests/integration/embed-job.test.ts`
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
- The Voyage API key never appears in logs or errors.
- Filters apply inside both candidate queries, before the limit.
- The 2000 ms timeout uses `AbortSignal.timeout`.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-06/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-06/journal.md`, then return that block and the matching status line from `erp.md`.
