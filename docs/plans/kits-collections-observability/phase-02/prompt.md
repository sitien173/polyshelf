# Phase 2: Monitoring stack, dashboards, and alerts

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: `docker compose up` starts a working monitoring stack that scrapes the app and the worker, collects container logs, and can alert to Telegram.
- Phase Request: Add Prometheus, Loki, Grafana Alloy with a read-only docker-socket-proxy, node-exporter, and Grafana to `compose.yaml`, with provisioned data sources, one Polyshelf dashboard, 5 alert rules, and a Telegram contact point, as DESIGN.md "Observability" describes. Grafana uses Google sign-in limited to admin emails.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-02` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-02/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phase 1 is done (refs/plans/kits-collections-observability/phase-01/impl). The app and worker log JSON through pino (`src/server/observability/logger.ts`, `errorSummary` for errors), set request ids, and serve Prometheus metrics: app on port 9464 from `src/instrumentation.ts`, worker on port 9465 from `src/worker/index.ts`. Metric names: `polyshelf_http_request_duration_seconds{method,route,status}`, `polyshelf_mcp_tool_calls_total{tool,outcome}`, `polyshelf_job_duration_seconds{queue,outcome}`, `polyshelf_queue_jobs{queue,state}` with states ready, deferred, active, failed, `polyshelf_voyage_calls_total{kind,outcome}`, `polyshelf_voyage_request_duration_seconds{kind}`, `polyshelf_voyage_circuit_open`, `polyshelf_search_duration_seconds{kind}`. Routes `/api/health` and `/api/ready` exist. `checkReadiness` in `src/server/services/health.ts` has 2 s timeouts but does not coalesce concurrent calls.
- Code Context: 
  - `compose.yaml` services today: caddy (publishes 80 and 443, proxies the app and files hosts), app (port 3000, healthcheck `/api/health`), worker, postgres (pgvector/pgvector:pg18), seaweedfs (chrislusf/seaweedfs:4.58). Volumes are named. `env_file` is `.env` with `required: false`. Required variables use `${VAR:?message}`.
  - Production: a separate NPMplus host reaches this server over Tailscale. The operator adds the Grafana port `100.106.163.28:3001:3000` in the server's `compose.override.yaml`. Never add that file to the repo. Write the steps in README.
  - Every new monitoring variable in `compose.yaml` must have a default or be optional, so that `docker compose --env-file .env.example config --quiet` passes and a server without monitoring secrets still starts the app. Telegram and Google values come only from env.
  - Alert 1, target down or ready failing for 2 min: use `up == 0` for the app, worker, and node-exporter jobs, and `polyshelf_ready{check} == 0`. Add `polyshelf_ready{check="postgres"|"s3"|"queue"}` as a gauge with a prom-client `collect()` that calls `checkReadiness(getDb(), getStorage())`. Register it from `src/instrumentation.ts` in the Node.js runtime through a dynamic import of `src/server/observability/readiness-metric.ts`, so `metrics.ts` keeps no db import. Coalesce concurrent `checkReadiness` calls in `health.ts` with one shared in-flight promise. This also closes Phase 1 debt "Readiness timeouts do not cancel the underlying work" for repeated probes.
  - Alert 3, oldest queued job older than 15 min: add gauge `polyshelf_queue_oldest_job_age_seconds{queue}` to `metrics.ts`. Set it in the worker's existing 15 s queue-depth loop in `src/worker/index.ts` with one read-only SQL query on the pg-boss job table (states created and retry, minimum created time per queue). Verify the pg-boss 12.42.1 table and column names in `node_modules/pg-boss` first. This replaces reliance on the cached `getQueues()` counts, which is Phase 1 debt "Queue depth gauge can lag".
  - Alert 4, terminal job failure: `increase(polyshelf_queue_jobs{state="failed"}[10m]) > 0` or an equivalent on existing metrics.
  - Alert 2 uses the 5xx ratio of `polyshelf_http_request_duration_seconds_count`. Alert 5 uses node-exporter filesystem metrics for the root mount, under 15% free.
  - Pin every image to an exact version tag that exists today. Check each tag with `docker manifest inspect <image>:<tag>` before you use it. Use the official images: prom/prometheus, grafana/loki, grafana/alloy, grafana/grafana (OSS), prom/node-exporter, and a read-only docker socket proxy such as tecnativa/docker-socket-proxy with only CONTAINERS and LOGS-related read endpoints enabled.
  - Grafana: provision through files under `monitoring/grafana/` and `GF_*` env variables. Use `auth.google` with `allow_sign_up = true` only together with `role_attribute_path` from `GRAFANA_ROLE_ATTRIBUTE_PATH` and `role_attribute_strict = true`, so an unmatched account is denied. Disable the login form, basic auth for users, anonymous access, and user sign-up. Verify each setting name in the Grafana docs for the pinned version.
  - Static checks you can run: `docker compose --env-file .env.example config --quiet`, `promtool check config` and `promtool check rules` through the pinned Prometheus image, `loki -config.file=... -verify-config` through the pinned Loki image, and `alloy fmt` through the pinned Alloy image. You may start Grafana alone with `docker run --rm` and the provisioning mounted, to confirm that provisioning loads without errors, then stop it. Do not start the full stack, the app, or the worker, and do not use any real secret.
- Interfaces:
- Uses: metrics names and ports 9464 and 9465 from Phase 1.
- Creates: env keys in `.env.example`: `GRAFANA_DOMAIN`, `GRAFANA_GOOGLE_CLIENT_ID`, `GRAFANA_GOOGLE_CLIENT_SECRET`, `GRAFANA_ROLE_ATTRIBUTE_PATH` (example: `contains(['admin@example.com'], email) && 'Admin'`), `GRAFANA_ADMIN_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

## Invariants & Boundaries
- Preserve: No published host port for Prometheus, Loki, Alloy, node-exporter, or the metrics ports. Grafana publishes no port in `compose.yaml`. The operator adds the Grafana port in the server's `compose.override.yaml`. Memory limits: Prometheus 512 MB, Loki 768 MB, Alloy 256 MB, Grafana 384 MB, node-exporter 64 MB, socket proxy 32 MB. Prometheus keeps 15 days.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.
- Phase 3 runs in parallel in another worktree and owns the request files. Do not edit any file outside the Phase 2 list.

## Files
Allowed production and test paths:
- Modify: `compose.yaml`, `.env.example`, `README.md` (new "Monitoring" section with the operator steps: Google OAuth client for Grafana, Telegram bot, `compose.override.yaml` port `100.106.163.28:3001:3000`, NPMplus proxy host `grafana-polyshelf.miseops.site`)
- Create: `monitoring/prometheus/prometheus.yml`, `monitoring/loki/loki.yml`, `monitoring/alloy/config.alloy`
- Create: `monitoring/grafana/provisioning/datasources/datasources.yml`, `monitoring/grafana/provisioning/dashboards/dashboards.yml`, `monitoring/grafana/dashboards/polyshelf.json`
- Create: `monitoring/grafana/provisioning/alerting/rules.yml`, `monitoring/grafana/provisioning/alerting/contact-points.yml`, `monitoring/grafana/provisioning/alerting/policies.yml`
- Modify: `src/server/observability/metrics.ts`, `src/worker/index.ts` (gauge `polyshelf_queue_oldest_job_age_seconds{queue}` for alert 3), `src/server/services/health.ts` (coalesce in-flight readiness checks), `src/instrumentation.ts` and Create: `src/server/observability/readiness-metric.ts` (gauge `polyshelf_ready{check}` collected at scrape time for alert 1), `tests/unit/metrics.test.ts`, `tests/integration/health.test.ts`


Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-02/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-02/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Add the services to `compose.yaml` with pinned image tags, memory limits, health checks where the image supports them, and named volumes. Expose ports 9464 and 9465 on the app and the worker to the internal network only.
- task-2: Write the Prometheus scrape config for app, worker, and node-exporter, the Loki single-binary config, and the Alloy config that reads Docker logs through the socket proxy and sends them to Loki with `service` and `container` labels.
- task-3: Provision Grafana: Prometheus and Loki data sources, the dashboard (request rate, 5xx ratio, p95 latency by route, MCP tool calls, queue depth, job outcomes, Voyage calls and latency, search latency, disk free), Google OAuth with `role_attribute_strict = true`, no anonymous access, no sign-up, and no default Viewer role.
- task-4: Provision the 5 alert rules from DESIGN.md and the Telegram contact point and policy. Write the README "Monitoring" section.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- `docker compose --env-file .env.example config --quiet` exits 0.
- `promtool check config` passes on `monitoring/prometheus/prometheus.yml`.
- (Coordinator check, do not run it) With the stack running locally, Prometheus shows the app, worker, and node-exporter targets as up, and Loki returns app log lines for `{service="app"}`.
- Grafana loads the dashboard and the 5 alert rules from provisioning, and its sign-in page offers only Google.
- No new service publishes a host port in `compose.yaml`.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-02`, once each:
  - `docker compose --env-file .env.example config --quiet`
  - `pnpm exec vitest run --project unit tests/unit/metrics.test.ts`
  - `pnpm exec vitest run --project integration tests/integration/health.test.ts`
  - `docker run --rm --entrypoint promtool -v "$PWD/monitoring/prometheus:/p:ro" prom/prometheus:<pinned tag> check config /p/prometheus.yml`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- The socket proxy allows only read access to containers and logs.
- Grafana settings deny any Google account that the role path does not match.
- No secret value is committed. Only `.env.example` placeholders.
- Alert queries match the metric names from Phase 1.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-02`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-02/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-02/journal.md`, then return that block and the matching status line from `erp.md`.

## Wave note
Another phase runs integration tests against the same test containers at the same time. If an integration test fails with signs of data from another run, such as unexpected rows, rerun that command once and record both results.
This phase runs in its own git worktree `/home/ngosi/projects/tripo3d/.worktrees/kits-collections-observability-phase-02` on branch `refract/kits-collections-observability/phase-02`. Edit and test code only there. Write `notes.md` and `journal.md` in the main checkout at the absolute paths above. Do not run the integration suite more than the one Worker Check file.
