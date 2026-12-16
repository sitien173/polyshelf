# Phase 5: Worker, file validation, mesh stats, images, thumbnails, and cleanup

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: An uploaded GLB becomes a `ready` model with stats and a thumbnail, and invalid files end `rejected` with a validation report.

## Phase Request
Create the worker process that consumes the pg-boss jobs from Phase 4. Validate GLB, extra files, and images, extract mesh stats, re-encode images, render thumbnails in headless Chromium, and clean up staging objects and soft-deleted models.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-05/base`
- Prior State: Phases 1 to 4 done. Phase 4 created src/server/storage/s3.ts (Storage interface, getStorage, createStorage; path-style; checksums WHEN_REQUIRED for SeaweedFS), src/server/queue/{boss.ts (getBoss, enqueue; embed-model and validate-upload queues use policy "short" for singletonKey dedupe), jobs.ts (JOBS, JobPayloads)}, src/server/services/{models.ts, files.ts (createUpload, completeUpload, promoteValidatedFile(db, fileId) returns { replacedStorageKey }; replacement uploads are separate pending rows; partial unique index on ready rows), downloads.ts, schemas.ts}. Staging keys: staging/<modelId>/<uploadId>/<safe filename>. model_media has status and size_bytes. Test helpers: tests/integration/helpers/{db.ts setupTestDb, auth.ts, storage.ts createTestStorage (one shared bucket), putToUrl}. Playwright browsers: PLAYWRIGHT_BROWSERS_PATH=0 (pnpm e2e:install installs chromium into node_modules); test:integration already sets PLAYWRIGHT_BROWSERS_PATH=0. Sculta 0.4.7 CLI is installed on the machine (run `sculta spec` to learn the language; `sculta eval --strict --out file.glb <<EOF ... EOF`; `sculta inspect --json --unit mm file.glb`).
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `JOBS`, `JobPayloads`, `getBoss`, `enqueue` from Phase 4. `Storage`, `getStorage` from Phase 4. `Db` from Phase 2.
- Creates: `src/worker/glb/validate.ts`: `export async function validateGlb(buf: Buffer, limits: { maxTextureSize: number; maxVertices: number }): Promise<{ ok: boolean; report: GlbReport }>` (magic `glTF`, version 2, declared length equals buffer length, gltf-validator has no errors, no external `uri` in buffers or images, texture size and vertex limits; defaults 8192 and 5000000)
- Creates: `src/worker/glb/stats.ts`: `export async function glbStats(buf: Buffer): Promise<ModelStats>` where `ModelStats = { vertices: number; triangles: number; materials: number; textures: number; bbox: { x: number; y: number; z: number }; sizeBytes: number }`
- Creates: `src/worker/files/sniff.ts`: `export function sniffFile(kind: FileKind, filename: string, head: Buffer): { ok: boolean; reason?: string }` (extension check, magic bytes for zip, usdz (zip), fbx binary header, stl ascii or binary, obj text)
- Creates: `src/worker/images.ts`: `export async function reencodeImage(buf: Buffer): Promise<{ webp: Buffer; width: number; height: number }>` (sharp, strips metadata, rejects SVG and non-raster input, max 4096 px side)
- Creates: `src/worker/render/thumbnail.ts`: `export async function renderThumbnail(glb: Buffer): Promise<Buffer>` (1024 by 1024 WebP)
- Creates: `src/worker/index.ts`: `export async function startWorker(): Promise<{ stop: () => Promise<void> }>`. It registers handlers for every `JOBS` name and schedules `cleanup-staging` hourly and `purge-deleted` daily.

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
- Preserve: The worker never unpacks ZIP or USDZ files. Thumbnail rendering blocks all network requests except the local GLB and the local model-viewer script. SVG images are rejected. The `embed-model` handler is a registered stub that Phase 6 fills.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Modify: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` (add `@gltf-transform/core`, `gltf-validator`, `sharp`, `playwright-core`, `@google/model-viewer` at pinned versions)
- Modify: `src/server/services/files.ts` (only for the Phase 4 debt items)
- Create: `src/worker/index.ts`, `src/worker/jobs/validate-upload.ts`, `src/worker/jobs/render-thumbnail.ts`, `src/worker/jobs/cleanup.ts`, `src/worker/jobs/embed-model.ts`
- Create: `src/worker/glb/validate.ts`, `src/worker/glb/stats.ts`, `src/worker/files/sniff.ts`, `src/worker/images.ts`, `src/worker/render/thumbnail.ts`, `src/worker/render/viewer.html`
- Create: `tests/fixtures/README.md`, `tests/fixtures/cube.glb`, `tests/fixtures/chair.glb`, `tests/fixtures/external-uri.glb`, `tests/fixtures/not-a-glb.glb`, `tests/fixtures/reference.png`, `tests/fixtures/evil.svg`, `scripts/make-fixtures.ts`
- Create: `tests/unit/glb-validate.test.ts`, `tests/unit/glb-stats.test.ts`, `tests/unit/sniff.test.ts`, `tests/unit/images.test.ts`, `tests/integration/worker-validate.test.ts`, `tests/integration/thumbnail.test.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-05/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-05/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 4: files.ts promoteValidatedFile: add expectedStorageKey; after the lock update only WHERE status=pending AND storage_key matches, else throw conflict (race with a new createUpload)
- From Phase 4: files.ts completeUpload: when the model already has a ready GLB, keep model status ready while a replacement GLB validates (Coordinator ruling refining the plan text)
- From Phase 4: Worker must re-check the staging object size before validation (presigned PUT does not sign Content-Length)

## Tasks
task-1: Write `scripts/make-fixtures.ts` and the fixtures. Create `cube.glb` and `chair.glb` with `sculta eval --strict --out <file>.glb`. Create `external-uri.glb` with `@gltf-transform/core` so that its image references an external `uri`. Document each fixture, its command, and its triangle count from `sculta inspect --json` in `tests/fixtures/README.md`.
task-2: Write `validate.ts`, `stats.ts`, `sniff.ts`, `images.ts` test-first with the fixtures.
task-3: Write `validate-upload.ts`: load from `staging/`, validate by target and kind, move a valid object to `models/<modelId>/<kind>.<ext>` or `media/<modelId>/<mediaId>.webp`, store `sha256`, `size_bytes`, `validation_report`, and `stats`. A valid GLB sets the model `ready` and enqueues `render-thumbnail` when the model has no thumbnail, then `embed-model`. An invalid GLB sets the file `rejected` and the model `failed`. Write `cleanup.ts`: remove `staging/` objects older than 24 hours and purge files and rows of models deleted more than 30 days ago.
task-4: Write `viewer.html`, `thumbnail.ts`, and `render-thumbnail.ts` with `playwright-core` Chromium. Serve the GLB and `@google/model-viewer` from in-memory routes. Abort every other request. Use a neutral studio background, auto-framing, and a 30 second timeout. On failure, log the error and leave the thumbnail empty.

## Done When
- `validateGlb` accepts `cube.glb` and `chair.glb`, and rejects `external-uri.glb` and `not-a-glb.glb` with a reason in the report.
- `reencodeImage` rejects `evil.svg` and returns WebP without EXIF for `reference.png`.
- After `completeUpload` of `cube.glb` and one worker run, the model is `ready`, `stats.triangles` equals the triangle count recorded in `tests/fixtures/README.md`, and a thumbnail media row exists with status `ready`.
- `renderThumbnail(cube.glb)` returns a non-empty 1024 by 1024 WebP and makes no external network request.
- `cleanup-staging` removes a staging object older than 24 hours and keeps a newer one.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm vitest run --project unit tests/unit/glb-validate.test.ts tests/unit/glb-stats.test.ts tests/unit/sniff.test.ts tests/unit/images.test.ts`
  - `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/worker-validate.test.ts tests/integration/thumbnail.test.ts`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`:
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

## Reviewer Checklist (the reviewer will inspect these)
- Chromium request routing aborts all non-local requests.
- Validation reads at most the capped size into memory.
- No job handler swallows an error without setting a rejected or failed status.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-05/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-05/journal.md`, then return that block and the matching status line from `erp.md`.
