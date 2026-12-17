# Phase 3: Request notes and reference images

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Requests carry a private note and validated reference images in REST and MCP, and the note never leaks.
- Phase Request: Add a private `note` and up to 5 reference images to model requests in the services, the REST API, and the MCP server, as DESIGN.md describes. Add `update_request` and `complete_request_upload`. Make request views viewer-aware so that only the requester, the claimer, and admins see the note. Update `/privacy`.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-03` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-03/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phase 1 is done (refs/plans/kits-collections-observability/phase-01/impl). The app and worker log JSON through pino (`src/server/observability/logger.ts`, `errorSummary` for errors), set request ids, and serve Prometheus metrics: app on port 9464 from `src/instrumentation.ts`, worker on port 9465 from `src/worker/index.ts`. Metric names: `polyshelf_http_request_duration_seconds{method,route,status}`, `polyshelf_mcp_tool_calls_total{tool,outcome}`, `polyshelf_job_duration_seconds{queue,outcome}`, `polyshelf_queue_jobs{queue,state}` with states ready, deferred, active, failed, `polyshelf_voyage_calls_total{kind,outcome}`, `polyshelf_voyage_request_duration_seconds{kind}`, `polyshelf_voyage_circuit_open`, `polyshelf_search_duration_seconds{kind}`. Routes `/api/health` and `/api/ready` exist. `checkReadiness` in `src/server/services/health.ts` has 2 s timeouts but does not coalesce concurrent calls. Errors in logs use `errorSummary(err)`. `apiRoute` now requires a `route` template option, such as `route: "/api/v1/requests/:id"`.
- Code Context: 
  - `src/server/services/requests.ts`: `createRequest(db, actor, { title, prompt, category? })`, `listRequests(db, { status?, mine?, cursor?, limit? })`, `getRequest(db, id)`, `claimRequest`, `fulfillRequest`, `cancelRequest`. Each mutation uses one atomic UPDATE with a status condition and writes `audit`.
  - `src/server/api/openapi.ts:20` `requestView(row)` has no viewer argument today. Its callers: `src/server/mcp/tools/requests.ts`, `src/app/api/v1/requests/route.ts`, and the `[id]`, claim, cancel, and fulfill routes. Find every caller with `rg -n requestView src`. Every one must pass the real viewer.
  - Upload pattern to reuse for request images: `createUpload` (`src/server/services/files.ts:60`) issues a presigned PUT into staging with `safeFilename`, size caps, the per-user storage cap, the daily upload cap, and an advisory lock for count limits. `completeUpload` (`files.ts:236`) enqueues `validate-upload`. `promoteValidatedFile` (`files.ts:335`) moves a validated object. The image path in `src/worker/jobs/validate-upload.ts` validates images with sharp. Add `target: "request_media"` with `requestId` and reuse the same image checks.
  - Who may upload request images: only the requester, only while the request is `open`, at most 5 rows per request counting every status except rejected. Use the same advisory-lock pattern as files.ts.
  - Note rules: `note` is `text NOT NULL DEFAULT ''`, max 4000 chars. Only the requester, the claimer, and admins receive it. A read key of the requester counts as the requester. The note never goes to `logger`, metrics, Voyage, or audit metadata.
  - Run `pnpm db:generate` to create the migration. The drizzle config needs no database connection. Commit nothing, the Coordinator commits.
  - Integration tests use `tests/integration/helpers/` (auth, db, http, storage) and the running test containers. Look at `tests/integration/requests.test.ts`, `rest-requests.test.ts`, and `mcp.test.ts` for patterns.
  - Rate limits: add buckets `requestUpdate` and `requestUpload` to `LIMITS` in `src/server/auth/rate-limit.ts`, near the existing `request` bucket values.
  - Every new REST route passes its `route` template to `apiRoute`.
- Interfaces:
- Changes: `src/server/api/openapi.ts`: `export async function requestView(row: ModelRequest, viewer: Actor | null, storage: Storage, db: Db): Promise<RequestView>`, where `RequestView` omits `apiKeyId`, includes `note` only for the requester, the claimer, and admins, and includes `images: { id: string; url: string; width: number | null; height: number | null }[]` for ready images.
- Creates: `src/server/services/requests.ts`: `export async function updateRequest(db: Db, actor: Actor, id: string, input: UpdateRequestInput): Promise<ModelRequest>` (only the requester, only while `open`)
- Creates: `src/server/services/files.ts`: `export async function createRequestUpload(db: Db, storage: Storage, actor: Actor, requestId: string, file: { filename: string; sizeBytes: number; contentType: string }): Promise<{ uploadId: string; url: string; expiresAt: string }>` and `export async function completeRequestUpload(db: Db, actor: Actor, requestId: string, uploadId: string, enqueue: Enqueue): Promise<UploadStatus>`
- Changes: `JobPayloads["validate-upload"].target` becomes `"file" | "media" | "request_media"`, with `requestId` in place of `modelId` for `request_media`.
- Changes: `createRequestInput` gains `note?: string` (max 4000) and `images?: { filename; sizeBytes; contentType }[]` (max 5). New `updateRequestInput`: `title?`, `prompt?`, `note?`, `images?`.
- Creates: MCP tools `update_request` and `complete_request_upload`. `request_new_model` returns `uploads: { uploadId, url, expiresAt }[]`.

## Invariants & Boundaries
- Preserve: The note never goes to Voyage AI, logs, or metrics. Images are visible to everyone who can see the request. Images use the existing size cap, storage cap, daily upload cap, and image validation. The web UI comes in Phase 9.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.
- Phase 2 runs in parallel in another worktree and owns compose.yaml, monitoring files, metrics.ts, health.ts, instrumentation.ts, and worker/index.ts. Do not edit any file outside the Phase 3 list. The web UI for notes and images is Phase 9.

## Files
Allowed production and test paths:
- Modify: `src/server/db/schema.ts` (`request_media` table, `model_request.note`), `drizzle/` (generated migration, snapshot, and journal)
- Modify: `src/server/services/requests.ts`, `src/server/services/files.ts`, `src/server/services/schemas.ts`, `src/server/queue/jobs.ts`, `src/worker/jobs/validate-upload.ts`, `src/server/auth/rate-limit.ts`
- Modify: `src/server/api/openapi.ts`, `src/server/mcp/tools/requests.ts`
- Modify: `src/app/api/v1/requests/route.ts`, `src/app/api/v1/requests/[id]/route.ts` (GET with viewer, new PATCH), `src/app/api/v1/requests/[id]/claim/route.ts`, `src/app/api/v1/requests/[id]/fulfill/route.ts`, `src/app/api/v1/requests/[id]/cancel/route.ts`
- Create: `src/app/api/v1/requests/[id]/images/route.ts`, `src/app/api/v1/requests/[id]/images/[imageId]/complete/route.ts`
- Modify: `src/app/(site)/privacy/page.tsx`
- Modify: `tests/integration/requests.test.ts`, `tests/integration/rest-requests.test.ts`, `tests/integration/mcp.test.ts`, `tests/e2e/smoke.spec.ts`
- Create: `tests/integration/request-media.test.ts`


Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-03/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-03/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing integration tests for note privacy for each viewer type in services, REST, and MCP, the 5-image cap, and `update_request` rules.
- task-2: Add the schema, the migration, and the service functions. Route `request_media` through validate-upload with the image path.
- task-3: Make `requestView` viewer-aware and update every caller. Add the REST routes, the MCP tools, the OpenAPI entries, and rate-limit buckets `requestUpdate` and `requestUpload`.
- task-4: Update `/privacy` sections 2, 3, and 5 for request notes, request images, and server logs, and extend the smoke e2e test to check the new text.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- An anonymous viewer, another user, and a read key of another user never receive `note` from `GET /api/v1/requests`, `GET /api/v1/requests/{id}`, `list_requests`, or any mutation response. The requester, the claimer, and an admin receive it.
- A sixth image fails with `invalid_input` before any upload URL is issued.
- A non-image file fails validation and its row becomes `rejected`.
- `update_request` on a claimed request or another user's request fails and changes nothing.
- `/privacy` names request notes, request images, and server logs.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-03`, once each:
  - `pnpm exec vitest run --project integration tests/integration/requests.test.ts tests/integration/rest-requests.test.ts tests/integration/request-media.test.ts tests/integration/mcp.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- Every path that returns a request uses `requestView` with the real viewer.
- The note is never part of embedding input, log fields, or metric labels.
- The advisory lock prevents a race past 5 images.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-03`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-03/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-03/journal.md`, then return that block and the matching status line from `erp.md`.

## Wave note
Another phase runs integration tests against the same test containers at the same time. If an integration test fails with signs of data from another run, such as unexpected rows, rerun that command once and record both results.
This phase runs in its own git worktree `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-03` on branch `refract/kits-collections-observability/phase-03`. Edit and test code only there. Write `notes.md` and `journal.md` in the main checkout at the absolute paths above. Integration tests share the test containers with the main checkout. Run only the Worker Checks, and run them once each.
