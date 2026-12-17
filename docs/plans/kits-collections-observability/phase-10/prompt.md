# Phase 10: Admin status page and documentation

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Admins see system health in the app, and the docs describe every new feature and invariant.
- Phase Request: Add the `/admin` status page from DESIGN.md: queue depth and failed jobs from pg-boss with a retry button that writes the audit log, storage use, recent errors from the Loki API, and Voyage usage from the Prometheus API, each panel showing "unavailable" when its source is down. Update README.md, AGENTS.md, CHANGELOG.md, and the invariants in `docs/plans/model-library-v1/DESIGN.md`.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-10/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 9 are done. Phase 1 added pino logs with request ids, `/api/health`, `/api/ready`, and Prometheus metrics in `src/server/observability/metrics.ts` (names include `polyshelf_queue_jobs`, `polyshelf_job_failures_total`, `polyshelf_voyage_calls_total`, `polyshelf_voyage_request_duration_seconds`, `polyshelf_voyage_circuit_open`). Phase 2 added Prometheus, Loki, Alloy, and Grafana to `compose.yaml` on an internal network. Phases 3 to 9 added request notes and images, owner MCP tools, kits, collections, better search, and the web UI. Errors log only through `errorSummary(err)`.
- Code Context: 
  - Admin page: `src/app/(site)/admin/page.tsx` has tabs Reports, Models, Users, Categories, selected by `?tab=`. Add a "Status" tab in the same style. Copy the admin check and audit pattern of `src/app/(site)/admin/actions.ts` and the existing admin services; the service, not the page, rejects a non-admin with `forbidden`.
  - pg-boss 12.42.1: read the installed type definitions under `node_modules/pg-boss` for the exact API to read queue sizes, list failed jobs, and retry a job. Do not guess method names. Use the instance from `src/server/queue/boss.ts`, or read the `pgboss` schema tables with parameterized SQL in the service if the API has no list call.
  - Loki: query `/loki/api/v1/query_range` for recent error lines of the app. Parse each line as JSON and show only `time`, `level`, `msg`, `route`, and `requestId`. Never show the raw line, so no note, email, or key can appear.
  - Prometheus: query `/api/v1/query` for Voyage usage, for example `sum(increase(polyshelf_voyage_calls_total[24h])) by (outcome)` with the label names that metrics.ts defines.
  - Each fetch has a short timeout (2 to 3 seconds) through AbortSignal.timeout. A failure, timeout, or missing URL makes only that panel "unavailable".
  - `LOKI_URL` and `PROMETHEUS_URL` are optional in `src/lib/env.ts`. Set them for the app service in `compose.yaml` to the internal service names (`http://loki:3100`, `http://prometheus:9090`), and make sure the app service joins the network those services use. Add commented examples to `.env.example` and fake values to `.env.test` only if a test needs them; tests pass `deps.fetch` mocks.
  - Docs: README.md sections for kits, collections, search, request notes and images, owner MCP tools, and monitoring. AGENTS.md: new invariants (request notes never go to embeddings, logs, or external services; private collections only for owner and admins; search snippets are plain text) and new gotchas (PLAYWRIGHT_BROWSERS_PATH=0 for integration tests on a host with a different Chromium build; kit ZIP builds start 30 s after the last change). CHANGELOG.md under `## [Unreleased]` with Added and Changed lists for every feature of this plan. `docs/plans/model-library-v1/DESIGN.md`: add the request note invariant to its invariant list.
  - Record these plan decisions in README.md or the API docs where a client sees them: the kit ZIP key is `kits/{kitId}/{hash}-{buildId}.zip`; a failed build stores `zip_error` and `GET /api/v1/kits/{id}/download` returns 409 with `{ status: "failed", reason }`; 202 with `Retry-After: 30` while building; queue `remove-kit-zip` deletes old ZIPs; kit reads follow kit visibility; a new collection is private; `GET /collections` lists only the caller's collections; an empty search returns an empty page.
  - Write docs in short, plain sentences, one statement each, as AGENTS.md "Writing" asks.
- Interfaces:
- Creates: `src/server/services/system-status.ts`: `getSystemStatus(db: Db, actor: Actor, deps: { fetch: typeof fetch; lokiUrl?: string; prometheusUrl?: string }): Promise<SystemStatus>` and `retryFailedJob(db: Db, actor: Actor, queue: string, jobId: string): Promise<void>`

## Invariants & Boundaries
- Preserve: Only admins can open the page or retry jobs. The app reaches Loki and Prometheus only on the internal network, through `LOKI_URL` and `PROMETHEUS_URL`. Tests mock both APIs.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Create: `src/server/services/system-status.ts`, `src/components/admin/system-status.tsx`, `src/components/admin/failed-jobs.tsx`
- Modify: `src/app/(site)/admin/page.tsx`, `src/app/(site)/admin/actions.ts`, `src/lib/env.ts`, `.env.example`, `.env.test`, `compose.yaml` (`LOKI_URL` and `PROMETHEUS_URL` for the app)
- Modify: `README.md`, `AGENTS.md`, `CHANGELOG.md`, `docs/plans/model-library-v1/DESIGN.md`
- Create: `tests/integration/system-status.test.ts`; Modify: `tests/e2e/admin.spec.ts`


Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-10/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-10/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing tests for admin-only access, retry with an audit row, and "unavailable" panels when Loki or Prometheus fails.
- task-2: Build the service, the page sections, and the retry action.
- task-3: Update README.md (kits, collections, search, request images, monitoring), AGENTS.md (new invariants and gotchas), CHANGELOG.md under `## [Unreleased]`, and the v1 DESIGN.md invariant list for request notes.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- A non-admin gets `forbidden` from `getSystemStatus` and `retryFailedJob`.
- Retrying a failed job moves it back to the queue and writes an audit row.
- With Loki and Prometheus unreachable, the page renders and shows "unavailable" for those 2 panels.
- CHANGELOG.md lists every feature of this plan under `## [Unreleased]`.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/system-status.test.ts`
  - `pnpm exec playwright test tests/e2e/admin.spec.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- The status page shows no note, email, or key in error samples from Loki.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-10/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-10/journal.md`, then return that block and the matching status line from `erp.md`.
