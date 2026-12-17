# Phase 1: Logs, request IDs, health checks, and metrics in code

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: The app and the worker emit redacted JSON logs and serve Prometheus metrics on ports 9464 and 9465, and `/api/health` and `/api/ready` work.
- Phase Request: Add structured logging, request IDs, liveness and readiness endpoints, and Prometheus metrics to the app and the worker, as DESIGN.md "Observability" describes for logs, health, and metrics. Replace every `console.*` call in `src/` with the logger. Metrics listen on internal ports only.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-01/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Plan base 55625e7. All checks pass at base: lint, typecheck, unit 106 tests, integration 269 tests, e2e 33 tests. No phase of this plan has run yet. `src/instrumentation.ts` does not exist.
- Code Context: 
  - `console.*` calls to replace now: `src/server/services/embeddings.ts:126`, `src/server/services/search.ts:259`, `src/server/api/handler.ts:22` (errorResponse), `src/server/mcp/server.ts:38`, `src/server/queue/boss.ts:10`, `src/worker/jobs/render-thumbnail.ts:80`, `src/worker/jobs/cleanup.ts:80`, `src/worker/jobs/validate-upload.ts:82,154,225,257,354`, `src/worker/index.ts:62`, and one in each of the 5 `src/app/(site)/**/actions.ts` files. Keep the calls in `src/server/db/seed*.ts` and `src/server/db/migrate.ts`.
  - `src/server/api/handler.ts` exports `apiRoute<P>(opts: { auth: "public" | "read" | "write"; channel? }, fn: ({ req, actor, params }) => Promise<unknown>)` and `errorResponse`. All REST routes and the MCP route use it.
  - `src/app/api/mcp/route.ts` wraps a stateless `WebStandardStreamableHTTPServerTransport` in `apiRoute({ auth: "read", channel: "mcp" })`.
  - `src/server/mcp/server.ts` has `McpCtx = { actor, db, storage, enqueue }` and a `define` helper of type `DefineTool` that wraps each tool and maps errors to `{ code, message }`. Count tool calls there.
  - `src/server/queue/boss.ts` exports `getBoss`, `KEYED_QUEUES`, `queueOptions`, and `enqueue(name, payload, opts?)`. Queues: validate-upload, embed-model, render-thumbnail, cleanup-staging, purge-deleted (see `src/server/queue/jobs.ts`).
  - `src/worker/index.ts` registers each `boss.work` handler.
  - `src/lib/env.ts` validates env with a Zod schema in `getEnv()`. Add `LOG_LEVEL` there as an enum of pino levels with default `info`.
  - `compose.yaml` app healthcheck now fetches `http://127.0.0.1:3000/`. Change only the URL to `/api/health`.
  - `vitest.config.ts` has projects `unit` and `integration`. Integration tests load `.env.test` and call route handlers directly. Look at existing files in `tests/integration/` and helpers `tests/integration/helpers/` for patterns.
  - `Storage` in `src/server/storage/s3.ts` has no head-bucket call. For the S3 readiness check, `checkReadiness` may use `HeadBucketCommand` from the installed `@aws-sdk/client-s3` through a small `ping()` method. If you add `ping()` to `Storage`, also update the fake storage in `tests/integration/helpers/storage.ts`. Both paths are allowed.
  - In tests, the metrics registry must allow repeated imports. Keep it on `globalThis`.
  - The Next.js `instrumentation.ts` `register()` must start the metrics server only when `process.env.NEXT_RUNTIME === "nodejs"`. Use a dynamic import there, so the Edge bundle does not include `node:http`.
- Interfaces:
- Creates: `src/server/observability/logger.ts`: `export const logger: Logger` (pino, JSON to stdout, redacts `authorization`, `cookie`, `*.authorization`, `*.cookie`, `*.apiKey`, `*.key`, `*.notes`, `*.note`), `export function childLogger(bindings: Record<string, string>): Logger`
- Creates: `src/server/observability/request-context.ts`: `export function runWithRequestId<T>(id: string, fn: () => T): T`, `export function getRequestId(): string | undefined`, `export function newRequestId(headers: Headers): string` (reuses a valid incoming `X-Request-Id`, otherwise a UUID)
- Creates: `src/server/observability/metrics.ts`: `export const metrics: { httpDuration: Histogram<"method" | "route" | "status">; mcpToolCalls: Counter<"tool" | "outcome">; jobDuration: Histogram<"queue" | "outcome">; queueDepth: Gauge<"queue" | "state">; voyageCalls: Counter<"kind" | "outcome">; voyageDuration: Histogram<"kind">; searchDuration: Histogram<"kind">; registry: Registry }`, kept on `globalThis` so that hot reload registers each metric once
- Creates: `src/server/observability/metrics-server.ts`: `export function startMetricsServer(port: number): Server` (`node:http`, serves only `GET /metrics`)
- Creates: `src/server/services/health.ts`: `export async function checkReadiness(db: Db, storage: Storage): Promise<{ postgres: boolean; s3: boolean; queue: boolean }>` (2 s timeout for each check)
- Changes: `apiRoute` in `src/server/api/handler.ts` gains an optional `route: string` option, the route template used as the metrics label. It sets the request id, returns `X-Request-Id` on every response, and records `httpDuration`.

## Invariants & Boundaries
- Preserve: No new user-facing behaviour. No monitoring stack services yet. Metrics have no label that holds a raw URL, a user id, or an email.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Modify: `package.json`, `pnpm-lock.yaml` (add `pino` and `prom-client`)
- Create: `src/server/observability/logger.ts`, `src/server/observability/request-context.ts`, `src/server/observability/metrics.ts`, `src/server/observability/metrics-server.ts`, `src/server/services/health.ts`, `src/instrumentation.ts`
- Create: `src/app/api/health/route.ts`, `src/app/api/ready/route.ts`
- Modify: `src/server/api/handler.ts`, `src/app/api/mcp/route.ts`, `src/server/mcp/server.ts`, `src/server/queue/boss.ts`, `src/worker/index.ts`, `src/worker/jobs/validate-upload.ts`, `src/worker/jobs/render-thumbnail.ts`, `src/worker/jobs/cleanup.ts`, `src/worker/jobs/embed-model.ts`, `src/server/services/embeddings.ts`, `src/server/services/search.ts`
- Modify: `src/app/(site)/upload/actions.ts`, `src/app/(site)/dashboard/actions.ts`, `src/app/(site)/admin/actions.ts`, `src/app/(site)/models/[slug]/actions.ts`, `src/app/(site)/requests/actions.ts`
- Modify: `src/lib/env.ts` (`LOG_LEVEL`, default `info`), `.env.example`, `.env.test`, `compose.yaml` (app healthcheck uses `/api/health`)
- Create: `tests/unit/logger.test.ts`, `tests/unit/metrics.test.ts`, `tests/integration/health.test.ts`, `tests/integration/request-id.test.ts`
- Modify: `src/server/storage/s3.ts` and `tests/integration/helpers/storage.ts` (only to add an S3 `ping()` for readiness, if you need it)
- Modify: `next.config.ts` (only if pino needs `serverExternalPackages`)
- Modify: every REST route file that calls `apiRoute` under `src/app/api/v1/` (only to pass the `route` template option): `src/app/api/v1/openapi.json/route.ts`, `src/app/api/v1/tags/route.ts`, `src/app/api/v1/categories/route.ts`, `src/app/api/v1/models/search/route.ts`, `src/app/api/v1/models/route.ts`, `src/app/api/v1/models/[id]/files/[fileId]/complete/route.ts`, `src/app/api/v1/models/[id]/files/route.ts`, `src/app/api/v1/models/[id]/reports/route.ts`, `src/app/api/v1/models/[id]/route.ts`, `src/app/api/v1/models/[id]/related/route.ts`, `src/app/api/v1/models/[id]/download/route.ts`, `src/app/api/v1/requests/route.ts`, `src/app/api/v1/requests/[id]/fulfill/route.ts`, `src/app/api/v1/requests/[id]/cancel/route.ts`, `src/app/api/v1/requests/[id]/claim/route.ts`, `src/app/api/v1/requests/[id]/route.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-01/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-01/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing unit tests for redaction and metric registration, then add the logger, request context, and metrics modules.
- task-2: Wire request ids and metrics into `apiRoute`, the MCP route, and `define`. Start the app metrics server on port 9464 from `src/instrumentation.ts` in the Node.js runtime only, and log page errors from `onRequestError`.
- task-3: In the worker, start the metrics server on port 9465, wrap each `boss.work` handler with a child logger and `jobDuration`, and update `queueDepth` every 15 s from pg-boss queue stats. Record Voyage calls in `embeddings.ts` and search time in `search.ts`.
- task-4: Add `checkReadiness`, `/api/health` (200, `{ status: "ok" }`, no dependency checks), and `/api/ready` (200 when all checks pass, else 503, booleans only). Point the compose app healthcheck at `/api/health`. Replace every `console.*` call in `src/` except seed and migrate scripts.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- `rg -n "console\." src --glob '!src/server/db/seed*.ts' --glob '!src/server/db/migrate.ts'` prints nothing.
- A log line for a request that sends `Authorization: Bearer x` holds no `Bearer x`.
- Every REST and MCP response has an `X-Request-Id` header, and the same id appears in the log lines for that request.
- `GET /api/health` returns 200. `GET /api/ready` returns 200 with `{ postgres: true, s3: true, queue: true }` against the test stack, and 503 when Postgres is not reachable.
- `GET http://127.0.0.1:9464/metrics` and port 9465 return Prometheus text with `polyshelf_http_request_duration_seconds`, `polyshelf_job_duration_seconds`, `polyshelf_queue_jobs`, and `polyshelf_voyage_calls_total`.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm exec vitest run --project unit tests/unit/logger.test.ts tests/unit/metrics.test.ts`
  - `pnpm exec vitest run --project integration tests/integration/health.test.ts tests/integration/request-id.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- No metric label holds a raw path, user id, email, or query text.
- `instrumentation.ts` starts the metrics server once and never in the Edge runtime.
- Redaction covers nested objects and error objects.
- The ready endpoint leaks no error text.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-01/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-01/journal.md`, then return that block and the matching status line from `erp.md`.
