<!-- refract-shared-version: 4.1.13 -->

# Phase 5 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- `scripts/make-fixtures.ts` builds every fixture. `cube.glb` is a 20 mm box and `chair.glb` is a union of one seat, one back, and 4 legs. Both come from `sculta eval --strict --out`.
- `gltf-transform` drops a texture `uri` when the texture has no image data, so the first `external-uri.glb` had no `uri`. The script now adds the `uri` `https://example.invalid/outside.png` to the JSON chunk of the written file.
- `evil.svg` has a `title` element so that `biome check` passes. The `script` element stays.

### Spec deviations
- none

### Tradeoffs accepted
- The `external-uri.glb` JSON patch is about 15 lines in the script. The alternative is a hand-written GLB.

### Assumptions
- The README records `invariants.tris` from `sculta inspect --json --unit mm` as the triangle count: 12 for `cube.glb`, 86 for `chair.glb`.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: the fixtures have no test of their own. The Task 2 tests consume them. The first run of `tests/unit/glb-validate.test.ts` against the first `external-uri.glb` failed on `expect(result.report.reasons.join(" ")).toMatch(/external uri/i)`, because the file had no `uri`. This showed the fixture bug.
  - GREEN: `pnpm tsx scripts/make-fixtures.ts` then the Task 2 command -> `Test Files 4 passed (4)`, `Tests 21 passed (21)`.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `validateGlb` checks magic, version, declared length, and JSON chunk first. It then rejects any buffer or image `uri` that is not a `data:` uri. It then runs `gltf-validator` with an `externalResourceFunction` that rejects. It then applies the vertex and texture limits. The texture size comes from `ImageUtils.getSize` in `@gltf-transform/core` on images in buffer views.
- The vertex count is `totalVertexCount` of the validator. For `cube.glb` it is 24, because the flat shading splits vertices. `glbStats` counts `POSITION` accessor elements the same way.
- `glbStats` returns the bounds in glTF units (meters) after node transforms. The `chair.glb` height is on the y axis, because sculta is Z-up and glTF is Y-up.
- `gltf-validator` has no type declarations. `validate.ts` loads it with `createRequire` and a local type.
- `glbStats` uses `NodeIO` without extensions. A GLB that requires an extension, such as Draco, makes `glbStats` throw. `validate-upload` then rejects the file with a `Processing failed` reason.
- `sniffFile` accepts an STL by its header: `solid` plus text for ASCII, or at least 84 bytes for binary. The 84 byte limit is the 80 byte header plus the 4 byte count.
- `reencodeImage` rejects SVG by a text prefix check and by sharp format check. It applies `rotate()` before it strips metadata, so the orientation stays right.

### Spec deviations
- none

### Tradeoffs accepted
- Draco and meshopt GLB files end `rejected`. See Follow-ups.

### Assumptions
- A `data:` uri in a GLB buffer or image is not external.

### Follow-ups for human
- Decide whether to accept GLB files with required extensions. This needs `@gltf-transform/extensions`, which the plan does not pin.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project unit tests/unit/glb-validate.test.ts tests/unit/glb-stats.test.ts tests/unit/sniff.test.ts tests/unit/images.test.ts` against inert stubs -> `17 failed | 4 passed (21)`. Example: `AssertionError: expected +0 to be 12` in `glb-stats.test.ts`, and `expected true to be false` in `glb-validate.test.ts`.
  - GREEN: same command after the implementation -> `Test Files 4 passed (4)`, `Tests 21 passed (21)`.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `validateUpload(deps, payload)` is exported for direct tests. `startWorker` registers it. A `WorkerDeps` shape is `{ db, storage, enqueue }`.
- Every failure path sets a status. A `Rejection` or an unexpected error sets the file or media row `rejected` with a report. An unexpected error is also logged. A GLB failure sets the model `failed` only when no ready GLB exists.
- A stale job (row missing, not pending, or key not under `staging/`) returns without change. A row that a new upload took (guarded update returns no row, or `promoteValidatedFile` throws `conflict`) also returns, because the new upload has its own job.
- Order for a valid file: guarded update of `sha256`, `size_bytes`, and `validation_report` (row stays pending), `put` to the final key, `promoteValidatedFile(db, id, stagingKey)`, update of `storage_key`, then remove of staging and of the replaced object. A replaced object with the same key as the final key is not removed.
- `model.stats` holds both spellings: `vertices` and `triangles` from the plan, and `vertexCount` and `triangleCount` from the `ModelStats` type in `schema.ts`. The plan says `stats.triangles`. Later code reads the typed `vertexCount`.
- The staged object size is checked with `head` against the declared size and the kind cap before `getBuffer`. This resolves the Phase 4 debt item on the staging size.
- `cleanupStaging` skips a staging key that a ready row still uses. This protects the object if the post-promote key update fails.
- `purgeDeleted` removes the objects of each row, then the model row. A failure for one model is logged, the other models go on, and the job throws at the end so that pg-boss records the failure.
- `startWorker` creates each queue with the same policy as `enqueue`. It copies the keyed queue list from `boss.ts`, because the first `createQueue` call fixes the policy. It schedules `cleanup-staging` at `0 * * * *` and `purge-deleted` at `0 3 * * *`.
- `embed-model` is a registered stub for Phase 6.

Phase 4 debt:
- `promoteValidatedFile` now takes `expectedStorageKey`. After the lock it updates only `WHERE status = pending AND storage_key = expected`. It throws `conflict` otherwise, and the transaction rolls back.
- `completeUpload` keeps the model status when a ready GLB exists.
- The worker re-checks the staged object size before validation.

### Spec deviations
- `expectedStorageKey` is optional in `promoteValidatedFile`. `tests/integration/files.test.ts` calls it with 2 arguments, and the Files list does not allow edits to that file. The worker always passes the key.

### Tradeoffs accepted
- A replacement GLB writes the final key before it promotes. If a new upload takes the row in between, the old ready object holds the new bytes while its row keeps the old hash. The window is one `put` call. Writing after the promote would leave a ready row without an object at its key.

### Assumptions
- The staging filename in the storage key keeps the extension that `createUpload` checked.

### Follow-ups for human
- Make `expectedStorageKey` required when `tests/integration/files.test.ts` can change.
- Make `boss.ts` export `KEYED_QUEUES` so that `startWorker` does not copy it.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/worker-validate.test.ts` with inert `validateUpload`, `cleanupStaging`, `purgeDeleted`, and `startWorker` stubs, and with the `files.ts` debt change reverted -> `13 failed | 1 passed (14)`. Examples: `expected 'pending' to be 'ready'`, `expected null to be 'conflict'`, `expected { size: 3 } to be null`.
  - GREEN: `pnpm vitest run --project integration tests/integration/worker-validate.test.ts tests/integration/thumbnail.test.ts` -> `Test Files 2 passed (2)`, `Tests 16 passed (16)`. Regression: `pnpm vitest run --project integration tests/integration/files.test.ts` -> `20 passed (20)`.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `renderThumbnail(glb, observe?)` has one optional extra argument for tests. It reports each request and the decision.
- The page loads from the virtual origin `http://model-viewer.local`. A context route serves 3 in-memory entries: the page, `model-viewer.min.js` from `node_modules`, and the GLB. It aborts every other request. The test with `external-uri.glb` shows that the request to `example.invalid` is aborted.
- The viewer uses `environment-image="neutral"`, a `#e9e9ec` background, and auto camera framing. It hides the default progress bar, because the bar showed as a gray line in the first render.
- A 30 second limit applies to navigation, the load wait, and the screenshot. The browser closes in `finally`.
- `renderThumbnailJob` skips a model that has a thumbnail or no ready GLB. It stores `media/<modelId>/<mediaId>.webp` and a `model_media` row with role `thumbnail` and status `ready`. It sets `thumbnail_media_id` only when the column is still null. On any failure it logs the error and leaves the thumbnail empty.
- Chromium runs with `--use-angle=swiftshader` and `--enable-unsafe-swiftshader`, so WebGL works without a GPU.

### Spec deviations
- none

### Tradeoffs accepted
- A GLB that needs Draco or KTX2 decoders from a CDN fails to render, because the CDN requests are aborted. The job then leaves the thumbnail empty.

### Assumptions
- The runtime image sets `PLAYWRIGHT_BROWSERS_PATH` and installs Chromium. Dockerfile changes are outside this phase.

### Follow-ups for human
- Add Chromium and its system libraries to the worker image. The sandbox may need `--no-sandbox` for a non-root user in Docker.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/thumbnail.test.ts` with a stub that returns an empty buffer -> `2 failed (2)`, `AssertionError: expected 0 to be greater than 0`.
  - GREEN: `pnpm vitest run --project integration tests/integration/worker-validate.test.ts tests/integration/thumbnail.test.ts` -> `Test Files 2 passed (2)`, `Tests 16 passed (16)`. The render of `chair.glb` was checked by eye.
- Root cause (bugfix only): none

## Final checks
- `pnpm vitest run --project unit tests/unit/glb-validate.test.ts tests/unit/glb-stats.test.ts tests/unit/sniff.test.ts tests/unit/images.test.ts` -> `Test Files 4 passed (4)`, `Tests 21 passed (21)`.
- `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/worker-validate.test.ts tests/integration/thumbnail.test.ts` -> `Test Files 2 passed (2)`, `Tests 16 passed (16)`.
- Also run: `pnpm biome check src/worker tests scripts` -> no errors, no warnings. `pnpm typecheck` -> no errors.

## Fix 1

### Decisions made
- The final key of a validated file is `models/<modelId>/<fileId>.<ext>`, with the id of the row that is promoted. A replacement no longer shares a key with the ready object.
- After a successful promotion, `validateUpload` removes the replaced object. The key always differs now, so the equality check is gone.
- If `put` or `promoteValidatedFile` fails, `validateUpload` removes the new final object before it handles the error. The old ready object is never written.
- `cleanup.ts` needed no change. It matches keys through rows, not through a key pattern.

### Spec deviations
- The plan text names the key `models/<modelId>/<kind>.<ext>`. The Coordinator ruling replaces it with the file id.

### Tradeoffs accepted
- A failed `removeQuietly` of the new final object after a failed promotion leaves an unreferenced object under `models/`. The error is logged.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm vitest run --project integration tests/integration/worker-validate.test.ts -t "validate-upload"` before the code change -> `4 failed`. The new test "leaves the old ready object unchanged when promotion fails" failed with `AssertionError: expected false to be true`, because the old object held the new bytes. The key assertions failed with `expected 'models/<modelId>/<fileId>.glb' to be 'models/<modelId>/glb.glb'`.
  - GREEN: `pnpm test:integration` after the change -> `Test Files 13 passed (13)`, `Tests 131 passed (131)`. The test "replaces the ready GLB with a valid one" now checks that the old object is gone.
- Root cause (bugfix only): `destination` was `models/<modelId>/<kind>.<ext>`, the key of the current ready row. `storage.put` overwrote the old object before `promoteValidatedFile` ran. The reproduction is the new failing-promotion test.

### Fresh checks
- `pnpm lint` -> no errors. `pnpm typecheck` -> no errors. `pnpm test` -> `9 files, 60 tests passed`. `docker compose -f compose.test.yaml up -d --wait && pnpm test:integration` -> `13 files, 131 tests passed`.
