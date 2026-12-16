<!-- refract-shared-version: 4.1.13 -->

# Phase 6 Decision Notes

## Task 1

### Decisions made
- `embeddings.ts` reads `process.env.VOYAGE_API_KEY` directly, not `getEnv()`, so unit tests need no full environment. An empty value counts as unset.
- Error messages carry the HTTP status only. The key and the response body never reach a message or a log. The query path logs only `error.name`.
- `resetEmbeddingState()` is an extra export that clears the LRU cache and the breaker. Tests use it.
- The breaker counts consecutive failures, resets the count on success, and opens for 60 s at 3. A cache hit is served while the breaker is open.
- Field names checked against https://docs.voyageai.com/reference/embeddings-api on 2026-12-16: `input`, `model`, `input_type`, `output_dimension`, response `data[].embedding` and `data[].index`.

### Spec deviations
- none

### Tradeoffs accepted
- Default timeout for document embeddings is 30 s. The query timeout is 2000 ms through `AbortSignal.timeout`.

### Assumptions
- Embedding text format is title, description, `Tags: a, b`, prompt, joined by newlines. The plan fixes only the fields.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project unit tests/unit/embeddings.test.ts` (inert stub) -> `Tests  12 failed | 2 passed (14)`, assertion failures such as `expected null to equal [ 0, ... ]` in the breaker test.
  - GREEN: `pnpm vitest run --project unit tests/unit/embeddings.test.ts` -> `Tests  14 passed (14)`
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `embedModel(payload, db = getDb())`. The worker passes its `db`. Tests pass the test database.
- The job returns without error when the key is missing, the model is missing, or the model is deleted. A Voyage failure throws, so pg-boss retries.
- The job skips when `content_hash` and `embed_model` both match.
- Retry options: `queueOptions()` in `src/server/queue/boss.ts` returns policy and retry settings. The worker and the producer both call it. `embed-model`: retryLimit 5, retryDelay 30, retryBackoff true.

### Spec deviations
- `src/server/queue/boss.ts` and `src/worker/index.ts` are outside the phase Files list. The Coordinator approved both edits through `refract ask` (retry options for embed-model, then includeMetadata and validate-upload retry options for the debt item).

### Tradeoffs accepted
- `queueOptions` replaces the duplicated `KEYED` set in `src/worker/index.ts`. Non-keyed queues now get `{}` instead of `undefined`.

### Assumptions
- none

### Follow-ups for human
- Queue options apply only when a queue is first created. An existing deployment keeps its old embed-model and validate-upload queue options until someone calls `updateQueue` or recreates the queue.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/embed-job.test.ts` (no-op handler) -> `Tests  5 failed | 1 passed (6)`, for example `expected "vi.fn()" to be called 1 times, but got 0 times`.
  - GREEN: `pnpm vitest run --project integration tests/integration/embed-job.test.ts tests/integration/queue.test.ts` -> `Tests  9 passed (9)`
- Root cause (bugfix only): none

## Task 3

### Decisions made
- Visibility follows `listModels` for a viewer who is not the owner view: not deleted, status `ready` (admin: `ready` or `hidden`), visibility `public`. Search never shows unlisted models, also to the owner.
- Filters (category with merge target, every tag) sit in both candidate queries before `limit 50`.
- Vector query runs in a transaction with `SET LOCAL hnsw.iterative_scan = relaxed_order`. The 50 rows are sorted again in JS, because relaxed order can return rows slightly out of order.
- A failed vector query falls back to lexical and `mode: "lexical"`.
- Cursor is an offset into the merged list (base64url JSON array). It is limited to 100.
- `relatedModels` takes the vector neighbors first and fills the rest from the same category by downloads. A model the viewer cannot see gives `not_found`.
- Card hydration duplicates the `listModels` select, because `models.ts` is outside the Files list.

### Spec deviations
- none

### Tradeoffs accepted
- Pagination re-runs both candidate queries for each page, and the query vector comes from the cache.

### Assumptions
- Only embeddings with `embed_model = "voyage-4"` take part in vector search.

### Follow-ups for human
- `loadCards` in `search.ts` and the select in `listModels` can share one helper in a later phase.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project unit tests/unit/rrf.test.ts` (stub returns `[]`) -> `Tests  4 failed`, `expected [] to deeply equal [ 'b', 'a', 'c' ]`.
  - RED: `pnpm vitest run --project integration tests/integration/search.test.ts` (stub) -> `Tests  14 failed | 1 passed (15)`. The 1 pass is the unknown-category case, which the stub satisfies.
  - GREEN: `pnpm vitest run --project unit tests/unit/rrf.test.ts` -> `Tests  4 passed (4)`; `pnpm vitest run --project integration tests/integration/search.test.ts` -> `Tests  15 passed (15)`
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `seedDemo` creates user `demo-user` (`demo@example.invalid`), seeds categories, calls `createModel`, writes the fixture to a staging key with `storage.put`, inserts the pending `model_file` row, and calls `validateUpload` inline with a no-op queue. It then calls `embedModel` when a key exists. An embed failure is logged and does not stop the seed.
- Idempotency key: owner plus title, not deleted.
- Fixtures are read from `tests/fixtures` relative to the source file.

### Spec deviations
- DESIGN.md holds only the title "Cute Reindeer with Red Scarf". It has no example description, tags, or prompt. I wrote them. The reviewer should confirm the text.

### Tradeoffs accepted
- The seed does not render thumbnails. Models show no thumbnail until the worker runs a render.
- The seed test lives in `tests/integration/search.test.ts`, because the Files list has no seed test file.

### Assumptions
- The seed runs where `tests/fixtures` exists. A production image that omits `tests/` cannot run `db:seed:demo`.

### Follow-ups for human
- I did not run `pnpm db:seed:demo` against a real database. Only the integration test ran `seedDemo`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/search.test.ts -t seedDemo` (empty `seedDemo`) -> `TypeError: Cannot read properties of undefined (reading 'id')`, because no demo user exists. This is a missing-behavior failure, not an import error.
  - GREEN: `pnpm vitest run --project integration tests/integration/search.test.ts` -> `Tests  16 passed (16)`
- Root cause (bugfix only): none

## Task 5: Phase 5 debt

### Decisions made
- getBuffer: `getBuffer(key, maxBytes?)` sends `Range: bytes=0-<maxBytes>` and throws `ObjectTooLargeError` when it gets more than `maxBytes`. A 416 on an empty object returns an empty buffer. `loadStaged` passes the cap and maps the error to a `Rejection`.
- validate-upload retry: `validateUpload(deps, payload, attempt?)`. A non-`Rejection` error is rethrown while `retryCount < retryLimit`. Without `attempt`, the call counts as the last attempt. `src/worker/index.ts` passes `includeMetadata: true` and the attempt. validate-upload queue options: retryLimit 3, retryDelay 10, retryBackoff true. A `not_found` from promotion now means the same as `conflict`, because createUpload deletes the old row.
- cleanupStaging: after it removes an abandoned object, it sets pending `model_file` and `model_media` rows with that key to `rejected`.
- images.ts: PNG, JPEG, and WebP signature check before sharp. `limitInputPixels` is `8192 * 8192`.
- sniff.ts: `sniffFile(kind, filename, head, size = head.length)`. Binary STL needs `size === 84 + 50 * triangleCount`. validate-upload passes `buf.length`.
- validate.ts: `new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)`.
- Thumbnail media: after a media row turns ready with role `thumbnail`, validate-upload sets `model.thumbnailMediaId` with an `isNull` guard.
- createUpload: an open row (pending or rejected) is deleted and a new row with a fresh id replaces it. Storage room ignores the deleted row. The old staging object stays for cleanup.

### Spec deviations
- Edits outside the phase Files list, all named by the debt list or approved through `refract ask`: `src/server/storage/s3.ts`, `src/worker/jobs/validate-upload.ts`, `src/worker/jobs/cleanup.ts`, `src/worker/images.ts`, `src/worker/files/sniff.ts`, `src/worker/glb/validate.ts`, `src/server/services/files.ts`, `src/server/queue/boss.ts`, `src/worker/index.ts`.
- Tests changed because createUpload no longer reuses the row id: `tests/integration/files.test.ts` (2 tests), `tests/integration/worker-validate.test.ts` (key-change test now edits the key directly). New tests added to `tests/unit/sniff.test.ts`, `tests/unit/images.test.ts`, `tests/unit/glb-validate.test.ts`, `tests/integration/worker-validate.test.ts`.
- `render-thumbnail.ts` still calls `getBuffer(key)` without a cap. It was not on the debt list.

### Tradeoffs accepted
- The old staging object of a replaced upload stays until cleanup runs after 24 hours.

### Assumptions
- `Range` works on the S3 API of SeaweedFS. The getBuffer integration test passes against it.

### Follow-ups for human
- `render-thumbnail.ts` loads the GLB without a byte cap. Pass `MAX_GLB_BYTES` in a later phase.

### Test evidence
- RED -> GREEN:
  - RED (HEAD versions of s3.ts, validate-upload.ts, cleanup.ts, images.ts, sniff.ts, files.ts restored temporarily, tests kept): `pnpm vitest run --project unit tests/unit/sniff.test.ts tests/unit/images.test.ts` -> `Tests  2 failed | 14 passed (16)` (STL length, pixel limit).
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm vitest run --project integration tests/integration/files.test.ts tests/integration/worker-validate.test.ts -t "phase 6 debt|replaces the open row|separate pending row"` -> `Tests  6 failed | 33 skipped (39)`, for example `promise resolved "Buffer[ 1, 1, ... ]" instead of rejecting`, `expected 'pending' to be 'rejected'`, `expected null to be '<mediaId>'`.
  - GREEN (fixed files restored): `pnpm test` -> `Test Files  11 passed (11)`, `Tests  83 passed (83)`; `PLAYWRIGHT_BROWSERS_PATH=0 pnpm vitest run --project integration tests/integration/files.test.ts tests/integration/worker-validate.test.ts` -> `Tests  39 passed (39)`.
- The fixes came before their tests in this batch. The RED run above reverts the source files to `HEAD` and keeps the new tests. Two new checks passed before the fix and are characterization only: the GIF and TIFF rejection (sharp already rejected them) and the offset-buffer GLB test (the old copy was also correct).
- Root cause (bugfix only): each debt item is a defect in Phase 5 code. The cause is named in the item text: no read cap, no retry for transient errors, a rejected row that kept counting against the cap, a wide format and pixel allowance, an unchecked STL length, a buffer copy, a missing thumbnail link, and a reused file id.
