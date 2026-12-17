# Phase 4: Owner tools for models and uploads

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: An owner's agent can see and fix every model it owns through MCP and REST.
- Phase Request: Add the owner tools for models and uploads to the MCP server and the REST API: `list_my_models` with a status filter and paging, `get_upload_status`, `delete_file`, `delete_media`, and `set_thumbnail`, as DESIGN.md "API surface" describes.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-04/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 3 are done. Phase 1: pino logger with `errorSummary(err)` for every error log, request ids, Prometheus metrics, `/api/health`, `/api/ready`. `apiRoute` requires a `route` template option, such as `route: "/api/v1/models/:id/thumbnail"`. Phase 2: monitoring stack in compose.yaml. Phase 3: request notes and up to 5 request images (`request_media` table, migration `drizzle/0002_*.sql`), viewer-aware `requestView(row, viewer, storage, db)`, MCP tools `update_request` and `complete_request_upload`, rate-limit buckets `requestUpdate` and `requestUpload`, and cleanup of expired request image reservations in `src/worker/jobs/cleanup.ts`.
- Code Context: 
  - `src/server/services/models.ts`: `assertCanWrite`, `canManage`, `loadVisibleModel`, `loadManagedModel` (owner or admin, rejects deleted), `listModels` (keyset `Page`), `listMyModels` (today returns a plain list, callers pass `{ limit: 100 }`). Callers of `listMyModels`: `src/app/(site)/dashboard/page.tsx` and `src/app/(site)/requests/page.tsx`. Find them with `rg -n listMyModels src tests`.
  - `src/server/services/files.ts`: `getUploadStatus` exists, no MCP tool calls it yet. Reuse `loadManagedModel` for ownership.
  - `Page<T>` lives in `src/server/services/types.ts`. Reuse the keyset cursor helpers in the same style as `listModels` or `listRequests`.
  - The model thumbnail is a media row reference on `model`. Read `src/server/db/schema.ts` for the exact column. `set_thumbnail` must accept only a ready media row of the same model.
  - Deleting the last ready GLB sets `model.status` to `draft`. Remove S3 objects after the database change commits. Use `storage.remove`. Log a removal failure with `errorSummary` and do not fail the request.
  - MCP tools register in `src/server/mcp/server.ts` through `registerXTools(define, ctx)` functions. Copy the style of `src/server/mcp/tools/models.ts` for descriptions and schemas.
  - Rate-limit bucket `ownerWrite` in `src/server/auth/rate-limit.ts`, applied in the services.
- Interfaces:
- Changes: `src/server/services/models.ts`: `export async function listMyModels(db: Db, actor: Actor, query: { status?: ModelStatus; cursor?: string; limit?: number }): Promise<Page<MyModel>>`
- Creates: `src/server/services/models.ts`: `export async function setThumbnail(db: Db, actor: Actor, idOrSlug: string, mediaId: string): Promise<void>`
- Creates: `src/server/services/files.ts`: `export async function deleteFile(db: Db, storage: Storage, actor: Actor, idOrSlug: string, fileId: string): Promise<void>` and `export async function deleteMedia(db: Db, storage: Storage, actor: Actor, idOrSlug: string, mediaId: string): Promise<void>`
- Creates: MCP tools `list_my_models`, `get_upload_status`, `delete_file`, `delete_media`, `set_thumbnail`.

## Invariants & Boundaries
- Preserve: Only the owner or an admin can change a model. Deleting the last ready GLB sets the model to `draft`. Deleted objects are removed from S3.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Modify: `src/server/services/models.ts` (`listMyModels` returns `Page<MyModel>` with a status filter, new `setThumbnail`), `src/server/services/files.ts` (new `deleteFile`, `deleteMedia`), `src/server/services/schemas.ts`, `src/server/auth/rate-limit.ts`
- Modify: `src/app/(site)/dashboard/page.tsx`, `src/app/(site)/requests/page.tsx`, `src/components/dashboard/my-models.tsx` (new `listMyModels` shape)
- Create: `src/server/mcp/tools/owner.ts`; Modify: `src/server/mcp/server.ts`
- Create: `src/app/api/v1/me/models/route.ts`, `src/app/api/v1/models/[id]/files/[fileId]/route.ts` (GET status, DELETE), `src/app/api/v1/models/[id]/media/[mediaId]/route.ts` (DELETE), `src/app/api/v1/models/[id]/thumbnail/route.ts` (PUT)
- Modify: `src/server/api/openapi.ts`
- Modify: `tests/integration/my-models.test.ts`, `tests/integration/mcp.test.ts`; Create: `tests/integration/owner-tools.test.ts`


Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-04/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-04/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing integration tests for each tool and route, including read-key denial for writes and another owner's model.
- task-2: Change `listMyModels` and update its 2 page callers and the dashboard component. Add `setThumbnail`, `deleteFile`, and `deleteMedia`.
- task-3: Add `src/server/mcp/tools/owner.ts`, the REST routes, OpenAPI entries, and rate-limit bucket `ownerWrite`.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- `list_my_models` with `status: "failed"` returns only the caller's failed models, paged.
- `delete_file` on the last ready GLB leaves the model in `draft` and removes the object from S3.
- `set_thumbnail` with a media id of another model fails with `not_found`.
- A read key gets `forbidden` from each write tool and route.
- The dashboard e2e tests still pass.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm exec vitest run --project integration tests/integration/my-models.test.ts tests/integration/owner-tools.test.ts tests/integration/mcp.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- Ownership checks live in the services, not in the adapters.
- S3 removal happens after the database change commits.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-04/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-04/journal.md`, then return that block and the matching status line from `erp.md`.
