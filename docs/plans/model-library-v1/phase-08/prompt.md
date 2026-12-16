# Phase 8: REST API v1 and OpenAPI

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: An HTTP client with an API key can do everything the services allow.

## Phase Request
Expose every service through the REST API in DESIGN.md "REST API /api/v1", with one error shape and an OpenAPI document generated from the Zod schemas.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-08/base`
- Prior State: Phases 1 to 6 done. Services in src/server/services/ take db: Db first: categories (ensureCategory, listCategories, getCategoryBySlug, mergeCategories), tags, audit (accepts Db | Tx; Tx exported from src/server/db/client.ts), models (createModel, updateModel, deleteModel, getModel, listModels, setModelHidden), files (createUpload, completeUpload, promoteValidatedFile), downloads (createDownload), search (searchModels, relatedModels, rrfMerge), embeddings, api-keys (uses getDb()). Auth: src/server/auth/{auth.ts getAuth(), actor.ts actorFromHeaders/requireActor/getWebActor, rate-limit.ts checkRateLimit, ip.ts hashIp}. Queue: src/server/queue/{boss.ts enqueue, queueOptions; jobs.ts}. Storage: src/server/storage/s3.ts getStorage. Worker in src/worker/. Integration helpers: tests/integration/helpers/{db.ts setupTestDb, auth.ts createTestUser/createTestApiKey, storage.ts createTestStorage/putToUrl}. Errors: AppError(code, message) in services/errors.ts with httpStatus. Phase 7 added services requests.ts (createRequest, listRequests, getRequest, claimRequest, fulfillRequest, cancelRequest) and reports.ts (createReport, listReports, resolveReport). Route handlers in Next.js 16 App Router receive (request, { params: Promise<P> }).
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: every service function from Phases 2 to 7. `actorFromHeaders`, `requireActor`, `hashIp`, `checkRateLimit` from Phase 3.
- Creates: `src/server/api/handler.ts`: `export function apiRoute<P>(opts: { auth: "public" | "read" | "write"; channel?: "rest" | "mcp" }, fn: (ctx: { req: Request; actor: Actor | null; params: P }) => Promise<unknown>): (req: Request, ctx: { params: Promise<P> }) => Promise<Response>`, `export function errorResponse(err: unknown): Response`
- Creates: `src/server/api/openapi.ts`: `export function buildOpenApi(): object` (OpenAPI 3.1 built with `z.toJSONSchema` from the Phase 4 schemas)
- Creates: REST paths exactly as DESIGN.md lists, plus `GET /models/{id}/related` and `POST /models/{id}/reports`. `POST /models/{id}/files` returns the `createUpload` result. The `{fileId}` path segment is the `uploadId`.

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
- Preserve: Route handlers parse input with the Phase 4 Zod schemas, resolve the actor with `actorFromHeaders(headers, "rest", { allowSession: true })`, call one service function, and map `AppError` to `{ error: { code, message } }` with `httpStatus`. No SQL in route files. Anonymous search applies `checkRateLimit("search_anon", hashIp(headers))`.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/server/api/handler.ts`, `src/server/api/openapi.ts`
- Create: `src/app/api/v1/models/route.ts`, `src/app/api/v1/models/search/route.ts`, `src/app/api/v1/models/[id]/route.ts`, `src/app/api/v1/models/[id]/files/route.ts`, `src/app/api/v1/models/[id]/files/[fileId]/complete/route.ts`, `src/app/api/v1/models/[id]/download/route.ts`, `src/app/api/v1/models/[id]/related/route.ts`, `src/app/api/v1/models/[id]/reports/route.ts`
- Create: `src/app/api/v1/categories/route.ts`, `src/app/api/v1/tags/route.ts`, `src/app/api/v1/requests/route.ts`, `src/app/api/v1/requests/[id]/route.ts`, `src/app/api/v1/requests/[id]/claim/route.ts`, `src/app/api/v1/requests/[id]/fulfill/route.ts`, `src/app/api/v1/requests/[id]/cancel/route.ts`, `src/app/api/v1/openapi.json/route.ts`
- Create: `tests/integration/helpers/http.ts`, `tests/integration/rest-models.test.ts`, `tests/integration/rest-requests.test.ts`, `tests/integration/rest-errors.test.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-08/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-08/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 3: auth.ts: exported lazy `auth` Proxy lacks a has trap; add Reflect.has trap or remove the Proxy in favor of getAuth()
- From Phase 4: models.ts decodeCursor: cap download cursor at 2147483647 so bad cursors give invalid_input, not internal
- From Phase 4: files.ts daily upload cap: count and insert under a per-user advisory lock to stop concurrent overshoot
- From Phase 6: search.ts relatedModels: clamp limit to 1..24
- From Phase 6: render-thumbnail.ts: pass MAX_GLB_BYTES to getBuffer
- From Phase 7: requests.ts and reports.ts and files.ts/downloads.ts: when actor.apiKeyId is set, also call checkRateLimit with the key id (DESIGN.md: per user and per key; Coordinator ruling: DESIGN wins)
- From Phase 7: reports.ts createReport: validate reason at runtime against the 5 allowed values (invalid_input)

## Tasks
task-1: Write `handler.ts` and `tests/integration/helpers/http.ts` (calls route handlers directly with `Request` objects) test-first. Unknown errors return `internal` with no stack trace in the body.
task-2: Write the model, file, download, related, and report routes test-first.
task-3: Write the category, tag, request routes and `openapi.ts` test-first.

## Done When
- `GET /api/v1/models` without a key returns 200 with public ready models.
- `POST /api/v1/models` without a key returns 401 `{ error: { code: "unauthorized" } }`. With a `read` key returns 403. With a `read+write` key returns 201.
- `GET /api/v1/models/{id}/download?format=glb` with a key returns 200 with a `url` and records a `download_event` with channel `rest`.
- `GET /api/v1/models/search?q=reindeer` returns `mode` and `items`.
- `GET /api/v1/openapi.json` returns a document that lists every route in this phase.
- A key passed as `?api_key=` is ignored.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/rest-models.test.ts tests/integration/rest-requests.test.ts tests/integration/rest-errors.test.ts`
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
- Every write route uses `auth: "write"`. Download uses `auth: "read"`.
- Error bodies never contain stack traces or SQL.
- Route files contain no SQL.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-08/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-08/journal.md`, then return that block and the matching status line from `erp.md`.
