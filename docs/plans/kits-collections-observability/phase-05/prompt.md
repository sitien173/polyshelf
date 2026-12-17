# Phase 5: Kits data model, services, and ZIP builder

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Kits exist in the service layer, and the worker builds a correct cached ZIP that a download serves only while its hash is current.
- Phase Request: Add kits as DESIGN.md "Data model" and "Kit ZIP" describe: the `kit`, `kit_model`, and `kit_download_event` tables, the owner rule in Postgres, the shared visibility predicate, the kit services, streaming storage methods, and the `build-kit-zip` worker job with hash checks.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-05/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 4 are done. Phase 1: pino logger with `errorSummary(err)` for every error log, request ids, Prometheus metrics, `/api/health`, `/api/ready`. `apiRoute` requires a `route` template option, such as `route: "/api/v1/models/:id/thumbnail"`. Phase 2: monitoring stack in compose.yaml. Phase 3: request notes and up to 5 request images (`request_media` table, migration `drizzle/0002_*.sql`), viewer-aware `requestView(row, viewer, storage, db)`, MCP tools `update_request` and `complete_request_upload`, rate-limit buckets `requestUpdate` and `requestUpload`, and cleanup of expired request image reservations in `src/worker/jobs/cleanup.ts`. Phase 4: `listMyModels` returns `Page<MyModel>`; services `setThumbnail`, `deleteFile`, `deleteMedia`; `loadOwnedModel` (read-only ownership check) next to `loadManagedModel` (write); MCP owner tools in `src/server/mcp/tools/owner.ts`; rate-limit bucket `ownerWrite`. `deleteFile` recomputes model status under a model row lock (`SELECT ... FOR UPDATE` on `model`); `completeUpload` takes the same lock. Reuse that lock pattern for kit membership changes that read model state.
- Code Context: 
  - Visibility today is written twice: `loadVisibleModel` and `listModels` in `src/server/services/models.ts`. Other viewers see a model only when it is `ready`, `public` (check `modelVisibility` values in `src/server/db/schema.ts`, line 35), and not deleted. The owner and admins see more. Extract this into `visibleModelCondition(viewer)` with no behaviour change, then use it for kit members.
  - `model` table: `src/server/db/schema.ts` line 110. Add `UNIQUE (id, owner_id)` on `model` and the composite foreign key `kit_model (model_id, owner_id) -> model (id, owner_id)`. `UNIQUE (kit_id, position)` must be `DEFERRABLE INITIALLY DEFERRED` so that reorder works in one transaction. If Drizzle cannot express the deferrable constraint, add it as hand-written SQL in the generated migration file, after `pnpm db:generate`, and keep the snapshot consistent.
  - Read DESIGN.md "Data model" and "Kit ZIP" for every column and rule of `kit`, `kit_model`, and `kit_download_event`. Kit slugs follow the same slug helper that models use (find it with `rg -n slug src/server/services/models.ts`).
  - Queue: `src/server/queue/boss.ts` `enqueue(name, payload, opts?: { singletonKey })` and `KEYED_QUEUES` with policy "short" (one queued job per key). Add `build-kit-zip` to `JobPayloads` in `src/server/queue/jobs.ts` and to `KEYED_QUEUES`. Extend `enqueue` opts with `startAfter?: number` (seconds) and pass it to `boss.send`. Verify the option name in `node_modules/pg-boss/dist/types.d.ts`. Enqueue kit builds with `singletonKey: kitId` and `startAfter: 30`.
  - Worker: register `build-kit-zip` in `src/worker/index.ts` through the existing `instrumentJob` wrapper, with one job at a time (`localConcurrency: 1`, batch size 1; verify option names). Phase 2 added a 15 s collection loop there. Keep it.
  - Storage: add `getStream(key): Promise<Readable>` (GetObject Body as a Node stream) and `putStream(key, body, contentType)` with `Upload` from `@aws-sdk/lib-storage` pinned to 3.1191.0, the same version as `@aws-sdk/client-s3`. Use 8 MB parts and queue size 2. Update the fake storage in `tests/integration/helpers/storage.ts` if one exists for these methods.
  - ZIP library: `yazl` 3.3.1 (and `@types/yazl` if needed) writes ZIP64 and streams with backpressure. Use store mode (no compression), because GLB and images are already compressed. Pick another library only if yazl cannot do this, and record why.
  - The kit ZIP holds every ready file of each visible member, `LICENSES.txt`, and `manifest.json`. Path inside the ZIP: one folder per member with a safe name from `safeFilename` in `src/server/services/files.ts`, unique per member.
  - Test fixtures: README.md, chair.glb, cube.glb, evil.svg, external-uri.glb, not-a-glb.glb, reference.png.
  - `MAX_KIT_ZIP_BYTES` in `src/lib/env.ts`, default 2147483648. Add it to `.env.example` and, if needed, a small value in `.env.test` for the size-limit test.
  - Enqueue hooks: `updateModel`, `setModelHidden`, `deleteModel` in models.ts, `promoteValidatedFile` and `deleteFile` in files.ts call `enqueueKitRebuilds(db, enqueue, modelId)`. Services receive `enqueue` as a parameter, as in v1. If a function has no `enqueue` parameter today, add an optional `deps: { enqueue }` parameter in the existing style, and update its callers (`rg -n "<function>(" src tests`). Callers in `src/app` and `src/server/mcp` already have `enqueue` available from `@/server/queue/boss`. The worker's `promoteValidatedFile` path uses the worker's enqueue.
- Interfaces:
- Creates: `src/server/services/visibility.ts`: `export function visibleModelCondition(viewer: Actor | null): SQL`
- Creates: `src/server/services/kits.ts`: `createKit(db, actor, input: CreateKitInput): Promise<Kit>`, `updateKit(db, actor, idOrSlug, input: UpdateKitInput): Promise<Kit>`, `deleteKit(db, actor, idOrSlug): Promise<void>`, `getKit(db, storage, viewer: Actor | null, idOrSlug): Promise<KitDetail>`, `listKits(db, viewer, query: { owner?: string; cursor?: string; limit?: number }): Promise<Page<KitCard>>`, `addKitModels(db, actor, idOrSlug, models: string[]): Promise<KitDetail>`, `removeKitModels(db, actor, idOrSlug, models: string[]): Promise<KitDetail>`, `reorderKitModels(db, actor, idOrSlug, models: string[]): Promise<KitDetail>`, `getKitDownload(db, storage, viewer, idOrSlug, channel: Channel): Promise<{ status: "ready"; url: string; expiresAt: string; sizeBytes: number; sha256: string } | { status: "building" } | { status: "failed"; reason: string }>`, `enqueueKitRebuilds(db, enqueue, modelId: string): Promise<void>`. Every service that takes `enqueue` receives it as a parameter, as in v1.
- Creates: `src/server/services/kit-zip.ts`: `export function kitBuildHash(kit: { title: string }, members: { modelId: string; title: string; license: string; fileShas: string[] }[]): string`
- Creates: `src/server/storage/s3.ts`: `getStream(key: string): Promise<Readable>`, `putStream(key: string, body: Readable, contentType: string): Promise<void>`
- Creates: queue `build-kit-zip` with payload `{ kitId: string }`, one queued job for each kit, start after 30 s.

## Invariants & Boundaries
- Preserve: A kit holds only the owner's models. The ZIP holds all ready files of each visible member plus `LICENSES.txt` and `manifest.json`. Limits: 50 members and `MAX_KIT_ZIP_BYTES` (default 2147483648). The worker builds one kit at a time and never loads a whole file into memory. REST, MCP, and web UI come later.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Modify: `package.json`, `pnpm-lock.yaml` (add one streaming ZIP library with ZIP64 support, and `@aws-sdk/lib-storage` at the same version as `@aws-sdk/client-s3`)
- Modify: `src/server/db/schema.ts`, `drizzle/` (generated migration, snapshot, and journal)
- Create: `src/server/services/visibility.ts`, `src/server/services/kits.ts`, `src/server/services/kit-zip.ts`, `src/worker/jobs/build-kit-zip.ts`
- Modify: `src/server/services/models.ts` (use the visibility predicate, enqueue kit rebuilds in `updateModel`, `setModelHidden`, and `deleteModel`), `src/server/services/files.ts` (enqueue kit rebuilds in `promoteValidatedFile`, `deleteFile`), `src/server/services/downloads.ts` (`recordKitDownload`), `src/server/services/schemas.ts`
- Modify: `src/server/storage/s3.ts` (`getStream`, `putStream`), `src/server/queue/jobs.ts`, `src/server/queue/boss.ts`, `src/worker/index.ts`, `src/lib/env.ts`, `.env.example`, `.env.test`
- Create: `tests/unit/kit-hash.test.ts`, `tests/integration/kits.test.ts`, `tests/integration/kit-zip.test.ts`, `tests/integration/visibility.test.ts`
- Modify: callers of `updateModel`, `setModelHidden`, `deleteModel`, `promoteValidatedFile`, `deleteFile` only where a new `enqueue` argument must be passed (`src/app/**/actions.ts`, `src/app/api/v1/**/route.ts`, `src/server/mcp/tools/*.ts`, `src/worker/jobs/validate-upload.ts`, and their tests)
- Modify: `tests/integration/helpers/storage.ts` (stream methods)

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-05/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-05/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing unit tests for `kitBuildHash` and failing integration tests for the owner rule, ordering, visibility of members, and ZIP contents with the `cube.glb` and `chair.glb` fixtures.
- task-2: Add the schema, the migration with `UNIQUE (id, owner_id)` on `model` and the composite foreign key, and `visibleModelCondition`. Refactor `listModels` and `loadVisibleModel` to use it with no change in behaviour.
- task-3: Add the kit services and the rebuild hooks.
- task-4: Add streaming storage methods and the `build-kit-zip` job: check limits, stream every ready file into the ZIP, write `LICENSES.txt` and `manifest.json`, upload with `putStream`, store hash, size, and sha256, and schedule removal of the old key after 1 hour.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- Adding another user's model fails with `forbidden`, and a direct SQL insert fails on the foreign key.
- A built ZIP lists every ready file of each visible member, `LICENSES.txt`, and `manifest.json`.
- After a member is hidden, `getKitDownload` returns `building` until the rebuild finishes, and the new ZIP leaves out that member.
- A kit with 51 members, or with a total size over `MAX_KIT_ZIP_BYTES`, ends with `failed` and a reason.
- The existing models, search, and browse tests pass with the shared predicate.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm exec vitest run --project unit tests/unit/kit-hash.test.ts`
  - `pnpm exec vitest run --project integration tests/integration/kits.test.ts tests/integration/kit-zip.test.ts tests/integration/visibility.test.ts tests/integration/models.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- The ZIP stream applies backpressure and never buffers a whole file.
- The hash covers every input that changes ZIP content.
- `setModelHidden`, `deleteModel`, `updateModel`, `promoteValidatedFile`, and `deleteFile` all enqueue rebuilds.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-05/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-05/journal.md`, then return that block and the matching status line from `erp.md`.
