# Phase 7: Collections

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Any signed-in user can keep public, unlisted, and private lists of visible models through REST and MCP.
- Phase Request: Add collections as DESIGN.md describes: the `collection` table with the `collection_visibility` enum, `collection_item`, the services, the REST routes, and the MCP tools `create_collection`, `update_collection`, `delete_collection`, `get_collection`, `list_my_collections`, `add_collection_models`, and `remove_collection_models`.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-07/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 6 are done. Key facts: `apiRoute` requires a `route` template option, such as `route: "/api/v1/collections/:id/models"`. Errors log only through `errorSummary(err)` from `src/server/observability/logger.ts`. Read keys may call `list_*`, `get_*`, `search_*`, `get_upload_status`, and `download_*`. `Page<T> = { items, nextCursor }` from `src/server/services/types.ts`, default 24, maximum 60. Phase 5 added `visibleModelCondition(viewer, { link })` and `managedModelCondition(viewer)` in `src/server/services/visibility.ts`. Phase 6 added kit MCP tools in `src/server/mcp/tools/kits.ts` and REST routes under `src/app/api/v1/kits/`, which are the closest pattern for this phase. Latest migration is `drizzle/0003_flawless_purple_man.sql`.
- Code Context: 
  - Copy the structure of `src/server/services/kits.ts`: `loadKitRow`, `loadManagedKit` (owner or admin check, then the rate limit), cursor pagination in `listKits`, and `audit(tx, actor, ...)` on writes. Reuse the same cursor helpers that `listKits` uses. Do not copy kit soft delete: collection delete is permanent, and `collection_item` rows cascade.
  - Member reads: show a member to a viewer only through `visibleModelCondition(viewer, ...)` or `managedModelCondition(viewer)` for the collection owner's own models, as `getKit` does. Item rows stay when a model is hidden, so the model returns after an admin unhides it.
  - Private collection: another user, a visitor, and a read key of another user get `not_found`. The owner and an admin see it. Unlisted: anyone with the id sees it.
  - Rate-limit bucket `collectionWrite` (120 per hour) in `src/server/auth/rate-limit.ts`, per user and per key, in the style of `checkKitWrite` in kits.ts.
  - Add twice is a no-op: use `onConflictDoNothing` on the (collection_id, model_id) primary key.
  - Generate the migration with `pnpm db:generate` after the schema change. Do not edit earlier migrations.
  - MCP: copy `src/server/mcp/tools/kits.ts` and register `registerCollectionTools` in `src/server/mcp/server.ts`. REST: copy `src/app/api/v1/kits/`. Add each new path to the OpenAPI path list test in `tests/integration/rest-requests.test.ts`.
  - `listCollectionsForModel` is for the Phase 9 web UI. Create it and test it in collections.test.ts. No route or tool needs it now.
  - Integration vitest runs need the prefix `PLAYWRIGHT_BROWSERS_PATH=0`.
- Interfaces:
- Uses: `visibleModelCondition` from Phase 5.
- Creates: `src/server/services/collections.ts`: `createCollection(db, actor, input): Promise<Collection>`, `updateCollection(db, actor, id, input): Promise<Collection>`, `deleteCollection(db, actor, id): Promise<void>`, `getCollection(db, storage, viewer: Actor | null, id, query: { cursor?: string; limit?: number }): Promise<CollectionDetail>`, `listMyCollections(db, actor, query): Promise<Page<CollectionCard>>`, `listCollectionsForModel(db, actor, modelId: string): Promise<{ id: string; name: string; contains: boolean }[]>`, `addCollectionModels(db, actor, id, models: string[]): Promise<CollectionDetail>`, `removeCollectionModels(db, actor, id, models: string[]): Promise<CollectionDetail>`

## Invariants & Boundaries
- Preserve: Private collections are visible only to their owner and admins. Other viewers never see a model that the shared visibility predicate hides. Item rows stay when a model is hidden. Delete is permanent.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Modify: `src/server/db/schema.ts`, `drizzle/` (generated migration, snapshot, and journal), `src/server/services/schemas.ts`, `src/server/auth/rate-limit.ts`
- Create: `src/server/services/collections.ts`, `src/server/mcp/tools/collections.ts`; Modify: `src/server/mcp/server.ts`
- Create: `src/app/api/v1/collections/route.ts`, `src/app/api/v1/collections/[id]/route.ts`, `src/app/api/v1/collections/[id]/models/route.ts` (POST add, DELETE remove)
- Modify: `src/server/api/openapi.ts`
- Create: `tests/integration/collections.test.ts`, `tests/integration/rest-collections.test.ts`; Modify: `tests/integration/mcp.test.ts`
- Modify: `tests/integration/rest-requests.test.ts` (only the OpenAPI path list)

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-07/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-07/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing tests for visibility of private and unlisted collections, hidden members, duplicates as no-ops, and ownership.
- task-2: Add the schema, migration, and services.
- task-3: Add the MCP tools, the REST routes, OpenAPI entries, and rate-limit bucket `collectionWrite`.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- Another user gets `not_found` for a private collection. Anyone with the link sees an unlisted collection.
- A hidden model disappears from a collection for other viewers and returns after an admin unhides it.
- Adding a model twice leaves one row.
- Each write fails for a read key and for another user.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts tests/integration/rest-collections.test.ts tests/integration/mcp.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- Collection reads use `visibleModelCondition` for members.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-07/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-07/journal.md`, then return that block and the matching status line from `erp.md`.
