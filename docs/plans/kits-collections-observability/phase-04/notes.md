# Phase 4 Decision Notes

## Task 1

### Decisions made
- Wrote tests in `tests/integration/owner-tools.test.ts`, `my-models.test.ts`, and `mcp.test.ts`.
- Added inert stub route files so the RED run fails on assertions, not on imports. Task 3 replaced them.

### Spec deviations
- none

### Tradeoffs accepted
- The mcp.test.ts test title said 15 tools while the list had 17. It now says "the registered tools".

### Assumptions
- `GET /models/{id}/files/{fileId}` needs a write key, because `getUploadStatus` uses `loadManagedModel`, which calls `assertCanWrite`. The Done When text says a read key gets `forbidden` from each write tool and route.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/my-models.test.ts tests/integration/owner-tools.test.ts tests/integration/mcp.test.ts` -> 17 failed. Examples: `ProtocolError: Tool list_my_models not found`, `expected undefined to be null` (nextCursor), `expected 403 to be 200` (stub route), mcp tool list mismatch (17 vs 22 names).
  - GREEN: see Task 3.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `listMyModels` returns `Page<MyModel>`. It reuses `encodeCursor` and `decodeCursor` with the "newest" sort.
- `setThumbnail`, `deleteFile`, and `deleteMedia` call `loadManagedModel` first, then apply the `ownerWrite` limit per user and per key.
- `deleteFile` runs in one transaction with a model row lock. It sets the model to `draft` only when the model status is `ready` and no other ready GLB exists. A hidden or processing model keeps its status.
- Both delete functions remove the S3 object after the transaction commits. A removal failure is logged with `errorSummary` and does not fail the call.
- `deleteMedia` clears `thumbnailMediaId` when the deleted row is the thumbnail.
- The two page callers use `.then((page) => page.items)`. `my-models.tsx` needed no change.

### Spec deviations
- `src/components/dashboard/my-models.tsx` is unchanged. Its props already match the mapped items.

### Tradeoffs accepted
- Deleting a file also deletes its `download_event` rows by the existing `ON DELETE CASCADE`.

### Assumptions
- A ready media row of the same model may become the thumbnail, whatever its role.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/my-models.test.ts` (before the change) -> 4 failed, for example `expected undefined to be null` and `Cannot read properties of undefined (reading 'map')`.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/my-models.test.ts` -> 4 passed.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- Added `src/server/mcp/tools/owner.ts` with 5 tools. Registered it in `server.ts`.
- Added routes `GET /me/models` (read key), `GET` and `DELETE /models/{id}/files/{fileId}`, `DELETE /models/{id}/media/{mediaId}`, `PUT /models/{id}/thumbnail`.
- Added schemas `listMyModelsQuery` and `setThumbnailInput`, bucket `ownerWrite` (120 per hour), and the OpenAPI entries with a `put` method.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- The `ownerWrite` limit of 120 per hour is my choice. DESIGN.md was not checked for a value.

### Follow-ups for human
- The dashboard e2e tests were not run. The Coordinator runs them.

### Test evidence
- RED -> GREEN:
  - RED: see Task 1.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/my-models.test.ts tests/integration/owner-tools.test.ts tests/integration/mcp.test.ts` -> 3 files passed, 35 tests passed.
  - `pnpm lint` -> `Checked 239 files in 190ms. No fixes applied.`
  - `pnpm typecheck` -> passed with no errors.
- Root cause (bugfix only): none

## Fix 1

### Decisions made
- Added `loadOwnedModel` in `src/server/services/models.ts`. It has the owner or admin check and the deleted check, with no `assertCanWrite`.
- `loadManagedModel` now calls `assertCanWrite`, then `loadOwnedModel`. Its behavior is unchanged.
- `getUploadStatus` uses `loadOwnedModel`. The GET route and its OpenAPI entry use `auth: "read"`. All writes keep `loadManagedModel`.
- Added the 5 Phase 4 paths to the expected list in `tests/integration/rest-requests.test.ts`. Nothing else changed in that file.
- In `owner-tools.test.ts`, removed `get_upload_status` and the GET route from the read-key denial lists. Added a test for the read-key owner and for another user.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- The web action `getUploadStatusAction` uses a write actor in practice. Its behavior is unchanged.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/owner-tools.test.ts` -> 1 failed, 12 passed. `AssertionError: expected true to be false` on the owner read key status call.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/owner-tools.test.ts tests/integration/mcp.test.ts tests/integration/my-models.test.ts tests/integration/rest-requests.test.ts` -> 4 files passed, 52 tests passed.
  - `pnpm lint` -> `Checked 239 files in 195ms. No fixes applied.`
  - `pnpm typecheck` -> passed.
- Finding 2 had no separate RED run. The coordinator reported the failure. The new paths made the openapi test pass in the GREEN run above.
- Root cause (bugfix only): `getUploadStatus` reused the write-checking loader for a read path. The expected path list predated the Phase 4 routes.

## Fix 2

### Decisions made
- Finding 1: `validate-upload.ts` now publishes the status in one transaction. It locks the model row, then runs one UPDATE with an `exists` check for a ready GLB row. If no row is updated, it returns and enqueues no job. The lock matters, because a plain UPDATE keeps its statement snapshot and could miss a concurrent delete.
- Finding 2: `deleteFile` recomputes after any GLB delete, under the model lock. If no ready GLB remains and the status is `ready` or `processing`, it sets `draft`. `hidden` stays. A non-GLB delete does not change the status.
- Finding 3: `setThumbnail` now runs in a transaction that locks the model row first. `deleteMedia` takes the same lock first. The 2 calls cannot interleave.
- Finding 4: `listMyModelsQuery` now has default 24 and maximum 60. The 2 page callers call the service directly with `limit: 100`, and the service cap of 100 is unchanged. No page file changed.

### Spec deviations
- none

### Tradeoffs accepted
- `deleteMedia` now takes a model row lock. Concurrent media deletes of one model wait for each other.

### Assumptions
- The worker skips the `render-thumbnail` and `embed-model` jobs when no ready GLB exists. A model without a GLB needs neither.

### Follow-ups for human
- `worker-validate.test.ts` "worker end to end > turns an uploaded cube into a ready model" times out at 30000 ms. It also times out with my `validate-upload.ts` change reverted. I did not find the cause. It may depend on the thumbnail render environment, but I did not verify that. The other 43 tests in the 3 files pass.
- The finding 3 tests pass on the old code too, because a sequential run cannot show the race. The stress test checks the invariant, but it may not fail on the old code.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/owner-tools.test.ts tests/integration/my-models.test.ts tests/integration/worker-validate.test.ts` -> 3 behavioral failures for the new tests: `expected 50 to be 24`, `expected 'processing' to be 'draft'`, `expected 'ready' to be 'draft'`. The end-to-end timeout was also present.
  - GREEN: same command -> 2 files passed, 1 file with 1 failure (the timeout above). 43 tests passed, 1 failed.
  - `pnpm lint` -> `Checked 239 files in 184ms. No fixes applied.`
  - `pnpm typecheck` -> passed.
- Root cause (bugfix only): the worker published `ready` without a check against the current rows. `deleteFile` changed the status only for a ready file. `setThumbnail` read the media row outside any lock. The list schema used limits that PLAN.md does not allow.

## Fix 3

### Decisions made
- Finding 1: the publish UPDATE in `validate-upload.ts` now sets the status with `CASE WHEN status = 'hidden' THEN status ELSE 'ready' END`. It runs under the model lock and keeps the ready-GLB `exists` check. The stale status read stays only for the `thumbnailMediaId` check.
- Finding 2: `completeUpload` now runs its changes in one transaction. The transaction takes the model row lock, then updates the upload row only if it is still pending and belongs to the model. If no row is updated, it throws `not_found`. The size update, the `processing` change, and the audit row are in that transaction. The enqueue runs after commit.
- The `processing` change in `completeUpload` now also skips a hidden model in SQL, as the old code did from a stale read.
- The size-limit rejection branch stays outside the lock. A concurrent delete makes its UPDATE change no rows.

### Spec deviations
- none

### Tradeoffs accepted
- The 2 tests inject the race with a wrapper. The worker test wraps `db.transaction` to hide the model just before the publish transaction. The `completeUpload` test wraps `storage.head` to delete the file after the first read.

### Assumptions
- `tests/integration/uploads.test.ts` does not exist, so I changed no file there.

### Follow-ups for human
- `worker-validate.test.ts` "worker end to end > turns an uploaded cube into a ready model" still times out at 30000 ms. It did so before Fix 2 and with the Fix 2 worker change reverted. I did not find the cause.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/owner-tools.test.ts tests/integration/worker-validate.test.ts -t "hidden that an admin|upload row is gone"` -> 2 failed. `expected 'ready' to be 'hidden'` and `promise resolved "{ status: 'processing' }" instead of rejecting`.
  - GREEN: `pnpm exec vitest run --project integration tests/integration/owner-tools.test.ts tests/integration/worker-validate.test.ts` -> 40 passed, 1 failed (the timeout above).
  - `pnpm lint` -> `Checked 239 files in 177ms. No fixes applied.`
  - `pnpm typecheck` -> passed.
- Root cause (bugfix only): the worker chose the status from a read outside the lock. `completeUpload` read the row outside the lock and wrote without a row check.
