# Phase 6: Kits in the REST API and the MCP server

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Agents and REST clients can manage kits and download kit ZIPs.
- Phase Request: Expose kits through REST and MCP as DESIGN.md "API surface" describes: `create_kit`, `update_kit`, `delete_kit`, `get_kit`, `list_kits`, `add_kit_models`, `remove_kit_models`, `reorder_kit_models`, `download_kit`, and the matching `/api/v1/kits` routes.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-06/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 5 are done. Key facts: `apiRoute` requires a `route` template option, such as `route: "/api/v1/kits/:id/models"`. Errors log only through `errorSummary(err)` from `src/server/observability/logger.ts`. Read keys may call `list_*`, `get_*`, `search_*`, `get_upload_status`, and `download_*`. `Page` default 24, maximum 60. Phase 5 added the kit tables, `visibleModelCondition`, the kit services in `src/server/services/kits.ts`, and the `build-kit-zip` worker. Mutating kit services take an optional trailing `deps: { enqueue }`. Pass `{ enqueue }` from `@/server/queue/boss` in every adapter. `getKitDownload` returns `{ status: "ready", url, expiresAt, sizeBytes, sha256 }`, `{ status: "building" }`, or `{ status: "failed", reason }`, and records the download itself.
- Code Context: 
  - Exported kit service functions today:
    - `line 166: export async function enqueueKitBuild(`
    - `line 188: export async function enqueueKitRebuilds(`
    - `line 310: export async function createKit(`
    - `line 338: export async function updateKit(`
    - `line 380: export async function deleteKit(`
    - `line 395: export async function getKit(`
    - `line 460: export async function listKits(`
    - `line 577: export function addKitModels(`
    - `line 590: export function removeKitModels(`
    - `line 624: export function reorderKitModels(`
    - `line 664: export async function getKitDownload(`
  - Kit input schemas `createKitInput` and `updateKitInput` are in `src/server/services/schemas.ts`. Add shared schemas for model id lists there if needed.
  - MCP: copy the style of `src/server/mcp/tools/owner.ts` and `models.ts`. Register `registerKitTools` in `src/server/mcp/server.ts`. `download_kit` returns the service result as is, so an agent sees `building` and can retry.
  - REST: copy the style of `src/app/api/v1/models/[id]/route.ts` and `src/app/api/v1/models/[id]/thumbnail/route.ts`. The download route returns HTTP 202 with header `Retry-After: 30` and body `{ status: "building" }` while building, HTTP 200 with the ready body, and for `failed` the status code that `AppError` mapping or the existing download route uses for a non-downloadable state (read `src/app/api/v1/models/[id]/download/route.ts` and `src/server/services/errors.ts` and pick the closest code, then record the choice).
  - Rate-limit bucket `kitWrite` in `src/server/auth/rate-limit.ts`, applied in the kit services for every write, per user and per key, in the same style as `ownerWrite`. Adding the call in the service is allowed: `src/server/services/kits.ts` joins the file set only for this.
  - `tests/integration/rest-requests.test.ts` has an OpenAPI path list test that must include the new paths.
  - Integration vitest runs need the prefix `PLAYWRIGHT_BROWSERS_PATH=0`.
- Interfaces:
- Uses: every kit service from Phase 5.
- Creates: MCP tools `create_kit`, `update_kit`, `delete_kit`, `get_kit`, `list_kits`, `add_kit_models`, `remove_kit_models`, `reorder_kit_models`, `download_kit`.

## Invariants & Boundaries
- Preserve: Adapters only call Phase 5 services. A download that is not ready returns `building`, and REST returns HTTP 202 with `Retry-After: 30`.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Create: `src/server/mcp/tools/kits.ts`; Modify: `src/server/mcp/server.ts`
- Create: `src/app/api/v1/kits/route.ts`, `src/app/api/v1/kits/[id]/route.ts`, `src/app/api/v1/kits/[id]/models/route.ts` (POST add, DELETE remove, PUT order), `src/app/api/v1/kits/[id]/download/route.ts`
- Modify: `src/server/api/openapi.ts`, `src/server/auth/rate-limit.ts`
- Create: `tests/integration/rest-kits.test.ts`; Modify: `tests/integration/mcp.test.ts`
- Modify: `src/server/services/kits.ts` (only to call `checkRateLimit("kitWrite", ...)`), `src/server/services/schemas.ts` (shared input schemas), `tests/integration/rest-requests.test.ts` (only the OpenAPI path list)

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-06/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-06/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing REST and MCP tests for each tool and route, including read-key denial and the 202 response.
- task-2: Add the MCP tools, the REST routes, OpenAPI entries, and rate-limit bucket `kitWrite`.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- Each kit tool and route works for the owner and fails with `forbidden` for another user and for a read key on writes.
- `GET /api/v1/kits/{id}/download` returns 202 with `Retry-After` while building, then 200 with a presigned URL, size, and sha256.
- `reorder_kit_models` with a different set fails with `invalid_input` and changes nothing.
- `/api/v1/openapi.json` lists every kit route.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-kits.test.ts tests/integration/mcp.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- Tool descriptions say when to use each tool, in the style of the existing tools.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-06/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-06/journal.md`, then return that block and the matching status line from `erp.md`.
