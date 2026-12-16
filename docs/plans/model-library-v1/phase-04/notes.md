<!-- refract-shared-version: 4.1.13 -->

# Phase 4 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- `src/server/storage/s3.ts` uses two S3 clients with path-style addressing. One uses `S3_ENDPOINT` for calls. One uses `S3_PUBLIC_ENDPOINT` for presigned URLs.
- Both clients set `requestChecksumCalculation` and `responseChecksumValidation` to `WHEN_REQUIRED`. The SDK default put a CRC32 of the empty body in the presigned PUT URL.
- The bucket is created on first use and the promise is cached. A failure clears the cache.
- `enqueue` in `boss.ts` calls `createQueue` once per queue name before `send`, because pg-boss 12 needs the queue to exist.
- pnpm added two `allowBuilds` placeholders (`@prisma/client`, `better-sqlite3`) that break the install. They are set to `false` in `pnpm-workspace.yaml`.
- The storage adapter has no own test file in the allowed paths. Its test is the `storage adapter` block in `tests/integration/files.test.ts`.

### Spec deviations
- none

### Tradeoffs accepted
- The `Content-Type` header is not a signed header in the presigned PUT URL. The returned `headers` object is advice for the client.

### Assumptions
- Versions: `pg-boss` 12.42.1, `@aws-sdk/client-s3` 3.1191.0, `@aws-sdk/s3-request-presigner` 3.1191.0. `pnpm install` accepted them.

### Follow-ups for human
- `pnpm-workspace.yaml` is outside the Files list. The edit is needed for the pinned packages (two `minimumReleaseAgeExclude` entries and two `allowBuilds` entries).

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/files.test.ts` (adapter block, before the checksum fix) -> `AssertionError: expected 400 to be 200`. The server answered `BadDigest: The Content-Md5 you specified did not match what we received.`
  - GREEN: `pnpm vitest run --project integration tests/integration/files.test.ts` -> 14 passed (14), including `round-trips objects through presigned URLs and plain calls`.
- Root cause (bugfix only): the presigned URL held `x-amz-checksum-crc32=AAAAAA==`, the CRC32 of an empty body. SeaweedFS compared it to the real body. Fixed with `WHEN_REQUIRED`.

## Task 2

### Decisions made
- `getModel` and `listModels` call `getStorage()` for presigned image URLs, because their signatures have no storage argument.
- `notes` is part of `ModelDetail` for every viewer, because DESIGN.md shows Notes on the public detail page. `notes` never enters an enqueued payload.
- Slug is set at creation and stays stable when the title changes.
- `listModels` always excludes deleted models, also for the owner. An owner (or an admin) who filters by that owner id also sees draft, processing, failed, hidden, and unlisted models.
- `category` filter is a category slug. A merged slug resolves to its target. `tag` filter is normalized with `toSlug`.
- Cursors are base64url JSON of the sort value and the id. The `newest` sort value is a microsecond timestamp text from Postgres, so no row is lost to millisecond rounding.
- `updateModel` and `deleteModel` return `forbidden` for an existing non-deleted model that the actor does not own, also for a draft. A deleted or missing model is `not_found`.
- `setModelHidden` is admin only. Unhide sets `ready` when a ready GLB exists, otherwise `draft`.
- `embed-model` is queued only when title, description, prompt, or the normalized tag set differs from the stored value.
- Read-only actors get `forbidden` on every write through `assertCanWrite`.
- Debt fixed: `tags.ts` locks the model row with `for("update")`. `categories.ts` rejects names over 80 characters. `client.ts` exports `Tx`, `audit` accepts `Db | Tx`, and the cast is removed.

### Spec deviations
- none

### Tradeoffs accepted
- `createModel` is not one transaction: category, model row, and tags are separate writes. Tags are validated before the insert.
- `loadManagedModel` tells a non-owner that a draft exists (`forbidden`). Ids are random UUIDs.

### Assumptions
- The default `license` and `visibility` come from the column defaults.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project unit tests/unit/schemas.test.ts` (schemas as `z.any()`) -> 9 failed, 3 passed, for example `AssertionError: expected {} to deeply equal { sort: 'newest', limit: 24 }`.
  - GREEN: `pnpm vitest run --project unit tests/unit/schemas.test.ts` -> 12 passed (12).
  - RED: `pnpm vitest run --project integration tests/integration/models.test.ts` (inert stub of `models.ts`) -> 18 failed, for example `AssertionError: expected 'ready' to be 'draft'` and `expected null to be 'forbidden'`.
  - GREEN: `pnpm vitest run --project integration tests/integration/models.test.ts` -> 20 passed (20).
  - RED for the tags lock debt: with the `for("update")` call removed, `-t "concurrent"` failed with `duplicate key value violates unique constraint "model_tag_model_id_tag_id_pk"`. The lock was restored.
- Root cause (bugfix only): the first full run had `not_found` instead of `forbidden` for a draft model. `loadManagedModel` used the viewer rule. It now reads the row directly. A tag-only update threw `No values to set`. `updatedAt` is now always set.
- Order note: the implementation of `models.ts` was drafted before its test. The RED run used an inert stub of `models.ts`. The real file was restored for GREEN.

## Task 3

### Decisions made
- `uploadId` is the `model_file.id` or the `model_media.id`. Phase 5 reads the row by this id.
- The unique index on `(model_id, kind)` allows one row per kind. A second upload of one kind reuses the row: new staging key, new size, status `pending`, `sha256` and report cleared. The row id stays the same.
- The daily cap counts `upload.create` rows in `audit_log` in the last 24 hours, because the file and media tables hold no timestamp. The error is `rate_limited`.
- The per-user storage cap sums `model_file.size_bytes` of the models that the actor owns. A replaced file is not counted twice. The error is `payload_too_large`.
- Upload filenames pass `safeFilename` (one segment, `[A-Za-z0-9._-]`, no dot runs, 100 characters). The extension must match the kind. Images must be PNG, JPEG, or WebP.
- `completeUpload` rejects an object above the declared size or the cap: it removes the object, sets the row `rejected`, and throws `payload_too_large`. It stores the real size on file rows. It sets the model `processing` for a GLB unless the model is `hidden`.
- The job uses `singletonKey` equal to the upload id.
- Rows are locked with a `for("update")` on the model row during `createUpload`.

### Spec deviations
- Media uploads have no declared size column. For media, `completeUpload` checks only `MAX_IMAGE_BYTES`. Media bytes are not part of the storage cap.

### Tradeoffs accepted
- During a replacement, the row is `pending`, so downloads of that kind stop until validation. The old object stays under `models/` until Phase 5 overwrites it at the deterministic key.

### Assumptions
- A missing object at `completeUpload` is `invalid_input`.
- An admin uploading to another user's model counts against the admin.

### Follow-ups for human
- Decide whether `model_file` and `model_media` need a `created_at` and `model_media` a `size_bytes` column. A later phase could then replace the audit-log count and count media bytes.
- Phase 5 should remove the old `models/` object when a replacement is rejected.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/files.test.ts` (inert stub of `files.ts`) -> 14 failed, for example `expected '../../etc/passwd' to be 'passwd'` and `expected null to be 'payload_too_large'`.
  - GREEN: `pnpm vitest run --project integration tests/integration/files.test.ts` -> 14 passed (14).
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `createDownload` takes `Actor | null`, so the `unauthorized` case type-checks.
- Order: actor check, `checkRateLimit("download")`, model visibility, ready file, presign, then one transaction for `download_event` and `download_count + 1`.
- The filename is `<model slug>.<kind>`. The presigned GET sets `Content-Disposition: attachment`.

### Spec deviations
- none

### Tradeoffs accepted
- The `download_count` update also moves `model.updated_at` through the Drizzle `$onUpdate` hook.

### Assumptions
- Read-only keys may download.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/downloads.test.ts` (inert stub of `downloads.ts`) -> 5 failed, for example `expected null to be 'unauthorized'` and `expected '' to be 'reindeer-f06b7b7a.glb'`.
  - GREEN: `pnpm vitest run --project integration tests/integration/downloads.test.ts` -> 5 passed (5).
- Root cause (bugfix only): none

## Validation fix 1

### Decisions made
- Root cause: `pnpm-workspace.yaml` held single-quoted YAML strings that pnpm wrote. The Biome formatter requires double quotes. Fix: `pnpm biome format --write pnpm-workspace.yaml`. Only quote style changed.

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
  - RED: `pnpm lint` -> exit 1, `pnpm-workspace.yaml format` error (reported by the Coordinator).
  - GREEN: `pnpm lint` -> `Checked 62 files in 33ms. No fixes applied.`
- Verification Checks, each run once on the final state:
  - `pnpm install --frozen-lockfile` -> exit 0
  - `pnpm typecheck` -> exit 0
  - `pnpm test` -> 5 files, 39 tests passed
  - `docker compose -f compose.test.yaml up -d --wait` -> exit 0, both containers Healthy
  - `pnpm test:integration` -> 10 files, 102 tests passed
  - `pnpm build` -> exit 0
  - `docker compose --env-file .env.example config --quiet` -> exit 0

## Fix 1

### Decisions made
- Item 1: `model_file_model_kind_uq` is now a partial unique index on `(model_id, kind)` WHERE `status = 'ready'`. The index keeps its name. New migration `drizzle/0001_tiresome_mongu.sql`. Migration 0000 is unchanged.
- Item 1: `createUpload` reuses an open (pending or rejected) row of the same kind. Otherwise it inserts a new pending row. The ready row is not touched.
- Item 1: `promoteValidatedFile` moves `download_event` rows of the old row to the new row before it deletes the old row. Without that move, the FK cascade would delete the download history.
- Item 1: an owner or admin sees both the ready row and the pending row in `getModel`. Other viewers see ready rows only. `createDownload` is unchanged.
- Item 2: `embed-model` and `validate-upload` queues use the pg-boss policy `short`: one queued job per `singletonKey`, and an active job does not block a new one. Other queues keep `standard`, because `short` merges every keyless job into one.
- Item 3: only the owner listing their own models gets the owner view. An admin viewer gets `ready` and `hidden` public models and no draft, failed, unlisted, or deleted models. This applies to every admin list call, with or without an `owner` filter, as DESIGN.md line 229 says.
- Item 4: `model_media.size_bytes` is in the same migration. `createUpload` stores the declared size. `completeUpload` rejects an object above it and stores the real size. The storage cap sums file and media bytes and ignores `rejected` rows.

### Spec deviations
- none

### Tradeoffs accepted
- `completeUpload` of a replacement GLB still sets the model to `processing`, so the model leaves the gallery until validation ends. The Done When criterion requires `processing`.
- The `short` policy applies only to queues that `createQueue` creates. A database that already holds these queues under `standard` needs a manual queue update.

### Assumptions
- The Phase 5 worker calls `promoteValidatedFile` and deletes the returned `replacedStorageKey` object.

### Follow-ups for human
- Phase 5 should call `promoteValidatedFile`, delete the old object, and decide the model status when a replacement is rejected.
- The finding line numbers did not match the files. The fixes target the described code.

### Test evidence
- RED -> GREEN:
  - Item 2 RED: `pnpm vitest run --project integration tests/integration/queue.test.ts` -> `AssertionError: expected 2 to be 1` for `embed-model` and for `validate-upload`. GREEN: same command -> 3 passed (3).
  - Item 3 RED: `pnpm vitest run --project integration tests/integration/models.test.ts` -> `AssertionError: expected [ …(4) ] to deeply equal [ …(2) ]`. GREEN: same command -> 21 passed (21).
  - Item 1 RED: `pnpm vitest run --project integration tests/integration/files.test.ts tests/integration/downloads.test.ts` (with an inert `promoteValidatedFile` stub) -> `AppError: No glb file is available`, `expected 'e66a…' not to be 'e66a…'`, and `expected { replacedStorageKey: 'stub' } to deeply equal { replacedStorageKey: null }`. Also `tests/integration/schema.test.ts` failed on the second ready row rule and the `size_bytes` column.
  - Item 4 RED: same run -> `expected null to be 'payload_too_large'`, `expected undefined to be 10`, `expected undefined to be 7`.
  - Items 1 and 4 GREEN: `pnpm vitest run --project integration tests/integration/files.test.ts tests/integration/downloads.test.ts tests/integration/schema.test.ts tests/integration/models.test.ts tests/integration/queue.test.ts` -> 5 files, 58 passed (58).
- Affected checks, each run once on the final state:
  - `pnpm lint` -> exit 0
  - `pnpm typecheck` -> exit 0
  - `pnpm test` -> 5 files, 39 passed
  - `docker compose -f compose.test.yaml up -d --wait` -> exit 0, Healthy
  - `pnpm test:integration` -> 11 files, 114 passed
  - `pnpm db:generate` -> `No schema changes, nothing to migrate`
  - `pnpm build` -> exit 0
- Root cause (bugfix only): item 1 came from the unique index on every status, which forced `createUpload` to overwrite the ready row. Item 2 came from the default `standard` queue policy, which ignores `singletonKey`. Item 3 came from `canManage` in the owner view test. Item 4 came from the missing media size column.

## Fix 2

### Decisions made
- `createTestStorage` returns an adapter on the single bucket from `S3_BUCKET`. It creates no bucket per call. The `randomBytes` import is removed.
- The adapter test now uses its own key prefix `models/adapter-<random>/`. It removes the two objects it creates. The listing assertion (`listOlderThan` with a past date returns `[]`) stays valid across runs.
- `tests/integration/downloads.test.ts` needed no change, because it calls `createTestStorage`.

### Spec deviations
- none

### Tradeoffs accepted
- Objects that other tests create stay in the shared bucket until the test container is recreated. Keys hold model and upload ids, so they do not collide.

### Assumptions
- The earlier failure came from one volume collection per bucket, as the finding states. I did not reproduce the exhaustion. I did not recreate the container to test it.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/files.test.ts` (new bucket assertion, before the fix) -> `AssertionError: expected false to be true`, 1 failed, 19 passed.
  - GREEN: after the fix, 3 runs of `pnpm test:integration` in a row -> run 1, 2, and 3 each: 11 files, 114 passed (114).
- Affected checks, each run once on the final state:
  - `docker compose -f compose.test.yaml up -d --wait` -> Healthy
  - `pnpm lint` -> `Checked 63 files in 38ms. No fixes applied.`
  - `pnpm typecheck` -> exit 0
- Root cause (bugfix only): `createTestStorage` called `createStorage` with a new random bucket name for each call. The adapter creates a missing bucket on first use. Each bucket makes a SeaweedFS volume collection, and the container with `-volume.max=0` ran out of writable volumes.
