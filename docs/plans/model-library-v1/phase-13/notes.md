<!-- refract-shared-version: 4.1.13 -->

# Phase 13 Decision Notes

## Task 1

### Decisions made
- users.ts: `listUsers` pages by (created_at, id) with a base64url cursor and a 24 row page. `q` matches name or email with ilike. LIKE wildcards in `q` are escaped.
- `setUserRole` refuses a self-demotion with `forbidden`. It writes audit action `user.set_role`.
- Admin page uses native `<select>` for category merge and a GET form for user search. The Models tab hide and unhide form (`ModelVisibility`) lives in `reports-table.tsx`, because the file set has no separate file for it.
- Server actions in `admin/actions.ts` repeat the small `run` helper of the other action files. Each service call checks the admin role itself.
- Hidden models: an admin sees hidden models on `/`. The e2e test clears cookies before it checks that the model left `/`.

### Spec deviations
- `/admin` for a non-admin renders the not-found page with HTTP 200, not HTTP 404. `(site)/loading.tsx` makes Next stream before the page runs. A real 404 needs `src/proxy.ts` or `admin/layout.tsx`, both outside the file set. `refract ask` answered: option A, keep `notFound()`, assert the not-found content, record this here. A `generateMetadata` check was tried and still returned 200.

### Tradeoffs accepted
- Reports tab lists open reports only.

### Assumptions
- The Reports tab, Users tab, and Categories tab need no extra permission checks in the page, because every service function checks `role = "admin"`.

### Follow-ups for human
- Existing debt: not-found pages return HTTP 200 because of `loading.tsx`. A proxy-level fix would give a real 404 for `/admin`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/users.test.ts` (inert stubs) -> 5 failed, for example `expected 'user' to be 'admin'` and `expected null to be 'forbidden'`.
  - GREEN: `pnpm vitest run --project integration tests/integration/users.test.ts` -> Test Files 1 passed, Tests 5 passed.
  - E2E: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/admin.spec.ts tests/e2e/docs.spec.ts` -> 6 passed. The e2e specs were written after the pages. The first run of the 404 test failed with `Expected: 404 Received: 200`, which led to the deviation above. A first run of `hides and unhides a model by slug` failed on a strict mode violation and was fixed with `exact: true`.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `/docs` is a server component with `dynamic = "force-dynamic"`, so it reads `BETTER_AUTH_URL` at run time. The tool list is a static array of 15 name and summary pairs.

### Spec deviations
- none

### Tradeoffs accepted
- The tool list can drift from the MCP registry. `tests/e2e/docs.spec.ts` checks all 15 names. `tests/integration/mcp.test.ts` checks the registry names.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: not run. The page and the spec were written in the same step, so no failing run exists for the page.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/admin.spec.ts tests/e2e/docs.spec.ts` -> 6 passed, including `docs.spec.ts` (endpoint `http://localhost:3100/api/mcp`, 15 tools, `Bearer <YOUR_API_KEY>`, OpenAPI link).
- Root cause (bugfix only): none

## Task 3

### Decisions made
- compose.yaml: `app` runs `sh scripts/start-app.sh`. `worker` waits for `app` to be healthy, because `app` runs the migrations. `app` start_period is 90 s. `POSTGRES_PASSWORD`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` use `${VAR:?message}`.
- s3.json: a `json_escape` shell function escapes backslash and double quote in both S3 values. The `.env.example` comment also limits the allowed characters.
- Caddyfile: `X-Forwarded-For {remote_host}` replaces a client-supplied value on both sites. The `files.` site has `request_body max_size 256MB` and `X-Content-Type-Options nosniff`. `caddy validate` returned `Valid configuration`.
- Dockerfile: runtime stage runs as `node`. `COPY --chown=node:node` for app files. `COPY drizzle ./drizzle` added. `COREPACK_HOME` is shared so that `pnpm` works for a non-root user. CMD is `sh scripts/start-app.sh`.
- `start-app.sh` runs `pnpm db:migrate` and `pnpm db:seed`, which call `runMigrations` and `seedCategories`. This is the existing CLI entry of each.
- `.gitignore`: `.env.*` ignored, `.env.example` and `.env.test` kept. `git check-ignore` confirms `.env.production` and `.env.local` are ignored and the two kept files are not.
- backup.sh stops SeaweedFS during the archive and restarts it with a trap.

### Spec deviations
- none

### Tradeoffs accepted
- Backup causes a short SeaweedFS outage. This keeps the archive consistent.

### Assumptions
- The Postgres container accepts the local socket without a password for `docker compose exec`, as in the official image default.

### Follow-ups for human
- I did not run the full production stack (`docker compose up -d`) or `scripts/backup.sh` against it. Run both once on a real host.
- The `files.` site does not set CORS headers. I did not change CORS handling, which belongs to earlier phases.

### Test evidence
- RED -> GREEN:
  - RED: `docker compose config --quiet` (no env file) -> `required variable POSTGRES_PASSWORD is missing a value` (the new guard).
  - GREEN: `docker compose --env-file .env.example config --quiet` -> exit 0. The JSON config shows only caddy ports 80 and 443. `docker build -t model-library:check .` -> exit 0. `docker run --rm --entrypoint sh model-library:check -c 'id -u; pnpm --version; ls drizzle; ls scripts'` -> `1000`, `11.22.0`, migrations listed, `start-app.sh` present.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- README lists every variable of `.env.example` (checked with a script: no missing name). It covers requirements, setup, Google redirect URI `<BETTER_AUTH_URL>/api/auth/callback/google`, first admin, demo seed, MCP client setup, backup and restore, moderation risk, and the Voyage AI data transfer.

### Spec deviations
- none

### Tradeoffs accepted
- The restore steps were not run against a live stack.

### Assumptions
- The claim that the app sends search queries to Voyage AI comes from DESIGN.md line 190.

### Follow-ups for human
- Run the restore steps once on a test host.

### Test evidence
- RED -> GREEN:
  - RED: the e2e specs for admin and docs were written after the pages (see Task 1 and Task 2).
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/admin.spec.ts tests/e2e/docs.spec.ts` -> 6 passed. `pnpm lint` -> no errors. `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): none

## Task 5 (debt items)

### Decisions made
- reports.ts `resolveReport`: one transaction with `FOR UPDATE` on the report, the model action, the report update, and the audit row. `setModelHidden`, `deleteModel`, `loadVisibleModel`, and `loadManagedModel` accept `Db | Tx`. Audit action is `report.hide`, `report.delete`, or `report.dismiss`.
- categories.ts `mergeCategories`: both rows are read with `FOR UPDATE` in id order in one query.
- actor.ts `loadUser`: a ban applies only when `banExpires` is empty or in the future.
- auth.ts: removed the `as unknown as ApiKeyPlugin` cast and its type. `pnpm typecheck` passes. `pnpm why @better-fetch/fetch` shows one version (1.3.3).
- MCP: `cancel_request` description is "Cancel a request that you made." The dead `!actor` check and the unused `AppError` import are removed. `list_requests` accepts `mine` as a boolean or as "true" or "false".
- REST routes import schemas from `@/server/services/schemas`. The re-export block in `openapi.ts` is removed. `requestView` still comes from `openapi.ts`.
- model-form.tsx: after `created.current` is set, the submit calls `updateModelAction` in both modes.
- user-menu.tsx: link points to `/dashboard`.
- `.gitignore`, compose.yaml, and Dockerfile items are in Task 3.
- Test edits outside the Files list, needed for the debt items: `tests/integration/reports.test.ts`, `categories.test.ts`, `actor.test.ts`, `mcp.test.ts`.

### Spec deviations
- none

### Tradeoffs accepted
- The model-form retry fix has no automated test. It needs an upload failure in the browser.
- The category race test passes with the lock. I did not run it without the lock.

### Assumptions
- The `report.hide` target is the report, as for the old `report.resolve` row.

### Follow-ups for human
- Review the model-form retry fix by hand.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/reports.test.ts` with new audit expectations and the old action name -> `expected [ 'report.resolve' ] to deeply equal [ 'report.hide' ]` (3 failed, 8 passed).
  - GREEN: same command with the fix -> 11 passed. `pnpm vitest run --project integration tests/integration/mcp.test.ts tests/integration/categories.test.ts tests/integration/actor.test.ts` -> 3 files, 49 passed. Earlier run with reports and rest-requests -> 5 files, 67 passed.
- Root cause (bugfix only): not a bug fix. The audit name and the missing transaction are in the Phase 7 debt list.

## Fix 1

### Decisions made
- Restore (README): the dump goes to `pg_restore` on stdin (`< "$DIR/db.dump"`). `DIR` must be absolute and is mounted as `"$DIR"`. The file step clears `/data` with `find /data -mindepth 1 -delete`. The steps join with `&&`, so a failed database restore stops before the file restore.
- Not as the finding proposed: the README does not use `pg_restore --clean --if-exists`. On the real schema it exits 1 (3 ignored errors: `cannot drop inherited constraint ... pgboss.queue_stats_*`, `pgboss.job_common`). With `&&` it would stop a valid restore. The README now drops and recreates `library` (`DROP DATABASE library WITH (FORCE)`, `CREATE DATABASE library`) and runs `pg_restore --no-owner --single-transaction` into the empty database.
- `backups/` added to `.gitignore` and `.dockerignore`. README names the dump as holding user emails.
- `scripts/backup.sh` unchanged. It writes `<dir>/<timestamp>/db.dump` and `seaweedfs.tar.gz` and prints the absolute path in `Backup written to <dest>`. Service names (`postgres`, `seaweedfs`), user and db `library` match compose.yaml.

### Spec deviations
- none

### Tradeoffs accepted
- A failed database restore leaves `library` empty. The README says to fix the error and run the block again.

### Assumptions
- The compose `postgres` user `library` is the superuser (it is `POSTGRES_USER`), so it can drop and create databases from the `postgres` database.

### Follow-ups for human
- I tested the commands on the `postgres-test` service and an ad hoc volume, not on the production stack. Run one backup and restore on a real host.

### Test evidence
- RED -> GREEN:
  - RED: `pg_restore -U test -d model_library_test ... "$D/db.dump"` with a host path inside the container -> `could not open input file ... No such file or directory`, exit 1. `pg_restore --clean --if-exists` on the real dump -> `errors ignored on restore: 3`, exit 1.
  - GREEN: dump, change data, drop and create database, `pg_restore --no-owner --single-transaction < "$D/db.dump"` through `docker compose -f compose.test.yaml exec -T postgres-test` -> exit 0, probe table back to `kept` (was `changed,extra`).
  - GREEN: `docker run ... --entrypoint sh chrislusf/seaweedfs:4.58 -c 'find /data -mindepth 1 -delete && tar xzf /backup/a.tar.gz -C /data'` -> exit 0. Old hidden file `.oldhidden` removed, archived `.hidden` and `sub/f` present.
  - `git check-ignore -v backups/x` -> `.gitignore:15:backups/`. `pnpm lint` -> no errors. `docker compose --env-file .env.example config --quiet` -> exit 0.
- Root cause (bugfix only): the README passed a host path to a command inside the container, and `rm -rf /data/*` skips hidden files.
