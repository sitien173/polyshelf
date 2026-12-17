<!-- refract-shared-version: 4.1.15 -->

# Phase 2 Journal: Monitoring stack, dashboards, and alerts

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-17T11:58:00+07:00
- Finished: 2026-12-17T12:15:00+07:00

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 2 / Started 2026-12-17T11:58:00+07:00 / Finished 2026-12-17T12:15:00+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Added the monitoring stack, provisioned Grafana with a dashboard, 5 alert rules, and a Telegram contact point, plus the `polyshelf_ready` and `polyshelf_queue_oldest_job_age_seconds` metrics and coalesced readiness checks.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | compose.yaml | 6 monitoring services, expose 9464 and 9465, 4 volumes |
| Modify | .env.example | Monitoring keys |
| Modify | README.md | "Monitoring" section |
| Create | monitoring/prometheus/prometheus.yml | Scrape config |
| Create | monitoring/loki/loki.yml | Single-binary config |
| Create | monitoring/alloy/config.alloy | Docker logs to Loki |
| Create | monitoring/grafana/provisioning/datasources/datasources.yml | Data sources |
| Create | monitoring/grafana/provisioning/dashboards/dashboards.yml | Dashboard provider |
| Create | monitoring/grafana/dashboards/polyshelf.json | Dashboard |
| Create | monitoring/grafana/provisioning/alerting/rules.yml | 5 alert rules |
| Create | monitoring/grafana/provisioning/alerting/contact-points.yml | Telegram contact point |
| Create | monitoring/grafana/provisioning/alerting/policies.yml | Root policy |
| Modify | src/server/observability/metrics.ts | Oldest job age gauge |
| Create | src/server/observability/readiness-metric.ts | `polyshelf_ready` gauge |
| Modify | src/instrumentation.ts | Register the readiness gauge |
| Modify | src/server/services/health.ts | Coalesce in-flight readiness checks |
| Modify | src/worker/index.ts | `collectOldestJobAge` in the 15 s loop |
| Modify | tests/unit/metrics.test.ts | Registry check for the new gauge |
| Modify | tests/integration/health.test.ts | Coalescing, ready gauge, oldest age tests |
| Modify | docs/plans/kits-collections-observability/phase-02/notes.md | Task 1 to 4 blocks |
| Modify | docs/plans/kits-collections-observability/phase-02/journal.md | META and this response |
## NOTES
- phase-02/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: compose config exit 0. Unit metrics test 4 passed. Integration health test 19 passed. promtool check config SUCCESS. `pnpm lint` pass. `pnpm typecheck` pass.
- Extra static checks: loki -verify-config exit 0. alloy fmt clean. Grafana alone loaded alerting and dashboards without error.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all listed checks pass. Config tasks have no unit test, so RED for tasks 3 and 4 is a missing file. The coordinator checks Alloy discovery through the proxy, a denied Google account, and alert 5 data on the live stack.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 2 / Started 2026-12-17T00:00:00Z / Finished 2026-12-17T00:00:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 1 replaced the Loki healthcheck with `/usr/bin/loki -health`, isolated the socket proxy on an internal `docker-proxy` network, and added the `polyshelf_job_failures_total{queue}` counter that alert 4 now uses.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | compose.yaml | Loki healthcheck, `docker-proxy` internal network for proxy and Alloy |
| Modify | monitoring/grafana/provisioning/alerting/rules.yml | Alert 4 uses the failure counter |
| Modify | src/server/observability/metrics.ts | Add `jobFailures` counter |
| Modify | src/worker/index.ts | Count last-attempt failures, `includeMetadata` on all 5 queues |
| Modify | tests/unit/metrics.test.ts | Register the new metric name |
| Modify | tests/integration/health.test.ts | 3 counter tests |
| Modify | docs/plans/kits-collections-observability/phase-02/notes.md | `## Fix 1` block |
| Modify | docs/plans/kits-collections-observability/phase-02/journal.md | This block |
## NOTES
- phase-02/notes.md  (## Fix 1). Fresh checks: compose config exit 0, unit metrics 4 passed, integration health 22 passed, lint pass, typecheck pass.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all 3 findings fixed with checks. The live stack was not run, as the prompt requires. The coordinator confirms Loki health under `up --wait`.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 2 / Started 2026-12-17T00:00:00Z / Finished 2026-12-17T00:00:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 2 starts each queue series at 0 and derives `polyshelf_job_failures_total{queue}` from failed rows in the pg-boss job table in the 15 s loop, instead of from handler exceptions.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/worker/index.ts | Add `zeroJobFailures` and `createJobFailureCollector`, remove the handler increment and the added `includeMetadata` |
| Modify | tests/integration/health.test.ts | Replace the 3 handler tests with 3 tests for zero then one, a failed row without a handler, and no overlap |
| Modify | docs/plans/kits-collections-observability/phase-02/notes.md | `## Fix 2` block |
| Modify | docs/plans/kits-collections-observability/phase-02/journal.md | This block |
## NOTES
- phase-02/notes.md  (## Fix 2). Fresh checks: unit metrics 4 passed, integration health 22 passed, lint pass, typecheck pass.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: both findings fixed with RED to GREEN evidence. I did not run a real pg-boss expiry, and a late-committing row can be missed. Both are in notes.md.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


## Quality Review

<!-- Coordinator appends the independent review response here. -->

## Review Result

Coordinator validation in the worktree after the rebase onto main: lint, typecheck, unit 125, integration 294, e2e 33, compose config, and promtool all exit 0. The worktree first lacked Playwright browsers. The Coordinator linked them from the main checkout and reran. Live stack criterion not run: it needs a real `.env`, which the plan forbids. Deferred as debt, owner user.

### Triage of review c58157a5-050e-4815-8268-de70ef201962 (profile openai)

- B1 accepted, blocking. `docker run --rm --entrypoint wget grafana/loki:3.7.11` fails with "executable file not found". `loki -health` exists. With `up --wait`, the deploy would fail.
- B2 accepted, blocking. `CONTAINERS=1` allows container inspect, which shows the env of the app container. Fix: a dedicated internal network shared only by the proxy and Alloy.
- B3 accepted, blocking, plan conflict ruled for the reviewer. The prompt allowed `increase()` on the gauge, but the defect is real. Fix: a monotonic terminal-failure counter.
- N1 accepted, debt: Alloy reads logs of other compose projects. Owner: user.
- N2 accepted, debt: 5xx panel shows no data before the first 5xx. Owner: user.
- N3 accepted, debt: same as Phase 1 debt on readiness work. Owner: user.
- N4 accepted, debt: oldest job age loop can overlap and keep stale values. Owner: user.

- RB1 and RB2 closed without re-review after fix cycle 2: a local metrics fix with regression tests (review.md rule 3).
- Final evidence at HEAD after fix 2: lint exit 0, typecheck exit 0, unit exit 0, integration exit 0, e2e exit 0, compose exit 0.

- Spec Status: PASS_WITH_DEBT
- Quality Status: PASS_WITH_DEBT
- Debt: live stack criterion not run, needs real .env (owner user, first deploy); Alloy reads other compose projects (owner user); 5xx panel no data before first 5xx (owner user); readiness work not cancelled (owner user); oldest age loop overlap and stale values (owner user); failure counter can miss a row that commits with an earlier completion time (owner user); Grafana denied-account sign-in and Telegram delivery not tested (owner user).

### Triage of re-review 12552fa9-7571-4338-bb92-115ec4a4c0bf (profile openai)

- Coordinator live check: `grafana/loki:3.7.11` with `monitoring/loki/loki.yml` reports `loki -health` exit 0 at 30 s, within start_period 30 s plus 5 retries at 15 s.
- RB1 accepted, blocking. The counter series appears only at the first failure, so `increase()` never sees 0 to 1.
- RB2 accepted, blocking. pg-boss can fail a job in its supervisor, outside the handler catch block.
- Fix cycle 2: derive the counter from confirmed failed rows in the pg-boss job table, and set every queue series to 0 at start.

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-02/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-02/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
