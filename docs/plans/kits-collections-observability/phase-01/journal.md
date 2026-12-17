<!-- refract-shared-version: 4.1.15 -->

# Phase 1 Journal: Logs, request IDs, health checks, and metrics in code

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-17T04:28:22Z
- Finished: 2026-12-17T04:35:00Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 1 / Started 2026-12-17T04:28:22Z / Finished 2026-12-17T04:35:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
The app and the worker now emit redacted JSON logs with request ids, serve Prometheus metrics on ports 9464 and 9465, and expose `/api/health` and `/api/ready`.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | package.json, pnpm-lock.yaml | Add pino 10.4.0 and prom-client 15.1.3 |
| Create | src/server/observability/logger.ts | pino logger with redaction and request id mixin |
| Create | src/server/observability/request-context.ts | AsyncLocalStorage request id |
| Create | src/server/observability/metrics.ts | Metric set on globalThis |
| Create | src/server/observability/metrics-server.ts | GET /metrics server |
| Create | src/server/services/health.ts | checkReadiness with 2 s timeouts |
| Create | src/instrumentation.ts | Metrics server on 9464 in Node.js runtime, onRequestError logging |
| Create | src/app/api/health/route.ts, src/app/api/ready/route.ts | Liveness and readiness routes |
| Modify | src/server/api/handler.ts | Request id, X-Request-Id header, httpDuration, request log, route label |
| Modify | src/app/api/mcp/route.ts | Pass route template |
| Modify | src/server/mcp/server.ts | Count tool calls, use logger |
| Modify | src/server/queue/boss.ts | Use logger |
| Modify | src/worker/index.ts | instrumentJob, collectQueueDepth, port 9465 |
| Modify | src/worker/jobs/validate-upload.ts, render-thumbnail.ts, cleanup.ts | Use logger |
| Modify | src/server/services/embeddings.ts | Voyage call metrics, use logger |
| Modify | src/server/services/search.ts | Search duration metric, use logger |
| Modify | src/app/(site)/upload/actions.ts, dashboard/actions.ts, admin/actions.ts, models/[slug]/actions.ts, requests/actions.ts | Use logger |
| Modify | src/lib/env.ts | LOG_LEVEL with default info |
| Modify | src/server/storage/s3.ts | Add Storage.ping() |
| Modify | .env.example, .env.test, compose.yaml | LOG_LEVEL, healthcheck URL |
| Create | tests/unit/logger.test.ts, tests/unit/metrics.test.ts, tests/integration/health.test.ts, tests/integration/request-id.test.ts | New tests |
| Modify | docs/plans/kits-collections-observability/phase-01/notes.md, journal.md | Task notes, META, response |
## NOTES
- phase-01/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: unit logger and metrics 9 passed. Integration health and request-id 21 passed. `pnpm lint` and `pnpm typecheck` pass. The `console.` search prints nothing.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every Done When check passes. Debt: the worker port 9465 entry point has no automated test, and the plan names prom-client, which npm marks as replaced by @prometheus-io/client.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase 1 FIX 1 / Started 2026-12-17T04:36:00Z / Finished 2026-12-17T04:52:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
The 5 accepted review findings are fixed: errors reach logs only as `errorSummary`, redaction covers more spellings, route labels come from a required `route` option, `polyshelf_voyage_circuit_open` exists, and the ready test creates its bucket.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/observability/logger.ts | Add errorSummary, extend redact list |
| Modify | src/server/observability/metrics.ts | Add voyageCircuitOpen gauge with collect() |
| Modify | src/server/observability/metrics-server.ts | Log errorSummary |
| Modify | src/server/services/embeddings.ts | Add isVoyageCircuitOpen, log errorSummary |
| Modify | src/server/api/handler.ts | Require route, delete URL fallback, log errorSummary |
| Modify | src/server/mcp/server.ts, src/server/queue/boss.ts, src/server/services/search.ts, src/worker/index.ts, src/instrumentation.ts | Log errorSummary |
| Modify | src/worker/jobs/validate-upload.ts, render-thumbnail.ts, cleanup.ts | Log errorSummary |
| Modify | src/app/(site)/upload/actions.ts, dashboard/actions.ts, admin/actions.ts, models/[slug]/actions.ts, requests/actions.ts | Log errorSummary |
| Modify | 16 route files under src/app/api/v1/ | Pass route template |
| Modify | tests/unit/logger.test.ts, tests/unit/metrics.test.ts, tests/integration/health.test.ts, tests/integration/request-id.test.ts | New and changed tests |
| Modify | tests/integration/rest-errors.test.ts, tests/integration/mcp.test.ts | Add route "/test" to 7 apiRoute calls, approved by the Coordinator |
| Modify | docs/plans/kits-collections-observability/phase-01/notes.md, journal.md | Fix 1 notes and this response |
## NOTES
- phase-01/notes.md (## Fix 1)
- Fresh checks: unit logger, metrics, embeddings 32 passed. Integration health and request-id 21 passed. `pnpm lint` and `pnpm typecheck` pass.
## SPEC COMPLIANCE
- Meets Spec? YES: all 5 findings have a change and a check, and every affected check passes. The 2 test files outside the allowed list changed only with Coordinator approval.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 1 FIX 2 / Started 2026-12-17T05:00:00Z / Finished 2026-12-17T05:08:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
The Voyage breaker state now lives on `globalThis`, and the `polyshelf_voyage_circuit_open` gauge reads it directly, so every Next.js bundle shows the same breaker.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/embeddings.ts | Breaker state on globalThis, remove isVoyageCircuitOpen |
| Modify | src/server/observability/metrics.ts | collect() reads the shared state, no embeddings import |
| Modify | tests/unit/metrics.test.ts | Add cross-module-copy gauge test |
| Modify | docs/plans/kits-collections-observability/phase-01/notes.md, journal.md | Fix 2 notes and this response |
## NOTES
- phase-01/notes.md (## Fix 2)
- Fresh checks: unit metrics and embeddings 18 passed. `pnpm lint` and `pnpm typecheck` pass.
## SPEC COMPLIANCE
- Meets Spec? YES: the finding has a change and a RED to GREEN test, and every affected check passes.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

## Review Result

### Triage of review e86b0c01-898b-4d62-964b-faf17b793665 (profile openai, model gpt-6.2-sol)

- B1 accepted, blocking. Drizzle `DrizzleQueryError` messages start with "Failed query:" and include bound params (`node_modules/drizzle-orm/errors.js:12`). Model inserts bind `notes`. Fix: log an allowlisted error summary only.
- B2 accepted, blocking. Redaction is case-sensitive and depth-limited. Fix: add case variants and stop logging raw objects, so depth is bounded.
- B3 rejected, plan conflict ruled. The Phase 1 Interfaces place the request id in `apiRoute`. Next.js generates OPTIONS 204 and 405 responses before any app code runs. Ruling: the criterion covers responses that `apiRoute` handlers produce.
- B4 accepted, blocking. DESIGN.md requires a route-template label. Fix: make `route` required and pass it in every REST route file. The route files are added to the phase file set.
- B5 accepted, blocking. DESIGN.md "Metrics" lists Voyage circuit state. Fix: a scrape-time gauge.
- B6 accepted, blocking. `ping()` sends HeadBucket only, and the bucket exists only after another test creates it. Fix: provision the bucket in the test fixture.
- B7 downgraded to non-blocking. The compose healthcheck uses `/api/health`, not `/api/ready`. Debt owner: Phase 2 implementer, when Prometheus probes readiness.
- N1 rejected. The app already starts pg-boss through `enqueue` in `src/server/queue/boss.ts`. The probe adds no new startup.
- N2 accepted, debt. Owner: Phase 2 implementer, align the queue age alert with the pg-boss monitor interval.
- N3 accepted, debt. Owner: user.
- N4 accepted, debt. Owner: user.
- N5 accepted, debt. The plan names prom-client. Owner: user, decide on a move to @prometheus-io/client.

- RB1 closed without re-review. Fix 2 is a local logic fix with a regression test (review.md rule 3).
- Final evidence at HEAD after fix 2: lint exit 0, typecheck exit 0, unit exit 0, integration exit 0, e2e exit 0. Unit 14 files, integration 28 files, e2e 33 tests passed.

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: readiness timeouts do not cancel work (owner Phase 2 implementer); queue depth sample age vs 60 s pg-boss monitor (owner Phase 2 implementer); metrics bind failure keeps the singleton flag (owner user); no worker port 9465 smoke test (owner user); prom-client deprecated in favour of @prometheus-io/client (owner user); mixed-case header redaction (owner user); errorSummary copies AppError and ZodError text (owner user).

### Triage of re-review 537ad409-0ca0-4008-84f2-19ca1ef6fd47 (profile openai)

- RB1 accepted, blocking. The breaker state is a module variable in `src/server/services/embeddings.ts`. Next.js compiles `instrumentation.ts` into a separate bundle, so the gauge can read a different module copy. Fix cycle 2: keep the breaker state on `globalThis`.
- RN1 accepted, debt. Mixed-case header spellings still pass redaction. No log site passes raw headers. Owner: user.
- RN2 accepted, debt. `errorSummary` copies `err.name` and `AppError` and `ZodError` messages. No current site exposes notes. Owner: user.

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-01/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-01/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
