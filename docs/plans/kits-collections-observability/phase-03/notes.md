<!-- refract-shared-version: 4.1.15 -->

# Phase 3 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- Added tests in `requests.test.ts` (service note rules, `updateRequest`), `rest-requests.test.ts` (note for anonymous, stranger rw and read key, requester, requester read key, claimer, admin, mutation responses, PATCH), `request-media.test.ts` (5-image cap, race, validation, REST routes), `mcp.test.ts` (note privacy, `update_request`, image URLs).
- Added inert stubs so test files load: throwing `updateRequest`, `canSeeRequestNote`, `createRequestUpload`, `completeRequestUpload`, and stub route files.

### Spec deviations
- none

### Tradeoffs accepted
- Stubs are throwaway scaffolding. Task 2 and 3 replaced them.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/requests.test.ts tests/integration/rest-requests.test.ts tests/integration/request-media.test.ts tests/integration/mcp.test.ts` -> `Test Files 4 failed (4)`, `Tests 26 failed | 42 passed (68)`. Example: `expected undefined to be 'private note text'` in the requester GET test, and `expected 500 to be 403` on PATCH from the stub. Tests that read `requestMedia` rows fail on the stub error, not on an import error.
  - GREEN: see Task 3 (same command)
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `request_media` table and `model_request.note` in `schema.ts`. Migration `drizzle/0002_lyrical_wallow.sql` from `pnpm db:generate`.
- `reserveRequestImages` in `files.ts` takes the user advisory lock, then a request advisory lock, then `FOR UPDATE` on the request row. It counts non-rejected rows, daily uploads, and storage before it inserts. A failed check throws before any row or URL exists.
- `assertStorageRoom` now counts request image bytes of the user.
- `updateRequest` is text only and accepts `Db | Tx`. `updateRequestWithImages` and `createRequestWithImages` in `files.ts` combine text and images so a failed image check rolls back the text change.
- `validate-upload` has a `request_media` branch that reuses `loadStaged` and `reencodeImage`. Ready key: `request-media/{requestId}/{id}.webp`.
- `JobPayloads['validate-upload']` is now a union with `requestId` for `request_media`.

### Spec deviations
- `completeRequestUpload` does not take `storage`, as the interface lists. It does not check the object head. The worker rejects a missing object.
- Added `createRequestWithImages` and `updateRequestWithImages` beyond the listed interfaces, because the listed `updateRequest` cannot return upload URLs.

### Tradeoffs accepted
- `createRequestWithImages` creates the request first. If the image step fails, it deletes the new request. Zod and `checkRequestImages` catch most failures before the insert.

### Assumptions
- An admin cannot add images to another user's request. The prompt says only the requester.
- `completeRequestUpload` returns `status: pending`, `kind: image`.

### Follow-ups for human
- Pending request image staging objects are not cleaned up after 24 hours. `src/worker/jobs/cleanup.ts` is outside the allowed paths.
- Request image objects in S3 stay when a request is deleted by user cascade.

### Test evidence
- RED -> GREEN:
  - RED: see Task 1 RED (same run)
  - GREEN: see Task 3 (same command)
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `requestView(row, viewer, storage, db)` omits `apiKeyId`, adds `note` only when `canSeeRequestNote` is true, and adds `images` for ready rows with presigned GET URLs (300 s).
- `canSeeRequestNote` and `listReadyRequestImages` live in `requests.ts`, so the rule sits in the service.
- All callers pass the real viewer: REST list, GET, POST, PATCH, claim, fulfill, cancel, and every MCP request tool. `rg -n requestView src` shows no one-argument call.
- New REST: `PATCH /requests/:id`, `POST /requests/:id/images`, `POST /requests/:id/images/:imageId/complete`, with OpenAPI entries.
- New MCP tools `update_request` and `complete_request_upload`. `request_new_model` returns `uploads`.
- Rate limit buckets `requestUpdate` and `requestUpload`, 60 per hour each, next to `request`.
- The note is not passed to `logger`, metrics, Voyage, or audit. Audit rows hold no metadata.

### Spec deviations
- none

### Tradeoffs accepted
- `requestView` runs one image query for each request, so a list of 60 runs 60 small queries.

### Assumptions
- A read key of the requester sees the note because the actor carries the requester user id.

### Follow-ups for human
- Batch the image query for lists if list latency matters.

### Test evidence
- RED -> GREEN:
  - RED: (Task 1 RED run) -> see above
  - GREEN: `pnpm exec vitest run --project integration tests/integration/requests.test.ts tests/integration/rest-requests.test.ts tests/integration/request-media.test.ts tests/integration/mcp.test.ts` -> `Test Files 4 passed (4)`, `Tests 68 passed (68)`. Intermediate run had 2 failures from the test file, fixed in tests: the OpenAPI path list needed the 3 new routes, and a MCP schema error is plain text, not JSON.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `/privacy` section 2 gains Request notes, Request images, and Server logs. Section 3 says server logs never hold session cookies or authorization headers. Section 5 says request notes stay private and request images are visible.
- Smoke e2e test checks the new text.

### Spec deviations
- none

### Tradeoffs accepted
- Log wording lists only fields that the code writes: method, route, status, duration.

### Assumptions
- Section 3 wording relies on the invariant that log lines hold no auth headers and cookies are redacted.

### Follow-ups for human
- Human review of the policy text. The `updated` date stays at December 17, 2026.
- The e2e test was not run. The Coordinator runs `pnpm test:e2e`.

### Test evidence
- RED -> GREEN:
  - RED: not run: the Done When list excludes e2e
  - GREEN: `pnpm lint` -> `Checked 224 files ... No fixes applied.` and `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): none


## Fix 1

### Decisions made
- B1: `assertCanWrite` runs first in `completeRequestUpload`, `createRequestUpload`, `createRequestWithImages`, and `updateRequest`, before any rate limit, lock, or row.
- B2: one `lockRequest` helper takes the user advisory lock, the request advisory lock, then the row lock. Every request write path calls it before any update.
- B3: the request insert, the image reservations, the audit rows, and the presigning run in one transaction. The compensating delete is removed. Create without images keeps a single insert.
- B4: `cleanupStaging` first deletes `request_media` rows that are `pending` with a `staging/` key and whose `upload.create` audit row is older than 24 hours, then removes their objects. `request_media` has no timestamp column, and `schema.ts` is outside the allowed paths, so the audit row gives the age. The DELETE skips a row with an `upload.complete` audit row newer than the cutoff, because its validate-upload job can still run. `validate-upload.ts` needed no change: a job that runs after the DELETE finds no row and returns.
- B6: the exported `updateRequest(db, storage, actor, id, input)` lives in `files.ts` and returns `{ request, uploads }`. `files.ts` already imports `requests.ts`, so the export cannot live in `requests.ts` without an import cycle. The text helper is now the internal `applyRequestText` in `files.ts`. `updateRequestWithImages` is removed. REST PATCH and MCP `update_request` call `updateRequest`.
- `createRequest` accepts `Db | Tx` so it can run inside the create transaction.
- The row lock replaces the `status = 'open'` condition on the text UPDATE. `lockRequest` checks the status under the lock.

### Spec deviations
- The exported `updateRequest` returns `{ request, uploads }`, not `ModelRequest`, and takes `storage`. The coordinator ruled this in the B6 triage.
- The cleanup test is in `tests/integration/request-media.test.ts`, because `worker-validate.test.ts` is outside the allowed paths.

### Tradeoffs accepted
- A reservation whose `upload.create` audit row is missing is never released. The service always writes that row in the same transaction.
- A deadlock test is probabilistic by nature. It runs 10 rounds of a concurrent PATCH and POST, and it failed with `deadlock detected` before the fix.

### Assumptions
- A recent `upload.complete` audit row is a sufficient signal that a validate-upload job may be active.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/requests.test.ts tests/integration/request-media.test.ts tests/integration/mcp.test.ts` with a temporary `updateRequest` alias in `files.ts` -> `Tests 13 failed | 46 passed (59)`. Behavioral failures: lock test `error: deadlock detected` (code 40P01) on the `for update` query. Read key service test `expected null to be 'forbidden'`. MCP read key test `expected false to be true` on `complete_request_upload` `isError`. Single image presign test `expected [ { …(8) } ] to have a length of +0 but got 1`. Cleanup test received 3 rows, expected 2. The remaining failures came from the alias, not from the behavior.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/requests.test.ts tests/integration/rest-requests.test.ts tests/integration/request-media.test.ts tests/integration/mcp.test.ts` -> `Test Files 4 passed (4)`, `Tests 75 passed (75)`. `pnpm lint` -> `Checked 233 files ... No fixes applied.` `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): B1 had no write check in the complete path. B2 had two lock orders. B3 committed the request before the image step. B4 had no expiry for reservations. B6 exported a text-only helper.

## Fix 2

### Decisions made
- `request_media` gains `created_at timestamptz NOT NULL DEFAULT now()` and `completed_at timestamptz` (nullable) in `schema.ts`. The audit-row age signal from Fix 1 is gone.
- Migration: deleted `drizzle/0002_lyrical_wallow.sql` and `drizzle/meta/0002_snapshot.json`, removed the 0002 entry from `drizzle/meta/_journal.json`, and ran `pnpm db:generate`. It wrote `drizzle/0002_ordinary_winter_soldier.sql`, which holds the whole Phase 3 schema with both new columns. The snapshot and journal entry were regenerated.
- Test database: `tests/integration/helpers/db.ts` creates a new database for each test file and runs every migration. A fresh run therefore has the new columns, and the helper needed no change. A development database that applied the old 0002 is not reset. It needs a manual reset, because the old 0002 was never released.
- `completeRequestUpload` keeps its reads for the error codes, then claims the row with one `UPDATE ... SET completed_at WHERE id AND request_id AND status = 'pending' AND completed_at IS NULL RETURNING`. No row returned gives `conflict` when the row still exists, otherwise `not_found`. Audit and enqueue run only after the claim.
- `releaseExpiredRequestImages` runs one `DELETE ... RETURNING storage_key` for pending `staging/` rows that are unclaimed and older than the cutoff, or whose claim is older than the cutoff. It then removes the returned objects. The cutoff is the existing staging cutoff, derived from the `now` argument, not SQL `now()`, so tests can set the clock.
- `isReferenced` also returns true for a pending `request_media` row with the key, so the generic `staging/` sweep keeps it.
- `validateRequestMedia` already returned for a missing row. It now also removes the converted WebP object when the final UPDATE returns no row, because expiry deleted the row after the `put`.

### Spec deviations
- none

### Tradeoffs accepted
- The request status check in `completeRequestUpload` stays a plain read before the claim. A claim by another user between the read and the claim can leave a claimed row on a closed request. Expiry releases it after 24 hours.

### Assumptions
- none

### Follow-ups for human
- `tests/integration/worker-validate.test.ts` test "turns an uploaded cube into a ready model with stats and a thumbnail" times out at 30000 ms. The worker log shows `render-thumbnail failed`. This change touches no render code. I did not run the test on the earlier state, so I cannot confirm that it failed before. Please confirm on a clean checkout.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/request-media.test.ts -t 'expired'` before the schema change -> `Tests 5 failed | 17 skipped (22)`. Behavioral failures: the generic sweep removed the object of a claimed reservation (`expected null to deeply equal { size: 3 }`), a claimed stale row stayed (`expected [ { …(8) } ] to have a length of +0 but got 1`), and completion after expiry reached `enqueue` (`Error: must not enqueue`).
  - GREEN: `pnpm exec vitest run --project integration tests/integration/request-media.test.ts tests/integration/requests.test.ts tests/integration/worker-validate.test.ts` -> `Test Files 1 failed | 2 passed (3)`, `Tests 1 failed | 62 passed (63)`. The 1 failure is the render-thumbnail timeout above. A second run of `worker-validate.test.ts` alone gave `18 passed`, `1 failed`, the same test. `pnpm lint` -> `Checked 233 files ... No fixes applied.` `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): Finding 1: `isReferenced` ignored `request_media`. Finding 2: completion had no atomic claim, so a recent audit row did not give the row to validation.

## Fix 3

### Decisions made
- Finding 1: `completeRequestUpload` writes the claim and the `upload.complete` audit row in one transaction, then enqueues. If enqueue throws, it runs `UPDATE request_media SET completed_at = NULL WHERE id AND status = 'pending' AND completed_at = <claimed value>` and rethrows. The claimed value comes from `RETURNING`, so the timestamp is exact.
- Finding 2: `validateRequestMedia` starts with `UPDATE request_media SET completed_at = now() WHERE id AND request_id AND status = 'pending' AND completed_at IS NOT NULL RETURNING *`. No row means it returns without error. A comment gives the reason: cleanup releases claims older than 24 hours, and the job expiry is far below that. `cleanup.ts` needed no change.
- Finding 3: each attempt writes to `request-media/{requestId}/{id}-{random}.webp`. The final UPDATE keeps the `status = 'pending'` guard. If it matches no row, the attempt removes only its own object. A rejected attempt also removes its own object.
- A validation of a row that nobody claimed now stops. Only `completeRequestUpload` sets the claim, and the API always claims before it enqueues.

### Spec deviations
- none

### Tradeoffs accepted
- If the final UPDATE throws after it committed, the catch block of the last attempt removes the ready object. This needs a database failure at that exact point, and the retry rule rethrows before the last attempt.

### Assumptions
- none

### Follow-ups for human
- The same `worker-validate.test.ts` test "turns an uploaded cube into a ready model with stats and a thumbnail" still times out at 30000 ms with `render-thumbnail failed`. It is the open item from Fix 2. This fix does not touch render code.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/request-media.test.ts -t 'claim flow'` -> `Tests 4 failed | 22 skipped (26)`. Failures: `expected 2026-12-17T06:00:03.452Z to be null` (claim stays after enqueue failure), `expected 172800011 to be less than 60000` (no lease renewal), `expected 'ready' to be 'pending'` (an unclaimed row was validated), `expected null not to be null` (the loser removed the shared object).
  - GREEN: `pnpm exec vitest run --project integration tests/integration/request-media.test.ts tests/integration/worker-validate.test.ts` -> `Test Files 1 failed | 1 passed (2)`, `Tests 1 failed | 44 passed (45)`. The 1 failure is the render-thumbnail timeout above. `pnpm lint` -> `Checked 233 files ... No fixes applied.` `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): Finding 1: the claim committed before the enqueue and had no release. Finding 2: the claim time was not renewed by the running job. Finding 3: all attempts shared one destination key.

## Fix 4

### Decisions made
- Finding 1: `completeRequestUpload` now runs `UPDATE request_media SET completed_at = now() WHERE id AND request_id AND status = 'pending' AND storage_key LIKE 'staging/%'` and the audit insert in one transaction. It no longer requires `completed_at IS NULL`, so a claimed row can be completed again. Then it enqueues with the same `singletonKey`. The compensating claim release is removed. No row updated gives `conflict` when the row exists, otherwise `not_found`.
- Finding 2: new `removeOwnObject` in `validate-upload.ts` reads the row `storage_key` first. It deletes the attempt object only when the read succeeds and the row does not reference that key. A failed read logs a warning with `errorSummary` and skips the delete. Both the lost-final-UPDATE path and the rejection path use it.
- Two earlier tests changed because the rule changed: "makes expiry skip a row that completion claimed first" now expects a second completion to succeed and enqueue, and the Fix 3 retry test now expects the claim to stay after a failed enqueue.

### Spec deviations
- none

### Tradeoffs accepted
- A duplicate completion can enqueue a second validation. Each attempt has its own key since Fix 3, and the `singletonKey` limits queued duplicates.
- The test for finding 1 fails enqueue once and leaves the claim in place. It does not fail the release, because the release no longer exists.

### Assumptions
- none

### Follow-ups for human
- The worker end-to-end test "turns an uploaded cube into a ready model with stats and a thumbnail" in `worker-validate.test.ts` was timing out with `render-thumbnail failed` in Fix 2 and Fix 3. This cycle did not run that file, because the prompt lists only `request-media.test.ts`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/request-media.test.ts` -> `Tests 3 failed | 25 passed (28)`. Failures: `AppError: This upload is already complete` (second completion of a claimed row), `expected null not to be null` after a failed enqueue and retry, and `expected null not to be null` for the object that a ready row references.
  - GREEN: same command -> `Test Files 1 passed (1)`, `Tests 28 passed (28)`. `pnpm lint` -> `Checked 233 files ... No fixes applied.` `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): Finding 1: completion needed an unclaimed row and the release could fail. Finding 2: the attempt deleted its object without checking whether the row references it.
