<!-- refract-shared-version: 4.1.15 -->

# Phase 2 Decision Notes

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
- `compose.yaml` gets 6 services with pinned tags: prom/prometheus:v3.17.0, grafana/loki:3.7.11, grafana/alloy:v1.23.0, grafana/grafana:13.3.3, prom/node-exporter:v1.13.1, tecnativa/docker-socket-proxy:v0.5.0. `docker manifest inspect` confirmed each tag.
- App and worker use `expose` for 9464 and 9465. No service publishes a host port.
- The socket proxy enables CONTAINERS and NETWORKS, and sets POST to 0. NETWORKS is needed because Docker service discovery lists networks.
- Grafana env defaults: `unset` for Google and Telegram values, `change-me` for the admin password. Empty Telegram values could fail contact point provisioning, so a placeholder default keeps the stack starting.
- Alloy has no healthcheck, because the image has no wget or curl that I verified.
- `polyshelf_ready{check}` and the readiness coalescing were built here with the compose work, as tasks 1 to 4 do not name them. Coalescing keys on the same `db` and `storage` objects, so a call with other objects never shares a result.
- `polyshelf_queue_oldest_job_age_seconds{queue}` is read with one SQL query that joins `pgboss.queue` to `pgboss.job` (states created and retry), so an empty queue reports 0. Table and column names were verified in `node_modules/pg-boss/dist/plans.js`.

### Spec deviations
- none

### Tradeoffs accepted
- The retry state counts toward oldest job age as the prompt states. A retry with a long backoff can raise alert 3.

### Assumptions
- The default pg-boss schema name `pgboss` applies, because `getBoss` passes only a connection string.

### Follow-ups for human
- Coordinator check: run the stack and confirm the Alloy discovery works with the proxy settings (CONTAINERS, NETWORKS). I did not start the full stack, as the prompt requires.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/metrics.test.ts` -> 1 failed, 3 passed. `expect(text).toContain("# TYPE polyshelf_queue_oldest_job_age_seconds ")` failed.
  - RED: `pnpm exec vitest run --project integration tests/integration/health.test.ts` -> 3 failed, 16 passed, with inert stubs for `collectOldestJobAge` and `registerReadinessMetric`. Failures: shared in-flight run (pings was 3, expected 1), `polyshelf_ready{check="postgres"} 1` missing, oldest age assertion.
  - GREEN: same unit command -> 4 passed. Same integration command -> 19 passed.
  - Static: `docker compose --env-file .env.example config --quiet` -> exit 0. The config checks have no unit test, so I recorded no RED for this command.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- Prometheus scrapes `app:9464`, `worker:9465`, `node-exporter:9100`, with job names `app`, `worker`, `node-exporter`.
- Loki runs single-binary with the filesystem store, tsdb schema v13, 336 h retention, and no analytics.
- Alloy uses `discovery.docker` and `loki.source.docker` through `tcp://docker-socket-proxy:2375`. Relabeling sets `service` from the compose service label and `container` from the container name. It drops containers with no compose service.

### Spec deviations
- none

### Tradeoffs accepted
- Loki retention of 336 h is my choice, as the prompt gives none for logs.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `docker run --rm --entrypoint promtool -v "$PWD/monitoring/prometheus:/p:ro" prom/prometheus:v3.17.0 check config /p/prometheus.yml` -> `promtool: error: path '/p/prometheus.yml' does not exist`. The file did not exist.
  - GREEN: same command -> `SUCCESS: /p/prometheus.yml is valid prometheus config file syntax`.
  - GREEN: `loki -config.file=/c/loki.yml -verify-config` through grafana/loki:3.7.11 -> exit 0.
  - GREEN: `alloy fmt` through grafana/alloy:v1.23.0 -> output equals the file after I applied it.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- Data source uids are `prometheus` and `loki`. The dashboard has 11 panels: request rate, 5xx ratio, p95 latency by route, MCP tool calls, queue depth with oldest age, job outcomes, Voyage calls with circuit state, Voyage latency, search latency, disk free, and app logs.
- Grafana env: `auth.google` enabled, `allow_sign_up` true, `role_attribute_path` from `GRAFANA_ROLE_ATTRIBUTE_PATH`, `role_attribute_strict` true, login form off, basic auth off, anonymous off, sign-up off, `auto_assign_org_role` None.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- Grafana 13.3.3 accepts the `GF_AUTH_*` names I used. Startup raised no error, and `/api/frontend/settings` showed `disableLoginForm: true`, `anonymousEnabled: false`, and only the `google` OAuth provider. I did not test a real Google sign-in or a denied account.

### Follow-ups for human
- Coordinator check: sign in with an account the role path does not match and confirm denial.

### Test evidence
- RED -> GREEN:
  - RED: no Grafana provisioning existed, so no behavior check could run. No unit test fits this task.
  - GREEN: `docker run` of grafana/grafana:13.3.3 alone with the provisioning mounted (dummy values only) -> log lines `finished to provision alerting` and `finished to provision dashboards`, no provisioning error. I stopped and removed the container. The container logged one error about the missing `provisioning/plugins` directory. That directory is optional.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- 5 rules in group `polyshelf`, folder `Polyshelf`, with a Prometheus query, a reduce step, and a threshold step:
  1. `(1 - up{job=~"app|worker|node-exporter"}) or (1 - polyshelf_ready)` above 0 for 2m. No data fires.
  2. 5xx ratio of `polyshelf_http_request_duration_seconds_count` above 0.05 for 5m.
  3. `max by (queue) (polyshelf_queue_oldest_job_age_seconds)` above 900 for 1m.
  4. `sum by (queue) (increase(polyshelf_queue_jobs{state="failed"}[10m]))` above 0.
  5. root filesystem free ratio below 0.15 for 5m.
- Contact point `telegram` reads `$TELEGRAM_BOT_TOKEN` and `$TELEGRAM_CHAT_ID`. The root policy routes to it.
- README "Monitoring" section added before "Continuous deployment".

### Spec deviations
- none

### Tradeoffs accepted
- Alert 4 uses `increase` on a gauge, as the prompt permits. A drop in the failed count can look like a counter reset.

### Assumptions
- With `--path.rootfs=/host`, node-exporter reports the root mount as `mountpoint="/"`.

### Follow-ups for human
- Coordinator check: confirm alert 5 returns data on the real host.

### Test evidence
- RED -> GREEN:
  - RED: no rule file existed. No unit test fits this task.
  - GREEN: Grafana provisioning run above loaded the rules, contact point, and policy without error. `pnpm lint` -> pass. `pnpm typecheck` -> pass.
- Root cause (bugfix only): none

## Fix 1

### Decisions made
- Loki healthcheck is now `["CMD", "/usr/bin/loki", "-health"]`. `docker run --rm --entrypoint /usr/bin/loki grafana/loki:3.7.11 -version` printed `loki, version 3.7.11`, so the path exists.
- Other healthcheck binaries: `wget` exists in prom/prometheus:v3.17.0, prom/node-exporter:v1.13.1, and grafana/grafana:13.3.3 (each printed the BusyBox wget usage with `--entrypoint wget ... --help`). The app uses `node`, postgres uses `pg_isready`, and seaweedfs uses `wget`, all unchanged. No other fix needed.
- `docker-socket-proxy` and `alloy` join a new network `docker-proxy` with `internal: true`. Alloy also keeps `default` to reach Loki. The proxy joins no other network. `POST=0` stays. A comment states why. `docker compose config` shows only these 2 services on `docker-proxy`.
- New counter `polyshelf_job_failures_total{queue}` (`metrics.jobFailures`). `instrumentJob` adds the number of jobs in the failed batch whose `retryCount >= retryLimit`.
- All 5 `boss.work` calls now pass `includeMetadata: true`, so each queue has `retryLimit`. If a job has no `retryCount` or `retryLimit`, `instrumentJob` counts every failure. A comment says so.
- Alert 4 now uses `sum by (queue) (increase(polyshelf_job_failures_total[10m])) > 0`. Its summary text changed to match.
- The job outcomes panel uses `polyshelf_job_duration_seconds_count`, not the gauge, so the dashboard is unchanged. The queue depth panel keeps the gauge on purpose.

### Spec deviations
- I added `includeMetadata: true` to the 2 cleanup queues, which the prompt did not name. It gives the same last-attempt rule on every queue.

### Tradeoffs accepted
- A counter starts at no series until the first final failure. `increase` over a missing series returns no data, so alert 4 shows no data before the first failure. The rule maps no data to no alert, as before.

### Assumptions
- A job on its last attempt has `retryCount == retryLimit`, from the `Job` doc in `node_modules/pg-boss/dist/types.d.ts`. I did not run pg-boss against a live queue for this fix.

### Follow-ups for human
- Coordinator check: run the stack and confirm Loki reports healthy with `up --wait`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/metrics.test.ts` -> 1 failed, 3 passed. `expected ... to contain '# TYPE polyshelf_job_failures_total '`.
  - RED: `pnpm exec vitest run --project integration tests/integration/health.test.ts` -> 2 failed. `counts a failure only on the last attempt` and `counts every failure when the job has no retry metadata` did not match `polyshelf_job_failures_total`.
  - GREEN: same unit command -> 4 passed. Same integration command -> 22 passed.
  - GREEN: `docker compose --env-file .env.example config --quiet` -> exit 0. `pnpm lint` -> pass after `biome format --write`. `pnpm typecheck` -> pass.
- Root cause (bugfix only): `increase()` on a gauge treats a drop as a counter reset, so a removed failed job can cancel a new failure. The counter only goes up.

## Fix 2

### Decisions made
- The handler-based increment in `instrumentJob` is removed. `instrumentJob` has its original signature. `includeMetadata: true` is removed from the render, embed, and 2 cleanup `boss.work` calls. Nothing else reads it. The validate-upload call keeps it, as before Fix 1.
- `zeroJobFailures()` sets `polyshelf_job_failures_total{queue}` to 0 for each queue in `JOBS`. `startWorker` calls it before the first collection.
- `createJobFailureCollector(db)` returns a function that runs on the existing 15 s loop. It reads `pgboss.job` rows with `state = 'failed'` and `completed_on` after the last seen time, grouped by `name`, and increments the counter by each count. Column names `name`, `state`, `completed_on` were verified in `node_modules/pg-boss/dist/plans.js` (job table at line 868, supervisor fail paths `failJobsByTimeout` and `failJobsByHeartbeat` near line 3526).
- The start point is `select now()::text` from the database, so clock skew between app and database does not matter. The last seen time stays as the Postgres text form, which keeps microseconds.
- A `running` flag makes a call do nothing while another call is active.
- A query failure logs a warning and leaves the last seen time unchanged, so the next run reads the same rows.

### Spec deviations
- none

### Tradeoffs accepted
- A row that commits late with a `completed_on` older than a row already counted is missed. pg-boss writes `completed_on` at fail time, so the gap is small.
- A failure before the first collector run is counted only if its `completed_on` is after the start time.
- The `last` comparison is a text comparison of timestamps in one session time zone.

### Assumptions
- pg-boss sets `completed_on` when it moves a job to `failed`, for handler failures and for supervisor failures. I read the code and did not run an expiry.
- The retry state is not `failed`, so a job that pg-boss retries is not counted.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/health.test.ts` with the zero init and the increment disabled -> 2 failed, 20 passed. `shows a queue at 0 before its first failure and at 1 after it` and `counts a failed row that no handler threw for...` failed on `expected ... to contain 'polyshelf_job_failures_total{queue="f...'`. I restored the code after this run.
  - GREEN: same command -> 22 passed. `pnpm exec vitest run --project unit tests/unit/metrics.test.ts` -> 4 passed.
  - GREEN: `pnpm lint` -> pass. `pnpm typecheck` -> pass.
- Tests: scrape shows 0 then 1 for a queue (boss.fail, no handler), a failed row from SQL without a handler is counted and an older failed row is not, and 2 parallel collector calls run 1 query.
- Root cause (bugfix only): the counter series did not exist before the first failure, and the handler catch block never saw failures that the pg-boss supervisor made.
