<!-- refract-shared-version: 4.1.13 -->

# Phase 13 Journal: Admin, docs page, production deployment, and README

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: <Refract job ID or n/a>
- Review Job: <Refract job ID or n/a>
- Started: 2026-12-16T23:25:00+07:00
- Finished: 2026-12-16T23:51:36+07:00

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase: 13 / Started: 2026-12-16T23:25:00+07:00 / Finished: 2026-12-16T23:51:36+07:00 / Plan dir: docs/plans/model-library-v1
## SUMMARY
Phase 13 delivers `/admin`, `/docs`, `users.ts`, production Compose, Caddy, Dockerfile, backup script, README, and the 15 listed debt items, with one deviation: a non-admin gets the not-found page with HTTP 200, not HTTP 404.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/services/users.ts | listUsers, setUserRole with audit |
| Create | src/app/(site)/admin/page.tsx | Admin page with 4 tabs |
| Create | src/app/(site)/admin/actions.ts | Server actions for report, model, user, category |
| Create | src/components/admin/reports-table.tsx | Reports table and model hide form |
| Create | src/components/admin/users-table.tsx | Users table with role buttons |
| Create | src/components/admin/category-merge.tsx | Category merge form |
| Create | src/app/(site)/docs/page.tsx | REST, auth, MCP endpoint, 15 tools, client config |
| Create | scripts/start-app.sh | Migrate, seed, start server |
| Create | scripts/backup.sh | pg_dump and SeaweedFS archive |
| Create | README.md | Setup, OAuth, MCP, backup, risks |
| Modify | compose.yaml | start-app, worker depends_on app, required vars, s3.json escaping |
| Modify | Caddyfile | X-Forwarded-For, body limit, nosniff on files domain |
| Modify | Dockerfile | Non-root user, drizzle copy, start-app CMD |
| Modify | .env.example | Comment on allowed characters |
| Modify | .gitignore | Ignore .env.* except example and test |
| Create | tests/integration/users.test.ts | 5 tests for users service |
| Create | tests/e2e/admin.spec.ts | 5 e2e tests |
| Create | tests/e2e/docs.spec.ts | 1 e2e test |
| Modify | src/server/services/reports.ts | One transaction, audit report.hide, report.delete, report.dismiss |
| Modify | src/server/services/models.ts | Db or Tx accepted by load and hide and delete helpers |
| Modify | src/server/services/categories.ts | Lock both rows in id order |
| Modify | src/server/auth/actor.ts | Expired ban no longer blocks |
| Modify | src/server/auth/auth.ts | Removed ApiKeyPlugin cast |
| Modify | src/server/mcp/tools/requests.ts | cancel_request text, dead check removed, boolean mine |
| Modify | src/server/api/openapi.ts | Removed schema re-export block |
| Modify | src/app/api/v1/{categories,requests,tags}/route.ts, models/search, models/[id]/{related,reports}, requests/[id]/fulfill | Import schemas from services/schemas |
| Modify | src/components/upload/model-form.tsx | Retry calls updateModelAction in create mode |
| Modify | src/components/site/user-menu.tsx | Link to /dashboard |
| Modify | tests/integration/{reports,categories,actor,mcp}.test.ts | Tests for the debt items |
| Modify | docs/plans/model-library-v1/phase-13/notes.md | Task 1 to 5 blocks |
| Modify | docs/plans/model-library-v1/phase-13/journal.md | META and this response |
## NOTES
- phase-13/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4, ## Task 5)
- Fresh checks: users integration test 5 passed. E2E admin and docs 6 passed (run with PLAYWRIGHT_BROWSERS_PATH=0). `docker compose --env-file .env.example config --quiet` exit 0, only caddy ports 80 and 443. `docker build -t model-library:check .` exit 0. `pnpm lint` and `pnpm typecheck` clean. `pnpm test` 105 passed. Debt tests: reports 11, mcp plus categories plus actor 49 passed.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every criterion passes except HTTP 404 on `/admin` for a non-admin, which is the not-found page with HTTP 200 (approved by `refract ask`, option A, recorded in notes.md Task 1).
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase: 13 (FIX 1) / Started: 2026-12-17T00:05:00+07:00 / Finished: 2026-12-17T00:20:00+07:00 / Plan dir: docs/plans/model-library-v1
## SUMMARY
The README restore now sends the dump on stdin into a recreated empty database, mounts an absolute directory, clears hidden files, and stops at the first failure, and `backups/` is ignored by Git and Docker.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | README.md | Restore block and backup note |
| Modify | .gitignore | Added backups/ |
| Modify | .dockerignore | Added backups |
| Modify | docs/plans/model-library-v1/phase-13/notes.md | ## Fix 1 |
| Modify | docs/plans/model-library-v1/phase-13/journal.md | This response |
## NOTES
- phase-13/notes.md (## Fix 1)
- Fresh checks: stdin restore on postgres-test exit 0 and data restored. Host-path restore fails as the finding says. find and tar step exit 0 with hidden files handled. `git check-ignore -v backups/x` matches `.gitignore:15`. `pnpm lint` clean. Compose config exit 0.
- Deviation from the proposed fix: no `--clean --if-exists`, because it exits 1 on the real schema (pgboss inherited constraints) and would stop a valid restore. The README drops and recreates the database instead.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all 3 findings fixed and tested on the test stack. The production stack restore is not run. The earlier debt (HTTP 200 for the not-found page on `/admin`) stays.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job 55d60f8e-f87a-48cf-b257-e3537582ff05

```text
# CODE QUALITY REVIEW
- Status: FAIL
- Findings:
  - blocking, README.md, line 141: the restore command cannot read the dump file. pg_restore runs inside the postgres container, and the file is on the host. Fix: send the file on stdin with `docker compose exec -T postgres pg_restore -U library -d library --clean --if-exists --no-owner < <DIR>/db.dump`.
  - non-blocking, plan conflict, src/app/(site)/admin/page.tsx, line 38: a non-admin gets the not-found page with HTTP 200, not HTTP 404. Plan text: "A non-admin gets 404 on `/admin`." notes.md line 15 says the Coordinator chose to keep this through `refract ask`. Fix: the Coordinator confirms the ruling. If the ruling is not confirmed, this is an unmet acceptance criterion. Add `src/app/(site)/admin/layout.tsx` that calls notFound() for a non-admin before the loading boundary streams.
  - non-blocking, README.md, line 143: the restore mounts "$PWD/<DIR>". backup.sh prints an absolute path, and an absolute <DIR> gives a wrong mount path. `rm -rf /data/*` also leaves hidden files in place. Fix: tell the user to give an absolute path and mount "<DIR>". Clear /data with `find /data -mindepth 1 -delete`.
  - non-blocking, .gitignore, line 11: scripts/backup.sh writes to backups/ in the project directory, and .gitignore does not exclude it. A database dump with user emails can be committed by mistake. Fix: add `backups/` to .gitignore and to .dockerignore.
  - non-blocking, src/app/(site)/docs/page.tsx, line 7: the docs page has its own copy of the 15 tool names and descriptions. This list can drift from the tools in src/server/mcp/tools. Fix: export one tool list from the MCP module and use it in both places.
- Scope checked: all 38 changed paths outside docs/plans, the phase-13 prompt.md, notes.md, and journal.md as claims, and the built image model-library:check
```

The blocking finding is the README restore step. As written, the database restore fails.

**Facts**

- **Restore failure.** At `README.md` line 141, `docker compose exec -T postgres pg_restore ... <DIR>/db.dump` gives pg_restore a host path. That path does not exist inside the container, so pg_restore fails.
- **Partial restore risk.** The next commands in the same block still delete the SeaweedFS data and replace it from the backup. If an operator runs the whole block, the database keeps its current data while the files go back to the backup state.
- **Allowed paths.** Every changed file outside the Files list is named in the "Debt to resolve in this phase" section of `phase-13/prompt.md`, or is the test for one of those debt items.
- **Debt items.** All 16 debt items have a change in this range:
  - `resolveReport` now does the read with FOR UPDATE, the model action, the report update, and the audit in one transaction. It writes `report.hide`, `report.delete`, or `report.dismiss`.
  - `mergeCategories` locks both rows in id order.
  - `loadUser` accepts a user whose ban has expired.
  - The `ApiKeyPlugin` cast is gone.
  - The MCP `list_requests` tool accepts a boolean for `mine`.
  - The REST routes import schemas from `@/server/services/schemas`.
  - The model form now updates the model on a retry in create mode.
  - The user menu now links to `/dashboard`.
- **Users service.** `setUserRole` requires an admin with write access. It blocks an admin from demoting themselves, and it writes `user.set_role` in the same transaction.
- **Admin audit.** Each admin action writes `audit_log`: `report.<action>`, `model.hide` or `model.unhide`, `user.set_role`, and `category.merge`.
- **Compose and Caddy.**
  - `compose.yaml` publishes only ports 80 and 443. POSTGRES_PASSWORD and the 2 S3 keys use `${VAR:?}`.
  - The worker waits until the app is healthy.
  - Caddy sets `X-Forwarded-For` to `{remote_host}`, limits the body on the files domain to 256MB, and adds `X-Content-Type-Options: nosniff`.
- **Image.** I ran the built image `model-library:check`:
  - It runs as uid 1000, user `node`.
  - It contains the `drizzle` folder.
  - `pnpm` 11.22.0 works.
  - `package.json` in the image has the `db:migrate` and `db:seed` scripts that `scripts/start-app.sh` calls.
  - `tsx` is a production dependency.
- **README.** It names every variable in `.env.example`. It also covers:
  - the Google redirect URI `<BETTER_AUTH_URL>/api/auth/callback/google`
  - first admin setup through `ADMIN_EMAILS`
  - the demo seed command
  - MCP client setup with `<YOUR_API_KEY>`
  - the moderation risk and the Voyage AI data transfer risk
- **No secrets.** The README and `.env.example` contain only placeholder values.
- **Docs page.** `/docs` is `force-dynamic`. It reads `BETTER_AUTH_URL` when the page renders and lists the 15 tool names.

**Open questions**

- Can the Coordinator confirm the `refract ask` ruling that keeps HTTP 200 for non-admins on `/admin`?

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: /admin for a non-admin renders the not-found page with HTTP 200, not 404, because (site)/loading.tsx streams first. Coordinator ruling: keep notFound(); every admin action and service checks role admin. Same root cause as the notFound HTTP 200 debt (owner user); README restore drops the library database before it checks the dump. Add `pg_restore --list < "$DIR/db.dump" >/dev/null &&` before DROP DATABASE (owner user); docs/page.tsx keeps its own copy of the 15 MCP tool names. Export one list from src/server/mcp and use it in both places (owner user); The full production stack (docker compose up -d), scripts/backup.sh, and the restore steps were not run on a real host. CORS through the files. domain was verified only on the test stack (owner user)
- Triage: 1 blocking (README restore read a host path) plus 2 related items raised to the fix batch (restore mount path, backups/ privacy). Fixed in 1 cycle, re-review PASS_WITH_DEBT. /admin HTTP 200 confirmed as Coordinator ruling. Docs tool list drift and pg_restore precheck deferred to user. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-13/base
- Phase implementation ref: refs/plans/model-library-v1/phase-13/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

### Re-review job ef8b9c49-c26d-43b4-94b8-8795b5d1e15a

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, README.md, line 142: the restore drops the current `library` database before it checks that the dump can be read. A damaged db.dump leaves the stack with an empty database. Fix: put `docker compose exec -T postgres pg_restore --list < "$DIR/db.dump" >/dev/null &&` before the DROP DATABASE step.
- Scope checked: README.md, .gitignore, .dockerignore, compared with compose.yaml and scripts/backup.sh
```

The delta fixes all 3 blocking findings. One small risk remains: the restore drops the old database before it checks the dump.

**Finding 1: database restore**
- pg_restore now reads the dump on stdin: `< "$DIR/db.dump"` together with `exec -T`.
- The user and database `library` match `POSTGRES_USER` and `POSTGRES_DB` in compose.yaml.
- Every step is chained with `&&`. If the database restore fails, the file restore does not run, so the SeaweedFS data stays as it is.
- The restore goes into a newly created database in one transaction, with `--single-transaction`.

**Finding 2: file restore**
- `DIR` must be the absolute path that `scripts/backup.sh` prints on its last line, and the container mounts `"$DIR"` as it is.
- The command clears `/data` with `find /data -mindepth 1 -delete`, so hidden files are removed too.
- The README file names `db.dump` and `seaweedfs.tar.gz` match the names that `scripts/backup.sh` writes.

**Finding 3: backups directory**
- `.gitignore` now has `backups/`, and `.dockerignore` now has `backups`.
- The coordinator check `git check-ignore backups/x` exited 0.
- The README now says that the dump holds user email addresses and must stay private.

I did not run the restore steps. I checked them by reading only.
