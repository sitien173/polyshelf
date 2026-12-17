# Kits, Collections, Owner Tools, Search, and Observability Plan

**Design:** [DESIGN.md](DESIGN.md)
**Context key:** `kits-collections-observability`
**Base:** `refs/plans/kits-collections-observability/base` (`55625e7443343cd2eb4e7be9f634a7fdc3fc3312`)
**Commit:** `feat: add kits, collections, owner MCP tools, better search, and observability`

## Outcome & Scope

Deliver everything in DESIGN.md: observability in code and the monitoring stack, request notes and reference images, owner MCP tools, kits with cached ZIP downloads, collections, better Postgres search for models, kits, and collections, the web UI for all of it, and the admin status page.

**Preserved invariants for every phase:**
- The web UI, the REST API, and the MCP tools are thin adapters over `src/server/services/`. Pages, server actions, REST handlers, and MCP tools contain no SQL.
- Every service function takes `db: Db` as its first argument. Every service error is an `AppError`.
- Model notes and request notes never go into embeddings, logs, metrics, or any external service.
- API keys are read only from `Authorization: Bearer` and stored only as hashes. The MCP route accepts no session cookie.
- IP addresses are stored only as salted hashes.
- Log lines contain no auth headers, cookies, API keys, or notes.
- Tests never call Voyage AI, Google, or Telegram.
- The server never unpacks uploaded ZIP or USDZ files.
- Workers never read, print, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope.
- A worker may add a dependency only where a phase names it. It pins the exact version that npm or Docker Hub shows as the latest stable release on the day of the phase, and it never changes a major version of an existing dependency.

**Out of scope:** every DESIGN.md non-goal. No change to the production server, NPMplus, Google Cloud, or GitHub settings. The operator does those steps after the plan.

**Plan rulings on DESIGN.md details:**
- Each phase that changes the schema generates its own migration with `pnpm db:generate`, instead of one migration for all tables. The end state is the same.
- The search migration in Phase 8 creates the `unaccent` extension and the `polyshelf_simple` configuration with hand-written SQL in the generated migration file, because Drizzle cannot express them.
- Disk alerts need host metrics, so Phase 2 adds `prom/node-exporter` to the monitoring stack.
- The plan has 10 phases. DESIGN.md order is kept. Kits and the web UI each take 2 phases, because each is too large for one job.

## Baseline Evidence

At plan base `55625e7`, with `docker compose -f compose.test.yaml up -d --wait` running:
- `pnpm lint`: pass, 209 files checked.
- `pnpm typecheck`: pass.
- `pnpm test`: pass, 12 files, 106 tests.
- `pnpm test:integration`: pass, 26 files, 269 tests.
- `pnpm test:e2e`: pass, 33 tests.

## Shared Conventions

- Integration and e2e tests need `docker compose -f compose.test.yaml up -d --wait` first.
- MCP tools use snake_case `verb_noun` names, the `DefineTool` helper in `src/server/mcp/server.ts`, shared Zod schemas in `src/server/services/schemas.ts`, and `Page<T>` with a keyset cursor, default 24, maximum 60.
- REST routes use `apiRoute` in `src/server/api/handler.ts` with `auth: "public" | "read" | "write"`, and document each route in `src/server/api/openapi.ts`.
- Read keys may call `list_*`, `get_*`, `search_*`, `get_upload_status`, and `download_*`. Every other new tool and REST write needs `read+write`.
- Each new write tool and write route calls `checkRateLimit` from `src/server/auth/rate-limit.ts` with a named bucket.
- Every new log call uses `logger` from `src/server/observability/logger.ts`. No new `console.*` calls.

### Phase 1: Logs, request IDs, health checks, and metrics in code

**Phase Request:** Add structured logging, request IDs, liveness and readiness endpoints, and Prometheus metrics to the app and the worker, as DESIGN.md "Observability" describes for logs, health, and metrics. Replace every `console.*` call in `src/` with the logger. Metrics listen on internal ports only.
**Goal:** The app and the worker emit redacted JSON logs and serve Prometheus metrics on ports 9464 and 9465, and `/api/health` and `/api/ready` work.
**Depends on:** none
**Invariants & Boundaries:** No new user-facing behaviour. No monitoring stack services yet. Metrics have no label that holds a raw URL, a user id, or an email.
**Files:**
- Modify: `package.json`, `pnpm-lock.yaml` (add `pino` and `prom-client`)
- Create: `src/server/observability/logger.ts`, `src/server/observability/request-context.ts`, `src/server/observability/metrics.ts`, `src/server/observability/metrics-server.ts`, `src/server/services/health.ts`, `src/instrumentation.ts`
- Create: `src/app/api/health/route.ts`, `src/app/api/ready/route.ts`
- Modify: `src/server/api/handler.ts`, `src/app/api/mcp/route.ts`, `src/server/mcp/server.ts`, `src/server/queue/boss.ts`, `src/worker/index.ts`, `src/worker/jobs/validate-upload.ts`, `src/worker/jobs/render-thumbnail.ts`, `src/worker/jobs/cleanup.ts`, `src/worker/jobs/embed-model.ts`, `src/server/services/embeddings.ts`, `src/server/services/search.ts`
- Modify: `src/app/(site)/upload/actions.ts`, `src/app/(site)/dashboard/actions.ts`, `src/app/(site)/admin/actions.ts`, `src/app/(site)/models/[slug]/actions.ts`, `src/app/(site)/requests/actions.ts`
- Modify: `src/lib/env.ts` (`LOG_LEVEL`, default `info`), `.env.example`, `.env.test`, `compose.yaml` (app healthcheck uses `/api/health`)
- Create: `tests/unit/logger.test.ts`, `tests/unit/metrics.test.ts`, `tests/integration/health.test.ts`, `tests/integration/request-id.test.ts`
- Modify: `src/server/storage/s3.ts` and `tests/integration/helpers/storage.ts` (only to add an S3 `ping()` for readiness), `next.config.ts` (only if pino needs `serverExternalPackages`)
- Modify: every REST route file that calls `apiRoute` under `src/app/api/v1/` (only to pass the `route` template option): `src/app/api/v1/openapi.json/route.ts`, `src/app/api/v1/tags/route.ts`, `src/app/api/v1/categories/route.ts`, `src/app/api/v1/models/search/route.ts`, `src/app/api/v1/models/route.ts`, `src/app/api/v1/models/[id]/files/[fileId]/complete/route.ts`, `src/app/api/v1/models/[id]/files/route.ts`, `src/app/api/v1/models/[id]/reports/route.ts`, `src/app/api/v1/models/[id]/route.ts`, `src/app/api/v1/models/[id]/related/route.ts`, `src/app/api/v1/models/[id]/download/route.ts`, `src/app/api/v1/requests/route.ts`, `src/app/api/v1/requests/[id]/fulfill/route.ts`, `src/app/api/v1/requests/[id]/cancel/route.ts`, `src/app/api/v1/requests/[id]/claim/route.ts`, `src/app/api/v1/requests/[id]/route.ts`
- Modify: `tests/integration/rest-errors.test.ts`, `tests/integration/mcp.test.ts` (only to pass the `route` option to `apiRoute` calls)
**Interfaces:**
- Creates: `src/server/observability/logger.ts`: `export const logger: Logger` (pino, JSON to stdout, redacts `authorization`, `cookie`, `*.authorization`, `*.cookie`, `*.apiKey`, `*.key`, `*.notes`, `*.note`), `export function childLogger(bindings: Record<string, string>): Logger`
- Creates: `src/server/observability/request-context.ts`: `export function runWithRequestId<T>(id: string, fn: () => T): T`, `export function getRequestId(): string | undefined`, `export function newRequestId(headers: Headers): string` (reuses a valid incoming `X-Request-Id`, otherwise a UUID)
- Creates: `src/server/observability/metrics.ts`: `export const metrics: { httpDuration: Histogram<"method" | "route" | "status">; mcpToolCalls: Counter<"tool" | "outcome">; jobDuration: Histogram<"queue" | "outcome">; queueDepth: Gauge<"queue" | "state">; voyageCalls: Counter<"kind" | "outcome">; voyageDuration: Histogram<"kind">; searchDuration: Histogram<"kind">; registry: Registry }`, kept on `globalThis` so that hot reload registers each metric once
- Creates: `src/server/observability/metrics-server.ts`: `export function startMetricsServer(port: number): Server` (`node:http`, serves only `GET /metrics`)
- Creates: `src/server/services/health.ts`: `export async function checkReadiness(db: Db, storage: Storage): Promise<{ postgres: boolean; s3: boolean; queue: boolean }>` (2 s timeout for each check)
- Changes: `apiRoute` in `src/server/api/handler.ts` gains an optional `route: string` option, the route template used as the metrics label. It sets the request id, returns `X-Request-Id` on every response, and records `httpDuration`.
**Tasks:**
1. Write failing unit tests for redaction and metric registration, then add the logger, request context, and metrics modules.
2. Wire request ids and metrics into `apiRoute`, the MCP route, and `define`. Start the app metrics server on port 9464 from `src/instrumentation.ts` in the Node.js runtime only, and log page errors from `onRequestError`.
3. In the worker, start the metrics server on port 9465, wrap each `boss.work` handler with a child logger and `jobDuration`, and update `queueDepth` every 15 s from pg-boss queue stats. Record Voyage calls in `embeddings.ts` and search time in `search.ts`.
4. Add `checkReadiness`, `/api/health` (200, `{ status: "ok" }`, no dependency checks), and `/api/ready` (200 when all checks pass, else 503, booleans only). Point the compose app healthcheck at `/api/health`. Replace every `console.*` call in `src/` except seed and migrate scripts.
**Acceptance Criteria:**
- `rg -n "console\." src --glob '!src/server/db/seed*.ts' --glob '!src/server/db/migrate.ts'` prints nothing.
- A log line for a request that sends `Authorization: Bearer x` holds no `Bearer x`.
- Every REST and MCP response has an `X-Request-Id` header, and the same id appears in the log lines for that request.
- `GET /api/health` returns 200. `GET /api/ready` returns 200 with `{ postgres: true, s3: true, queue: true }` against the test stack, and 503 when Postgres is not reachable.
- `GET http://127.0.0.1:9464/metrics` and port 9465 return Prometheus text with `polyshelf_http_request_duration_seconds`, `polyshelf_job_duration_seconds`, `polyshelf_queue_jobs`, and `polyshelf_voyage_calls_total`.
**Reviewer Checklist:**
- No metric label holds a raw path, user id, email, or query text.
- `instrumentation.ts` starts the metrics server once and never in the Edge runtime.
- Redaction covers nested objects and error objects.
- The ready endpoint leaks no error text.
**Worker Checks:**
- `pnpm exec vitest run --project unit tests/unit/logger.test.ts tests/unit/metrics.test.ts`
- `pnpm exec vitest run --project integration tests/integration/health.test.ts tests/integration/request-id.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 2: Monitoring stack, dashboards, and alerts

**Phase Request:** Add Prometheus, Loki, Grafana Alloy with a read-only docker-socket-proxy, node-exporter, and Grafana to `compose.yaml`, with provisioned data sources, one Polyshelf dashboard, 5 alert rules, and a Telegram contact point, as DESIGN.md "Observability" describes. Grafana uses Google sign-in limited to admin emails.
**Goal:** `docker compose up` starts a working monitoring stack that scrapes the app and the worker, collects container logs, and can alert to Telegram.
**Depends on:** Phase 1
**Invariants & Boundaries:** No published host port for Prometheus, Loki, Alloy, node-exporter, or the metrics ports. Grafana publishes no port in `compose.yaml`. The operator adds the Grafana port in the server's `compose.override.yaml`. Memory limits: Prometheus 512 MB, Loki 768 MB, Alloy 256 MB, Grafana 384 MB, node-exporter 64 MB, socket proxy 32 MB. Prometheus keeps 15 days.
**Files:**
- Modify: `compose.yaml`, `.env.example`, `README.md` (new "Monitoring" section with the operator steps: Google OAuth client for Grafana, Telegram bot, `compose.override.yaml` port `100.106.163.28:3001:3000`, NPMplus proxy host `grafana-polyshelf.miseops.site`)
- Create: `monitoring/prometheus/prometheus.yml`, `monitoring/loki/loki.yml`, `monitoring/alloy/config.alloy`
- Create: `monitoring/grafana/provisioning/datasources/datasources.yml`, `monitoring/grafana/provisioning/dashboards/dashboards.yml`, `monitoring/grafana/dashboards/polyshelf.json`
- Create: `monitoring/grafana/provisioning/alerting/rules.yml`, `monitoring/grafana/provisioning/alerting/contact-points.yml`, `monitoring/grafana/provisioning/alerting/policies.yml`
- Modify: `src/server/observability/metrics.ts`, `src/worker/index.ts` (gauge `polyshelf_queue_oldest_job_age_seconds{queue}` for alert 3), `src/server/services/health.ts` (coalesce in-flight readiness checks), `src/instrumentation.ts` and Create: `src/server/observability/readiness-metric.ts` (gauge `polyshelf_ready{check}` collected at scrape time for alert 1), `tests/unit/metrics.test.ts`, `tests/integration/health.test.ts`
**Interfaces:**
- Uses: metrics names and ports 9464 and 9465 from Phase 1.
- Creates: env keys in `.env.example`: `GRAFANA_DOMAIN`, `GRAFANA_GOOGLE_CLIENT_ID`, `GRAFANA_GOOGLE_CLIENT_SECRET`, `GRAFANA_ROLE_ATTRIBUTE_PATH` (example: `contains(['admin@example.com'], email) && 'Admin'`), `GRAFANA_ADMIN_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
**Tasks:**
1. Add the services to `compose.yaml` with pinned image tags, memory limits, health checks where the image supports them, and named volumes. Expose ports 9464 and 9465 on the app and the worker to the internal network only.
2. Write the Prometheus scrape config for app, worker, and node-exporter, the Loki single-binary config, and the Alloy config that reads Docker logs through the socket proxy and sends them to Loki with `service` and `container` labels.
3. Provision Grafana: Prometheus and Loki data sources, the dashboard (request rate, 5xx ratio, p95 latency by route, MCP tool calls, queue depth, job outcomes, Voyage calls and latency, search latency, disk free), Google OAuth with `role_attribute_strict = true`, no anonymous access, no sign-up, and no default Viewer role.
4. Provision the 5 alert rules from DESIGN.md and the Telegram contact point and policy. Write the README "Monitoring" section.
**Acceptance Criteria:**
- `docker compose --env-file .env.example config --quiet` exits 0.
- `promtool check config` passes on `monitoring/prometheus/prometheus.yml`.
- With the stack running locally, Prometheus shows the app, worker, and node-exporter targets as up, and Loki returns app log lines for `{service="app"}`.
- Grafana loads the dashboard and the 5 alert rules from provisioning, and its sign-in page offers only Google.
- No new service publishes a host port in `compose.yaml`.
**Reviewer Checklist:**
- The socket proxy allows only read access to containers and logs.
- Grafana settings deny any Google account that the role path does not match.
- No secret value is committed. Only `.env.example` placeholders.
- Alert queries match the metric names from Phase 1.
**Worker Checks:**
- `docker compose --env-file .env.example config --quiet`
- `docker run --rm --entrypoint promtool -v "$PWD/monitoring/prometheus:/p:ro" prom/prometheus:<pinned tag> check config /p/prometheus.yml`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`
- `docker compose --env-file .env.example config --quiet`

### Phase 3: Request notes and reference images

**Phase Request:** Add a private `note` and up to 5 reference images to model requests in the services, the REST API, and the MCP server, as DESIGN.md describes. Add `update_request` and `complete_request_upload`. Make request views viewer-aware so that only the requester, the claimer, and admins see the note. Update `/privacy`.
**Goal:** Requests carry a private note and validated reference images in REST and MCP, and the note never leaks.
**Depends on:** Phase 1
**Invariants & Boundaries:** The note never goes to Voyage AI, logs, or metrics. Images are visible to everyone who can see the request. Images use the existing size cap, storage cap, daily upload cap, and image validation. The web UI comes in Phase 9.
**Files:**
- Modify: `src/server/db/schema.ts` (`request_media` table, `model_request.note`), `drizzle/` (generated migration, snapshot, and journal)
- Modify: `src/server/services/requests.ts`, `src/server/services/files.ts`, `src/server/services/schemas.ts`, `src/server/queue/jobs.ts`, `src/worker/jobs/validate-upload.ts`, `src/server/auth/rate-limit.ts`
- Modify: `src/server/api/openapi.ts`, `src/server/mcp/tools/requests.ts`
- Modify: `src/app/api/v1/requests/route.ts`, `src/app/api/v1/requests/[id]/route.ts` (GET with viewer, new PATCH), `src/app/api/v1/requests/[id]/claim/route.ts`, `src/app/api/v1/requests/[id]/fulfill/route.ts`, `src/app/api/v1/requests/[id]/cancel/route.ts`
- Create: `src/app/api/v1/requests/[id]/images/route.ts`, `src/app/api/v1/requests/[id]/images/[imageId]/complete/route.ts`
- Modify: `src/app/(site)/privacy/page.tsx`
- Modify: `tests/integration/requests.test.ts`, `tests/integration/rest-requests.test.ts`, `tests/integration/mcp.test.ts`, `tests/e2e/smoke.spec.ts`
- Create: `tests/integration/request-media.test.ts`
- Modify: `src/worker/jobs/cleanup.ts` (release expired pending request image reservations)
**Interfaces:**
- Changes: `src/server/api/openapi.ts`: `export async function requestView(row: ModelRequest, viewer: Actor | null, storage: Storage, db: Db): Promise<RequestView>`, where `RequestView` omits `apiKeyId`, includes `note` only for the requester, the claimer, and admins, and includes `images: { id: string; url: string; width: number | null; height: number | null }[]` for ready images.
- Creates: `src/server/services/requests.ts`: `export async function updateRequest(db: Db, actor: Actor, id: string, input: UpdateRequestInput): Promise<ModelRequest>` (only the requester, only while `open`)
- Creates: `src/server/services/files.ts`: `export async function createRequestUpload(db: Db, storage: Storage, actor: Actor, requestId: string, file: { filename: string; sizeBytes: number; contentType: string }): Promise<{ uploadId: string; url: string; expiresAt: string }>` and `export async function completeRequestUpload(db: Db, actor: Actor, requestId: string, uploadId: string, enqueue: Enqueue): Promise<UploadStatus>`
- Changes: `JobPayloads["validate-upload"].target` becomes `"file" | "media" | "request_media"`, with `requestId` in place of `modelId` for `request_media`.
- Changes: `createRequestInput` gains `note?: string` (max 4000) and `images?: { filename; sizeBytes; contentType }[]` (max 5). New `updateRequestInput`: `title?`, `prompt?`, `note?`, `images?`.
- Creates: MCP tools `update_request` and `complete_request_upload`. `request_new_model` returns `uploads: { uploadId, url, expiresAt }[]`.
**Tasks:**
1. Write failing integration tests for note privacy for each viewer type in services, REST, and MCP, the 5-image cap, and `update_request` rules.
2. Add the schema, the migration, and the service functions. Route `request_media` through validate-upload with the image path.
3. Make `requestView` viewer-aware and update every caller. Add the REST routes, the MCP tools, the OpenAPI entries, and rate-limit buckets `requestUpdate` and `requestUpload`.
4. Update `/privacy` sections 2, 3, and 5 for request notes, request images, and server logs, and extend the smoke e2e test to check the new text.
**Acceptance Criteria:**
- An anonymous viewer, another user, and a read key of another user never receive `note` from `GET /api/v1/requests`, `GET /api/v1/requests/{id}`, `list_requests`, or any mutation response. The requester, the claimer, and an admin receive it.
- A sixth image fails with `invalid_input` before any upload URL is issued.
- A non-image file fails validation and its row becomes `rejected`.
- `update_request` on a claimed request or another user's request fails and changes nothing.
- `/privacy` names request notes, request images, and server logs.
**Reviewer Checklist:**
- Every path that returns a request uses `requestView` with the real viewer.
- The note is never part of embedding input, log fields, or metric labels.
- The advisory lock prevents a race past 5 images.
**Worker Checks:**
- `pnpm exec vitest run --project integration tests/integration/requests.test.ts tests/integration/rest-requests.test.ts tests/integration/request-media.test.ts tests/integration/mcp.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 4: Owner tools for models and uploads

**Phase Request:** Add the owner tools for models and uploads to the MCP server and the REST API: `list_my_models` with a status filter and paging, `get_upload_status`, `delete_file`, `delete_media`, and `set_thumbnail`, as DESIGN.md "API surface" describes.
**Goal:** An owner's agent can see and fix every model it owns through MCP and REST.
**Depends on:** Phase 3
**Invariants & Boundaries:** Only the owner or an admin can change a model. Deleting the last ready GLB sets the model to `draft`. Deleted objects are removed from S3.
**Files:**
- Modify: `src/server/services/models.ts` (`listMyModels` returns `Page<MyModel>` with a status filter, new `setThumbnail`), `src/server/services/files.ts` (new `deleteFile`, `deleteMedia`), `src/server/services/schemas.ts`, `src/server/auth/rate-limit.ts`
- Modify: `src/app/(site)/dashboard/page.tsx`, `src/app/(site)/requests/page.tsx`, `src/components/dashboard/my-models.tsx` (new `listMyModels` shape)
- Create: `src/server/mcp/tools/owner.ts`; Modify: `src/server/mcp/server.ts`
- Create: `src/app/api/v1/me/models/route.ts`, `src/app/api/v1/models/[id]/files/[fileId]/route.ts` (GET status, DELETE), `src/app/api/v1/models/[id]/media/[mediaId]/route.ts` (DELETE), `src/app/api/v1/models/[id]/thumbnail/route.ts` (PUT)
- Modify: `src/server/api/openapi.ts`
- Modify: `tests/integration/my-models.test.ts`, `tests/integration/mcp.test.ts`, `tests/integration/rest-requests.test.ts` (only the OpenAPI path list), `src/worker/jobs/validate-upload.ts` and `tests/integration/worker-validate.test.ts` (only the guarded ready status); Create: `tests/integration/owner-tools.test.ts`
**Interfaces:**
- Changes: `src/server/services/models.ts`: `export async function listMyModels(db: Db, actor: Actor, query: { status?: ModelStatus; cursor?: string; limit?: number }): Promise<Page<MyModel>>`
- Creates: `src/server/services/models.ts`: `export async function setThumbnail(db: Db, actor: Actor, idOrSlug: string, mediaId: string): Promise<void>`
- Creates: `src/server/services/files.ts`: `export async function deleteFile(db: Db, storage: Storage, actor: Actor, idOrSlug: string, fileId: string): Promise<void>` and `export async function deleteMedia(db: Db, storage: Storage, actor: Actor, idOrSlug: string, mediaId: string): Promise<void>`
- Creates: MCP tools `list_my_models`, `get_upload_status`, `delete_file`, `delete_media`, `set_thumbnail`.
**Tasks:**
1. Write failing integration tests for each tool and route, including read-key denial for writes and another owner's model.
2. Change `listMyModels` and update its 2 page callers and the dashboard component. Add `setThumbnail`, `deleteFile`, and `deleteMedia`.
3. Add `src/server/mcp/tools/owner.ts`, the REST routes, OpenAPI entries, and rate-limit bucket `ownerWrite`.
**Acceptance Criteria:**
- `list_my_models` with `status: "failed"` returns only the caller's failed models, paged.
- `delete_file` on the last ready GLB leaves the model in `draft` and removes the object from S3.
- `set_thumbnail` with a media id of another model fails with `not_found`.
- A read key gets `forbidden` from each write tool and route.
- The dashboard e2e tests still pass.
**Reviewer Checklist:**
- Ownership checks live in the services, not in the adapters.
- S3 removal happens after the database change commits.
**Worker Checks:**
- `pnpm exec vitest run --project integration tests/integration/my-models.test.ts tests/integration/owner-tools.test.ts tests/integration/mcp.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 5: Kits data model, services, and ZIP builder

**Phase Request:** Add kits as DESIGN.md "Data model" and "Kit ZIP" describe: the `kit`, `kit_model`, and `kit_download_event` tables, the owner rule in Postgres, the shared visibility predicate, the kit services, streaming storage methods, and the `build-kit-zip` worker job with hash checks.
**Goal:** Kits exist in the service layer, and the worker builds a correct cached ZIP that a download serves only while its hash is current.
**Depends on:** Phase 4
**Invariants & Boundaries:** A kit holds only the owner's models. The ZIP holds all ready files of each visible member plus `LICENSES.txt` and `manifest.json`. Limits: 50 members and `MAX_KIT_ZIP_BYTES` (default 2147483648). The worker builds one kit at a time and never loads a whole file into memory. REST, MCP, and web UI come later.
**Files:**
- Modify: `package.json`, `pnpm-lock.yaml` (add one streaming ZIP library with ZIP64 support, and `@aws-sdk/lib-storage` at the same version as `@aws-sdk/client-s3`)
- Modify: `src/server/db/schema.ts`, `drizzle/` (generated migration, snapshot, and journal)
- Create: `src/server/services/visibility.ts`, `src/server/services/kits.ts`, `src/server/services/kit-zip.ts`, `src/worker/jobs/build-kit-zip.ts`
- Modify: `src/server/services/models.ts` (use the visibility predicate, enqueue kit rebuilds in `updateModel`, `setModelHidden`, and `deleteModel`), `src/server/services/files.ts` (enqueue kit rebuilds in `promoteValidatedFile`, `deleteFile`), `src/server/services/downloads.ts` (`recordKitDownload`), `src/server/services/schemas.ts`
- Modify: `src/server/storage/s3.ts` (`getStream`, `putStream`), `src/server/queue/jobs.ts`, `src/server/queue/boss.ts`, `src/worker/index.ts`, `src/lib/env.ts`, `.env.example`, `.env.test`
- Create: `tests/unit/kit-hash.test.ts`, `tests/integration/kits.test.ts`, `tests/integration/kit-zip.test.ts`, `tests/integration/visibility.test.ts`
- Modify: callers of `updateModel`, `setModelHidden`, `deleteModel`, `promoteValidatedFile`, `deleteFile` only to pass `enqueue`, and their tests; `tests/integration/helpers/storage.ts` (stream methods)
**Interfaces:**
- Creates: `src/server/services/visibility.ts`: `export function visibleModelCondition(viewer: Actor | null): SQL`
- Creates: `src/server/services/kits.ts`: `createKit(db, actor, input: CreateKitInput): Promise<Kit>`, `updateKit(db, actor, idOrSlug, input: UpdateKitInput): Promise<Kit>`, `deleteKit(db, actor, idOrSlug): Promise<void>`, `getKit(db, storage, viewer: Actor | null, idOrSlug): Promise<KitDetail>`, `listKits(db, viewer, query: { owner?: string; cursor?: string; limit?: number }): Promise<Page<KitCard>>`, `addKitModels(db, actor, idOrSlug, models: string[]): Promise<KitDetail>`, `removeKitModels(db, actor, idOrSlug, models: string[]): Promise<KitDetail>`, `reorderKitModels(db, actor, idOrSlug, models: string[]): Promise<KitDetail>`, `getKitDownload(db, storage, viewer, idOrSlug, channel: Channel): Promise<{ status: "ready"; url: string; expiresAt: string; sizeBytes: number; sha256: string } | { status: "building" } | { status: "failed"; reason: string }>`, `enqueueKitRebuilds(db, enqueue, modelId: string): Promise<void>`. Every service that takes `enqueue` receives it as a parameter, as in v1.
- Creates: `src/server/services/kit-zip.ts`: `export function kitBuildHash(kit: { title: string }, members: { modelId: string; title: string; license: string; fileShas: string[] }[]): string`
- Creates: `src/server/storage/s3.ts`: `getStream(key: string): Promise<Readable>`, `putStream(key: string, body: Readable, contentType: string): Promise<void>`
- Creates: queue `build-kit-zip` with payload `{ kitId: string }`, one queued job for each kit, start after 30 s.
**Tasks:**
1. Write failing unit tests for `kitBuildHash` and failing integration tests for the owner rule, ordering, visibility of members, and ZIP contents with the `cube.glb` and `chair.glb` fixtures.
2. Add the schema, the migration with `UNIQUE (id, owner_id)` on `model` and the composite foreign key, and `visibleModelCondition`. Refactor `listModels` and `loadVisibleModel` to use it with no change in behaviour.
3. Add the kit services and the rebuild hooks.
4. Add streaming storage methods and the `build-kit-zip` job: check limits, stream every ready file into the ZIP, write `LICENSES.txt` and `manifest.json`, upload with `putStream`, store hash, size, and sha256, and schedule removal of the old key after 1 hour.
**Acceptance Criteria:**
- Adding another user's model fails with `forbidden`, and a direct SQL insert fails on the foreign key.
- A built ZIP lists every ready file of each visible member, `LICENSES.txt`, and `manifest.json`.
- After a member is hidden, `getKitDownload` returns `building` until the rebuild finishes, and the new ZIP leaves out that member.
- A kit with 51 members, or with a total size over `MAX_KIT_ZIP_BYTES`, ends with `failed` and a reason.
- The existing models, search, and browse tests pass with the shared predicate.
**Reviewer Checklist:**
- The ZIP stream applies backpressure and never buffers a whole file.
- The hash covers every input that changes ZIP content.
- `setModelHidden`, `deleteModel`, `updateModel`, `promoteValidatedFile`, and `deleteFile` all enqueue rebuilds.
**Worker Checks:**
- `pnpm exec vitest run --project unit tests/unit/kit-hash.test.ts`
- `pnpm exec vitest run --project integration tests/integration/kits.test.ts tests/integration/kit-zip.test.ts tests/integration/visibility.test.ts tests/integration/models.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 6: Kits in the REST API and the MCP server

**Phase Request:** Expose kits through REST and MCP as DESIGN.md "API surface" describes: `create_kit`, `update_kit`, `delete_kit`, `get_kit`, `list_kits`, `add_kit_models`, `remove_kit_models`, `reorder_kit_models`, `download_kit`, and the matching `/api/v1/kits` routes.
**Goal:** Agents and REST clients can manage kits and download kit ZIPs.
**Depends on:** Phase 5
**Invariants & Boundaries:** Adapters only call Phase 5 services. A download that is not ready returns `building`, and REST returns HTTP 202 with `Retry-After: 30`.
**Files:**
- Create: `src/server/mcp/tools/kits.ts`; Modify: `src/server/mcp/server.ts`
- Create: `src/app/api/v1/kits/route.ts`, `src/app/api/v1/kits/[id]/route.ts`, `src/app/api/v1/kits/[id]/models/route.ts` (POST add, DELETE remove, PUT order), `src/app/api/v1/kits/[id]/download/route.ts`
- Modify: `src/server/api/openapi.ts`, `src/server/auth/rate-limit.ts`
- Create: `tests/integration/rest-kits.test.ts`; Modify: `tests/integration/mcp.test.ts`
- Modify: `src/server/services/kits.ts` (only the `kitWrite` rate limit), `src/server/services/schemas.ts`, `tests/integration/rest-requests.test.ts` (only the OpenAPI path list)
**Interfaces:**
- Uses: every kit service from Phase 5.
- Creates: MCP tools `create_kit`, `update_kit`, `delete_kit`, `get_kit`, `list_kits`, `add_kit_models`, `remove_kit_models`, `reorder_kit_models`, `download_kit`.
**Tasks:**
1. Write failing REST and MCP tests for each tool and route, including read-key denial and the 202 response.
2. Add the MCP tools, the REST routes, OpenAPI entries, and rate-limit bucket `kitWrite`.
**Acceptance Criteria:**
- Each kit write tool and route works for the owner and fails with `forbidden` for another user and for a read key. Kit reads (`get_kit`, `list_kits`, `download_kit`, and the matching routes) follow kit visibility: another user can read a public or unlisted kit by id, and an unlisted kit stays out of another user's kit list.
- `GET /api/v1/kits/{id}/download` returns 202 with `Retry-After` while building, then 200 with a presigned URL, size, and sha256.
- `reorder_kit_models` with a different set fails with `invalid_input` and changes nothing.
- `/api/v1/openapi.json` lists every kit route.
**Reviewer Checklist:**
- Tool descriptions say when to use each tool, in the style of the existing tools.
**Worker Checks:**
- `pnpm exec vitest run --project integration tests/integration/rest-kits.test.ts tests/integration/mcp.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 7: Collections

**Phase Request:** Add collections as DESIGN.md describes: the `collection` table with the `collection_visibility` enum, `collection_item`, the services, the REST routes, and the MCP tools `create_collection`, `update_collection`, `delete_collection`, `get_collection`, `list_my_collections`, `add_collection_models`, and `remove_collection_models`.
**Goal:** Any signed-in user can keep public, unlisted, and private lists of visible models through REST and MCP.
**Depends on:** Phase 6
**Invariants & Boundaries:** Private collections are visible only to their owner and admins. Other viewers never see a model that the shared visibility predicate hides. Item rows stay when a model is hidden. Delete is permanent.
**Files:**
- Modify: `src/server/db/schema.ts`, `drizzle/` (generated migration, snapshot, and journal), `src/server/services/schemas.ts`, `src/server/auth/rate-limit.ts`
- Create: `src/server/services/collections.ts`, `src/server/mcp/tools/collections.ts`; Modify: `src/server/mcp/server.ts`
- Create: `src/app/api/v1/collections/route.ts`, `src/app/api/v1/collections/[id]/route.ts`, `src/app/api/v1/collections/[id]/models/route.ts` (POST add, DELETE remove)
- Modify: `src/server/api/openapi.ts`
- Create: `tests/integration/collections.test.ts`, `tests/integration/rest-collections.test.ts`; Modify: `tests/integration/mcp.test.ts`
- Modify: `tests/integration/rest-requests.test.ts` (only the OpenAPI path list)
**Interfaces:**
- Uses: `visibleModelCondition` from Phase 5.
- Creates: `src/server/services/collections.ts`: `createCollection(db, actor, input): Promise<Collection>`, `updateCollection(db, actor, id, input): Promise<Collection>`, `deleteCollection(db, actor, id): Promise<void>`, `getCollection(db, storage, viewer: Actor | null, id, query: { cursor?: string; limit?: number }): Promise<CollectionDetail>`, `listMyCollections(db, actor, query): Promise<Page<CollectionCard>>`, `listCollectionsForModel(db, actor, modelId: string): Promise<{ id: string; name: string; contains: boolean }[]>`, `addCollectionModels(db, actor, id, models: string[]): Promise<CollectionDetail>`, `removeCollectionModels(db, actor, id, models: string[]): Promise<CollectionDetail>`
**Tasks:**
1. Write failing tests for visibility of private and unlisted collections, hidden members, duplicates as no-ops, and ownership.
2. Add the schema, migration, and services.
3. Add the MCP tools, the REST routes, OpenAPI entries, and rate-limit bucket `collectionWrite`.
**Acceptance Criteria:**
- Another user gets `not_found` for a private collection. Anyone with the link sees an unlisted collection.
- A hidden model disappears from a collection for other viewers and returns after an admin unhides it.
- Adding a model twice leaves one row.
- Each write fails for a read key and for another user.
**Reviewer Checklist:**
- Collection reads use `visibleModelCondition` for members.
**Worker Checks:**
- `pnpm exec vitest run --project integration tests/integration/collections.test.ts tests/integration/rest-collections.test.ts tests/integration/mcp.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 8: Better search for models, kits, and collections

**Phase Request:** Implement DESIGN.md "Search": the `unaccent` extension and `polyshelf_simple` configuration, rebuilt `model.search_tsv`, `kit.member_text` and `kit.search_tsv`, `collection.search_tsv`, trigram indexes, the query parser with prefix matching, typo tolerance, snippets with highlight ranges, `search_kits` and `search_collections` tools, and the REST search routes.
**Goal:** Search ignores accents, matches partial words and small typos, explains matches, and covers kits and public collections in REST and MCP.
**Depends on:** Phase 7
**Invariants & Boundaries:** Voyage AI hybrid search stays for models only. Query text reaches Postgres only as bound parameters. Private and unlisted collections never appear in search. Snippets are plain text, never HTML.
**Files:**
- Modify: `src/server/db/schema.ts`, `drizzle/` (generated migration with hand-written SQL for the extension and configuration, snapshot, and journal)
- Create: `src/server/services/search-query.ts`; Modify: `src/server/services/search.ts`, `src/server/services/kits.ts` (keep `member_text` current), `src/server/services/schemas.ts`
- Modify: `src/server/mcp/tools/models.ts` (`search_models` returns `snippet` and `highlights`), `src/server/mcp/tools/kits.ts` (`search_kits`), `src/server/mcp/tools/collections.ts` (`search_collections`)
- Create: `src/app/api/v1/kits/search/route.ts`, `src/app/api/v1/collections/search/route.ts`; Modify: `src/app/api/v1/models/search/route.ts`, `src/server/api/openapi.ts`
- Create: `tests/unit/search-query.test.ts`; Modify: `tests/integration/search.test.ts`, `tests/integration/mcp.test.ts`
- Modify: `src/server/services/collections.ts` (`searchCollections`), `src/server/services/models.ts` (only to refresh `member_text` on a title change), `tests/integration/rest-requests.test.ts` (only the OpenAPI path list)
**Interfaces:**
- Creates: `src/server/services/search-query.ts`: `export function parseSearchQuery(q: string): { tsquery: string | null; trigramText: string | null }`, where `tsquery` is a `to_tsquery` string built only from sanitized words, with `:*` on the last word.
- Changes: `searchModels` results gain `snippet: string | null` and `highlights: [number, number][]`.
- Creates: `searchKits(db, storage, viewer, query: SearchQuery): Promise<Page<KitCard & { snippet: string | null; highlights: [number, number][] }>>` in `kits.ts`, and `searchCollections(db, storage, viewer, query): Promise<Page<CollectionCard & { snippet: string | null; highlights: [number, number][] }>>` in `collections.ts`.
**Tasks:**
1. Write failing unit tests for `parseSearchQuery`: phrases, exclusions, prefix on the last word, symbols only, and empty input. Write failing integration tests for `cafe` → `Café`, `dron` → `Drone`, `quadcoptor` → `Quadcopter Drone`, kit member titles, public-only collections, snippet ranges, and ranking order.
2. Add the migration: `CREATE EXTENSION IF NOT EXISTS unaccent`, the `polyshelf_simple` configuration, the rebuilt model column, the kit and collection columns, and GIN trigram indexes on unaccented title, `tags_text`, and description.
3. Implement the parser, the ranking (tsquery matches by `ts_rank_cd` first, then trigram matches by similarity, trigram only for 3 or more characters), and `ts_headline` on the current page only with delimiter characters converted to ranges.
4. Add `search_kits`, `search_collections`, the REST routes, and the new fields in `search_models` and `GET /models/search`.
**Acceptance Criteria:**
- The 3 example searches in DESIGN.md success criterion 7 return the expected model first.
- A kit is found by the title of one of its members.
- A private collection is never returned by `search_collections`, even for its owner.
- `highlights` ranges point at the matched words inside `snippet`.
- Existing search tests pass, and Voyage hybrid results still merge for models.
**Reviewer Checklist:**
- No string concatenation of user input into SQL.
- Generated columns use only immutable expressions.
**Worker Checks:**
- `pnpm exec vitest run --project unit tests/unit/search-query.test.ts`
- `pnpm exec vitest run --project integration tests/integration/search.test.ts tests/integration/mcp.test.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 9: Web UI for kits, collections, requests, and search

**Phase Request:** Build the web UI from DESIGN.md "API surface": kit pages (view, create, edit, order members, download), collection pages (view, create, edit), a "Save to collection" control on model pages, image upload and a note field on the request form, request images and the note on request views, and model, kit, and collection sections with highlighted snippets on the search page.
**Goal:** Every new capability works in the web UI with the same rules as REST and MCP.
**Depends on:** Phase 8
**Invariants & Boundaries:** Pages and server actions call services only. Snippets render as text with `<mark>` elements built from ranges. No `dangerouslySetInnerHTML`. Follow the existing shadcn/ui and Base UI components and page layouts.
**Files:**
- Create: `src/app/(site)/kits/page.tsx`, `src/app/(site)/kits/new/page.tsx`, `src/app/(site)/kits/[slug]/page.tsx`, `src/app/(site)/kits/[slug]/edit/page.tsx`, `src/app/(site)/kits/actions.ts`
- Create: `src/app/(site)/collections/page.tsx`, `src/app/(site)/collections/[id]/page.tsx`, `src/app/(site)/collections/actions.ts`
- Create: `src/components/kits/kit-card.tsx`, `src/components/kits/kit-form.tsx`, `src/components/kits/kit-members.tsx`, `src/components/kits/kit-download.tsx`, `src/components/collections/collection-card.tsx`, `src/components/collections/collection-form.tsx`, `src/components/collections/save-to-collection.tsx`, `src/components/search/highlighted-text.tsx`
- Modify: `src/app/(site)/models/[slug]/page.tsx`, `src/app/(site)/search/page.tsx`, `src/app/(site)/requests/page.tsx`, `src/app/(site)/requests/actions.ts`, `src/components/requests/request-form.tsx`, `src/components/requests/request-list.tsx`, `src/components/site/header.tsx`, `src/components/site/user-menu.tsx`, `src/app/(site)/dashboard/page.tsx`
- Create: `tests/e2e/kits.spec.ts`, `tests/e2e/collections.spec.ts`; Modify: `tests/e2e/requests.spec.ts`, `tests/e2e/browse.spec.ts`
**Interfaces:**
- Uses: kit, collection, request, and search services from Phases 3 to 8.
**Tasks:**
1. Write failing e2e tests: create a kit from 2 models, reorder, wait for the ZIP, and download it. Save a model to a new private collection and confirm another user cannot open it. Create a request with an image and a note, and confirm another user sees the image but not the note. Search `dron` and see a highlighted snippet.
2. Build the kit pages and components.
3. Build the collection pages, components, and the "Save to collection" control.
4. Update the request form and list, the search page sections, and the header and user menu links.
**Acceptance Criteria:**
- The 4 e2e flows in task 1 pass.
- `rg -n "dangerouslySetInnerHTML" src` prints nothing new.
- Existing e2e tests pass.
**Reviewer Checklist:**
- Server actions check the actor through services, not in the page.
- Keyboard and screen reader labels on new controls.
**Worker Checks:**
- `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`

### Phase 10: Admin status page and documentation

**Phase Request:** Add the `/admin` status page from DESIGN.md: queue depth and failed jobs from pg-boss with a retry button that writes the audit log, storage use, recent errors from the Loki API, and Voyage usage from the Prometheus API, each panel showing "unavailable" when its source is down. Update README.md, AGENTS.md, CHANGELOG.md, and the invariants in `docs/plans/model-library-v1/DESIGN.md`.
**Goal:** Admins see system health in the app, and the docs describe every new feature and invariant.
**Depends on:** Phase 9
**Invariants & Boundaries:** Only admins can open the page or retry jobs. The app reaches Loki and Prometheus only on the internal network, through `LOKI_URL` and `PROMETHEUS_URL`. Tests mock both APIs.
**Files:**
- Create: `src/server/services/system-status.ts`, `src/components/admin/system-status.tsx`, `src/components/admin/failed-jobs.tsx`
- Modify: `src/app/(site)/admin/page.tsx`, `src/app/(site)/admin/actions.ts`, `src/lib/env.ts`, `.env.example`, `.env.test`, `compose.yaml` (`LOKI_URL` and `PROMETHEUS_URL` for the app)
- Modify: `README.md`, `AGENTS.md`, `CHANGELOG.md`, `docs/plans/model-library-v1/DESIGN.md`
- Create: `tests/integration/system-status.test.ts`; Modify: `tests/e2e/admin.spec.ts`
**Interfaces:**
- Creates: `src/server/services/system-status.ts`: `getSystemStatus(db: Db, actor: Actor, deps: { fetch: typeof fetch; lokiUrl?: string; prometheusUrl?: string }): Promise<SystemStatus>` and `retryFailedJob(db: Db, actor: Actor, queue: string, jobId: string): Promise<void>`
**Tasks:**
1. Write failing tests for admin-only access, retry with an audit row, and "unavailable" panels when Loki or Prometheus fails.
2. Build the service, the page sections, and the retry action.
3. Update README.md (kits, collections, search, request images, monitoring), AGENTS.md (new invariants and gotchas), CHANGELOG.md under `## [Unreleased]`, and the v1 DESIGN.md invariant list for request notes.
**Acceptance Criteria:**
- A non-admin gets `forbidden` from `getSystemStatus` and `retryFailedJob`.
- Retrying a failed job moves it back to the queue and writes an audit row.
- With Loki and Prometheus unreachable, the page renders and shows "unavailable" for those 2 panels.
- CHANGELOG.md lists every feature of this plan under `## [Unreleased]`.
**Reviewer Checklist:**
- The status page shows no note, email, or key in error samples from Loki.
**Worker Checks:**
- `pnpm exec vitest run --project integration tests/integration/system-status.test.ts`
- `pnpm exec playwright test tests/e2e/admin.spec.ts`
**Verification Checks:**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:integration`
- `pnpm test:e2e`
