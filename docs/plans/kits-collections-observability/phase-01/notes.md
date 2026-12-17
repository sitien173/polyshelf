<!-- refract-shared-version: 4.1.15 -->

# Phase 1 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task <M>` block per task. -->

## Task <M>

### Decisions made
- none

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `<exact command>` -> `<exact behavioral assertion failure; not ImportError/SyntaxError>`
  - GREEN: `<exact command>` -> `<exact pass/skip counts>`
- Root cause (bugfix only): <reproduction and root-cause evidence, or `none`>

## Task 1

### Decisions made
- Added `createLogger(destination?)` next to `logger` so tests can capture output. `logger` is `createLogger()`.
- The logger adds `requestId` through a pino `mixin` that reads the request context.
- Redaction paths cover each sensitive name at depth 0 to 3 (`name`, `*.name`, `*.*.name`, `*.*.*.name`), so headers inside a request or an error object are covered.
- The request context store and the metrics object live on `globalThis` behind `Symbol.for` keys.
- `newRequestId` accepts an incoming id only when it matches `^[A-Za-z0-9._-]{1,128}$`.
- The logger reads `LOG_LEVEL` from `process.env` and falls back to `info` for an unknown value. It does not call `getEnv()`, so it works when other env values are missing.
- `LOG_LEVEL` is added to the `src/lib/env.ts` schema as an enum with default `info`.
- Metric names: `polyshelf_http_request_duration_seconds`, `polyshelf_mcp_tool_calls_total`, `polyshelf_job_duration_seconds`, `polyshelf_queue_jobs`, `polyshelf_voyage_calls_total`, `polyshelf_voyage_request_duration_seconds`, `polyshelf_search_duration_seconds`.

### Spec deviations
- none

### Tradeoffs accepted
- Three wildcard levels add 24 redact paths. Pino compiles them once at start, so the cost per log line stays low.

### Assumptions
- Voyage "circuit state" from DESIGN.md is not in the phase interface list, so no circuit metric is added.

### Follow-ups for human
- `pnpm view prom-client deprecated` prints "prom-client has been replaced by @prometheus-io/client". The phase file list and DESIGN.md name `prom-client`, so `prom-client@15.1.3` is pinned. Decide on a later move.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/logger.test.ts tests/unit/metrics.test.ts` (with inert stubs) -> `Tests 8 failed | 1 passed (9)`, for example `AssertionError: expected '{"level":30,...' not to contain 'secret'` and `AssertionError: expected undefined to be 'req-123'`.
  - GREEN: same command -> `Test Files 2 passed (2)`, `Tests 9 passed (9)`.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `apiRoute` sets the request id, runs the route inside `runWithRequestId`, records `httpDuration`, logs one `request` line, and returns the response with `X-Request-Id`. It copies the response, so the stream stays intact and an immutable header set causes no error.
- The 19 REST route files are outside the allowed paths, so none passes `route`. When `route` is missing, `apiRoute` builds the label from the path. A segment in a fixed set of literals stays. Any other segment becomes `:id`. A route that Next.js serves has a bounded depth, so the label set stays bounded.
- `/api/mcp` passes `route: "/api/mcp"`.
- `define` in `src/server/mcp/server.ts` counts `mcpToolCalls` with outcome `ok` or `error`.
- `src/instrumentation.ts` starts the metrics server on 9464 only when `NEXT_RUNTIME === "nodejs"`. It uses a dynamic import and a `globalThis` flag. `onRequestError` logs the message, digest, `routePath`, and `routeType`. It logs no raw path and no header.
- `startMetricsServer` binds all interfaces, serves `GET /metrics` only, answers 404 otherwise, and logs a listen error instead of throwing.
- The default logger destination writes through `process.stdout.write`, so a test can capture lines.
- The metrics server and instrumentation tests live in `tests/integration/health.test.ts`, the one allowed file for this topic.

### Spec deviations
- none

### Tradeoffs accepted
- The fallback label table in `handler.ts` repeats the literal path segments of the current REST routes. A later phase that adds a route with a new literal should pass `route`.
- Four existing tests spy on `console.error` to hide output. They assert nothing on the spy, so they still pass. The log line now goes to stdout.

### Assumptions
- Prometheus reaches port 9464 over the Docker network, so the server binds `0.0.0.0`.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/request-id.test.ts` -> `Tests 6 failed (6)`, for example `AssertionError: expected null to be 'client-req-1'` and `AssertionError: expected 0 to be greater than or equal to 2`. Two failures were `TypeError: .toMatch() expects to receive a string, but got object` because the header was null.
  - RED: `pnpm exec vitest run --project integration tests/integration/health.test.ts` with an inert server stub -> `Tests 2 failed`. One was `Error: connect ECONNREFUSED 127.0.0.1:9464`. The other was a 30 s timeout because the inert stub never listened.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/health.test.ts tests/integration/request-id.test.ts` -> `Test Files 2 passed (2)`, `Tests 9 passed (9)`.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `instrumentJob(queue, fn)` in `src/worker/index.ts` wraps each `boss.work` handler. It uses the joined job ids as the request id, so every log line in the job has `requestId`. It makes a child logger with `queue` and `jobId` for the `job done` and `job failed` lines, observes `jobDuration` with outcome `ok` or `error`, and rethrows.
- The job modules (`validate-upload`, `render-thumbnail`, `cleanup`) log through the shared `logger`. They get the job id from the request id context, not from the child logger. This avoids a signature change in modules that tests call directly.
- `collectQueueDepth(boss)` reads `boss.getQueues()` and sets `queueDepth` for states `ready`, `deferred`, `active`, and `failed`. It logs a warning on failure and does not throw. `startWorker` calls it once and then every 15 s on an unref'd timer, and `stop` clears the timer.
- The worker entry starts the metrics server on port 9465 before `startWorker`.
- `embedTexts` counts `voyageCalls` and observes `voyageDuration` with `kind` equal to the input type. It records nothing when the key is missing, because no call is made.
- `searchModels` is now a thin wrapper that times `runSearchModels` with `searchDuration{kind="models"}`. The body is unchanged.

### Spec deviations
- none

### Tradeoffs accepted
- A batch of more than one job shares one duration sample. The queues use the pg-boss default batch size of 1.

### Assumptions
- `queuedCount` in pg-boss equals `deferred + blocked + ready`, so the gauge uses `readyCount` and `deferredCount` and leaves out blocked jobs. No queue here uses flows.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/health.test.ts` (inert `instrumentJob` and `collectQueueDepth`, no Voyage or search metrics) -> `6 failed`, for example `AssertionError: expected '# HELP polyshelf_http_request_duratio…' to match /polyshelf_job_duration_seconds_count…/` and the same shape for `polyshelf_voyage_calls_total` and `polyshelf_search_duration_seconds_count`.
  - GREEN: same command -> `Test Files 1 passed (1)`, `Tests 10 passed (10)`. `pnpm exec vitest run --project unit tests/unit/embeddings.test.ts` -> `Tests 14 passed (14)`.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `checkReadiness(db, storage)` runs 3 checks in parallel, each with a 2 s timeout. Postgres uses `select 1`. S3 uses a new `Storage.ping()` that sends `HeadBucketCommand`. The queue check calls `getBoss()` and then `getQueues()`. A failed or slow check gives `false`, and no error text leaves the module.
- `GET /api/health` returns `{ status: "ok" }` and checks nothing. `GET /api/ready` returns the 3 booleans, with status 200 when all pass and 503 otherwise. Both are plain route handlers with `dynamic = "force-dynamic"`. They do not use `apiRoute`, because `apiRoute` reads the session for public routes and would add a dependency check to health.
- `tests/integration/helpers/storage.ts` needs no change. It builds the real `createStorage`, so `ping()` comes with it.
- Every `console.*` call in `src/` outside `src/server/db/seed*.ts` and `src/server/db/migrate.ts` now uses `logger`. Calls that logged a whole error use `{ err: error }`. Calls that logged a message keep the message only.
- `compose.yaml`: only the healthcheck URL changed to `/api/health`.
- `.env.example` and `.env.test` gain `LOG_LEVEL=info`.

### Spec deviations
- none

### Tradeoffs accepted
- The readiness queue check starts pg-boss in the web process when no job was sent before. `enqueue` already does this on the first upload, so the behavior is not new.

### Assumptions
- The test stack proves the happy path (200 with all true). The Postgres-down test points `DATABASE_URL` at `127.0.0.1:1` in a fresh module graph and gets 503 with `postgres: false`.

### Follow-ups for human
- The worker entry point (port 9465) has no automated test. The metrics server code is shared with port 9464, which the tests cover. A smoke run of `pnpm worker` against the real stack needs `.env`, which this phase must not read.
- The `compose.yaml` healthcheck change is not run against a built image here.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/health.test.ts` (inert `checkReadiness` and routes) -> `Tests 5 failed | 10 passed (15)`, for example `AssertionError: expected {} to deeply equal { status: 'ok' }`, `AssertionError: expected true to be false` (postgres), `AssertionError: expected 200 to be 503`.
  - GREEN: same command -> `Test Files 1 passed (1)`, `Tests 15 passed (15)`.
- Final fresh checks (final state):
  - `pnpm exec vitest run --project unit tests/unit/logger.test.ts tests/unit/metrics.test.ts` -> 2 files, 9 tests passed.
  - `pnpm exec vitest run --project integration tests/integration/health.test.ts tests/integration/request-id.test.ts` -> 2 files, 21 tests passed.
  - `pnpm lint` -> `Checked 221 files`, no errors. `pnpm typecheck` -> pass.
  - `rg -n "console\." src --glob '!src/server/db/seed*.ts' --glob '!src/server/db/migrate.ts'` -> no output, exit 1.
- Root cause (bugfix only): none

## Fix 1

### Decisions made
- Finding 1: `errorSummary(err)` in `logger.ts` returns `name`, a SQLSTATE `code` (pattern `^[0-9A-Z]{5}$`, read from the error or its `cause`), and a `message` only for `AppError` and `ZodError`. Every Phase 1 error log call now passes `{ err: errorSummary(error) }`. This covers `handler.ts`, `mcp/server.ts`, `queue/boss.ts`, `embeddings.ts`, `search.ts`, `worker/index.ts` (job failed, queue depth), `worker/jobs/*.ts`, the 5 `actions.ts` files, `instrumentation.ts`, and `metrics-server.ts`. The `metrics-server.ts` call also passes the Node `code`, such as `EADDRINUSE`, because that code is not a SQLSTATE.
- `errorSummary` accepts a `ZodError` that is not an `Error` instance, because Zod 4 builds such an object with `new ZodError(...)`.
- Finding 2: the redact list adds `Authorization`, `Cookie`, `api_key`, and `x-api-key`, each at depth 0 to 3. A hyphenated name uses the bracket path form. A nested child binding was already redacted by pino, and a test now covers it.
- Finding 3: `route` is required in `apiRoute`. `LITERAL_SEGMENTS` and `routeTemplate` are deleted. All 16 REST route files pass a template, for example `/api/v1/models/:id/files/:fileId/complete`.
- Finding 4: gauge `polyshelf_voyage_circuit_open` has a `collect()` callback that calls the new `isVoyageCircuitOpen()` in `embeddings.ts`. The callback uses a dynamic import to avoid a load cycle between `metrics.ts` and `embeddings.ts`.
- Finding 5: `health.test.ts` creates the bucket in `beforeAll` with `storage.put` and `storage.remove`, which call `ensureBucket`.
- Coordinator answer through `refract ask`: yes, add `route: "/test"` to the 5 `apiRoute` calls in `tests/integration/rest-errors.test.ts` and the 2 in `tests/integration/mcp.test.ts`. Nothing else changed in those files.

### Spec deviations
- 2 test files outside the allowed paths changed, with the Coordinator's approval above.

### Tradeoffs accepted
- A `ZodError` message holds issue paths and rules and may hold a received type. It holds no input value. The finding allows it.
- The unit test for the gauge loads `embeddings` inside the test. An earlier test calls `vi.resetModules()`, and the gauge reads the current module copy.

### Assumptions
- none

### Follow-ups for human
- `rg` still finds `String(error)` in `src/worker/glb/validate.ts` and `src/worker/jobs/validate-upload.ts`. These lines build rejection reasons that the app stores in the database. They are not log calls, so this fix leaves them. Decide whether those reasons need the same limit.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/logger.test.ts tests/unit/metrics.test.ts` (inert `errorSummary`, no gauge, old redact list) -> `Tests 8 failed | 10 passed (18)`, for example `AssertionError: expected '{"level":30,...' not to contain 'secret'`, `AssertionError: expected { name: 'unknown' } to deeply equal { name: 'DrizzleQueryError', …(1) }`, and `AssertionError: expected undefined to be 'polyshelf_voyage_circuit_open 0'`.
  - RED (finding 3): `pnpm typecheck` after `route` became required -> 29 `error TS2345` lines, 22 in route and test files that pass no `route`.
  - RED (finding 5): a scratch test with a fresh `S3_BUCKET` and no provisioning called `GET /api/ready` -> `AssertionError: expected false to be true` for `s3`. A second scratch run with the provisioning step -> `Tests 1 passed`. The scratch file is deleted.
  - GREEN: `pnpm exec vitest run --project unit tests/unit/logger.test.ts tests/unit/metrics.test.ts tests/unit/embeddings.test.ts` -> `Test Files 3 passed (3)`, `Tests 32 passed (32)`.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/health.test.ts tests/integration/request-id.test.ts` -> `Test Files 2 passed (2)`, `Tests 21 passed (21)`.
  - GREEN: `pnpm lint` -> `Checked 221 files`, no errors. `pnpm typecheck` -> pass.
- Root cause (bugfix only): Finding 1. Drizzle puts the SQL text and the bound params into `error.message`, and the pino `err` serializer and `message`-only logging both write that message. A model insert binds `notes`, so the note reached the log. The fix removes the message and stack from the log path, so the cause is gone for every call site.

## Fix 2

### Decisions made
- The breaker state (`failures`, `openUntil`) now lives in one object on `globalThis` behind `Symbol.for("polyshelf.voyageBreaker")`, created in `embeddings.ts` with `??=`. `getQueryEmbedding` and `resetEmbeddingState` use that object. The response cache stays a module variable, because only the breaker needs sharing.
- `collect()` in `metrics.ts` reads `openUntil` from `globalThis` directly. `metrics.ts` no longer imports `embeddings.ts`, so the dynamic import and its comment are gone.
- `isVoyageCircuitOpen()` had no other caller, so it is deleted.

### Spec deviations
- none

### Tradeoffs accepted
- `metrics.ts` repeats the symbol key string `polyshelf.voyageBreaker`. This keeps the two modules free of an import between them, as the finding asks.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/metrics.test.ts` -> `Tests 1 failed | 3 passed (4)`: `AssertionError: expected 'polyshelf_voyage_circuit_open 0' to be 'polyshelf_voyage_circuit_open 1'`. The test opens the breaker through one embeddings copy, calls `vi.resetModules()`, and reads the gauge.
  - GREEN: `pnpm exec vitest run --project unit tests/unit/metrics.test.ts tests/unit/embeddings.test.ts` -> `Test Files 2 passed (2)`, `Tests 18 passed (18)`.
  - `pnpm lint` -> `Checked 221 files`, no errors. `pnpm typecheck` -> pass.
- Root cause (bugfix only): the breaker variables were module-level `let` values. A second bundle that loads `embeddings.ts` gets its own copy with a closed breaker, and `collect()` imported that copy. The fix moves the state to `globalThis`, which all bundles share.
