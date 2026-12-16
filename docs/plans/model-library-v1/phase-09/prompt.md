# Phase 9: MCP server

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: An MCP client with an API key lists and calls every tool.

## Phase Request
Expose the MCP tools in DESIGN.md "MCP server /api/mcp" over Streamable HTTP in stateless mode with API key auth.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-09/base`
- Prior State: Phases 1 to 6 done. Services in src/server/services/ take db: Db first: categories (ensureCategory, listCategories, getCategoryBySlug, mergeCategories), tags, audit (accepts Db | Tx; Tx exported from src/server/db/client.ts), models (createModel, updateModel, deleteModel, getModel, listModels, setModelHidden), files (createUpload, completeUpload, promoteValidatedFile), downloads (createDownload), search (searchModels, relatedModels, rrfMerge), embeddings, api-keys (uses getDb()). Auth: src/server/auth/{auth.ts getAuth(), actor.ts actorFromHeaders/requireActor/getWebActor, rate-limit.ts checkRateLimit, ip.ts hashIp}. Queue: src/server/queue/{boss.ts enqueue, queueOptions; jobs.ts}. Storage: src/server/storage/s3.ts getStorage. Worker in src/worker/. Integration helpers: tests/integration/helpers/{db.ts setupTestDb, auth.ts createTestUser/createTestApiKey, storage.ts createTestStorage/putToUrl}. Errors: AppError(code, message) in services/errors.ts with httpStatus. Phase 7 added requests.ts and reports.ts services. Phase 8 added src/server/api/{handler.ts (apiRoute, errorResponse), openapi.ts (buildOpenApi plus REST-only input schemas; Phase 9 debt moves them to schemas.ts)} and REST routes under src/app/api/v1. REST read/write routes accept API keys only. .env.test sets VOYAGE_API_KEY= so tests never call Voyage. @modelcontextprotocol/server 2.5.0 and @modelcontextprotocol/client 2.5.0 are not installed yet: add them (server as dependency, client as devDependency).
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: every service function from Phases 2 to 7. `actorFromHeaders`, `requireActor` from Phase 3. `errorResponse` from Phase 8.
- Creates: `src/server/mcp/server.ts`: `export function createMcpServer(ctx: { actor: Actor; db: Db; storage: Storage; enqueue: Enqueue }): McpServer`
- Creates: tools `search_models`, `list_models`, `get_model`, `download_model`, `request_new_model`, `list_requests`, `claim_request`, `fulfill_request`, `cancel_request`, `upload_model`, `complete_upload`, `update_model`, `delete_model`, `list_categories`, `create_category`. `upload_model` input: model fields plus `files: { kind, filename, sizeBytes, contentType, role? }[]` (1 to 10 entries). It returns `{ model, uploads: createUpload result[] }`. `complete_upload` input: `{ model, uploadId }`.
- Creates: `src/app/api/mcp/route.ts`: `POST`, `GET`, and `DELETE` handlers.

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
- Preserve: Use `@modelcontextprotocol/server` 2.5.0 with `WebStandardStreamableHTTPServerTransport` and `sessionIdGenerator: undefined`. Create a new server and transport per request. Verify the SDK API with `npx ctx7@latest docs /modelcontextprotocol/typescript-sdk "<question>"` before coding. Resolve the actor with `actorFromHeaders(headers, "mcp", { allowSession: false })`. A request without a valid key gets HTTP 401. Tool input schemas reuse the Phase 4 Zod schemas. `download_model` returns a URL, never binary content. `upload_model` accepts no URL fields.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/server/mcp/server.ts`, `src/server/mcp/tools/models.ts`, `src/server/mcp/tools/uploads.ts`, `src/server/mcp/tools/requests.ts`, `src/server/mcp/tools/categories.ts`, `src/app/api/mcp/route.ts`
- Create: `tests/integration/mcp.test.ts`
- Modify: `package.json`, `pnpm-lock.yaml`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-09/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-09/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 8: handler.ts: map only req.json() parse errors to invalid_input instead of every SyntaxError
- From Phase 8: openapi.ts holds 7 REST input schemas; move them to src/server/services/schemas.ts so MCP tools can reuse them

## Tasks
task-1: Write `server.ts` and `route.ts` test-first. Each tool description is one or two plain sentences that tell an agent when to use it. Tool errors return `isError: true` with `code` and `message` text.
task-2: Write the four tool modules test-first. Write `tests/integration/mcp.test.ts` with the `@modelcontextprotocol/client` 2.5.0 client over Streamable HTTP against the route handler. Add `@modelcontextprotocol/client` as a dev dependency.
task-3: Test the full agent upload flow: `upload_model`, PUT to the returned URL, `complete_upload`, run the worker job inline, then `get_model` shows status `ready`.

## Done When
- `tools/list` returns exactly the 15 tool names above.
- A request with no key or a session cookie only returns HTTP 401.
- A `read` key can call `search_models` and `download_model`, and `upload_model` returns `isError: true` with code `forbidden`.
- `download_model` records a `download_event` with channel `mcp`.
- The agent upload flow ends with a `ready` model.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/mcp.test.ts`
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
- No tool accepts a URL to fetch.
- A new server and transport are created per request.
- The MCP route rejects cookie-only auth.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-09/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-09/journal.md`, then return that block and the matching status line from `erp.md`.
