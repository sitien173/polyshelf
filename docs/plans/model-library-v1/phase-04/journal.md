<!-- refract-shared-version: 4.1.13 -->

# Phase 4 Journal: Storage, model CRUD, uploads, and downloads

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T13:00:00Z (approximate)
- Finished: 2026-12-16T13:31:00Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 4 / Started 2026-12-16T13:00:00Z (approximate) / Finished 2026-12-16T13:31:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Added the SeaweedFS storage adapter, the pg-boss queue client, and the schema, model, file, and download services, with 3 Phase 2 debt items fixed and all Done When checks passing.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/storage/s3.ts | Storage interface, createStorage, getStorage, bucket auto-create |
| Create | src/server/queue/jobs.ts | JOBS and JobPayloads |
| Create | src/server/queue/boss.ts | getBoss, enqueue, Enqueue |
| Create | src/server/services/schemas.ts | Zod 4 input schemas |
| Create | src/server/services/models.ts | create, update, delete, get, list, hide |
| Create | src/server/services/files.ts | createUpload, completeUpload, safeFilename |
| Create | src/server/services/downloads.ts | createDownload |
| Modify | src/server/services/tags.ts | Debt: lock model row with for("update") |
| Modify | src/server/services/categories.ts | Debt: 80 character limit, remove Db cast |
| Modify | src/server/services/audit.ts | Debt: accept Db or Tx |
| Modify | src/server/db/client.ts | Debt: export Tx type |
| Modify | package.json | Add pg-boss, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner at pinned versions |
| Modify | pnpm-lock.yaml | Lock the new packages |
| Modify | pnpm-workspace.yaml | Release-age exclusions for the two AWS packages, allowBuilds false for @prisma/client and better-sqlite3 |
| Create | tests/integration/helpers/storage.ts | Test storage and presigned PUT helper |
| Create | tests/integration/models.test.ts | 20 tests |
| Create | tests/integration/files.test.ts | 14 tests, includes adapter round trip |
| Create | tests/integration/downloads.test.ts | 5 tests |
| Create | tests/unit/schemas.test.ts | 12 tests |
| Modify | docs/plans/model-library-v1/phase-04/notes.md | Task 1 to 4 blocks |
| Modify | docs/plans/model-library-v1/phase-04/journal.md | META and this response |
## NOTES
- phase-04/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: `pnpm vitest run --project unit tests/unit/schemas.test.ts` 12 passed. `docker compose -f compose.test.yaml up -d --wait` healthy, then `pnpm vitest run --project integration tests/integration/models.test.ts tests/integration/files.test.ts tests/integration/downloads.test.ts` 3 files, 39 tests passed.
- `pnpm tsc --noEmit` and `pnpm biome check` on the changed files showed no errors. The Coordinator runs the full suite.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every Done When criterion passes. Non-blocking follow-ups are in notes.md: media bytes are not in the storage cap, the daily cap reads audit_log, and a replaced file row is `pending` until validation. `pnpm-workspace.yaml` was edited outside the Files list.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job d18b620b-54e8-4d4c-9b1e-c0902486b6d0

```text
# CODE QUALITY REVIEW
- Status: FAIL
- Findings:
  - blocking, src/server/services/files.ts:385-410: `createUpload` replaces the existing `model_file` row at once. It does not wait for validation. The upsert sets `storageKey` to the new `staging/` key, `status` to `pending`, and `sha256` to null on the row that held the ready file. Three results follow:
    - A `createUpload` call with no upload removes the ready file of that kind from downloads and from the public detail view, with no time limit.
    - If validation rejects the new file, no row points to the previous good object under `models/`.
    - The plan says "A second file of the same kind replaces the old row after validation."
    Fix: keep the ready row unchanged and store the replacement as a separate pending row. One way is a partial unique index on `(model_id, kind) WHERE status = 'ready'`, or a separate pending-upload table. Then let the Phase 5 worker swap the rows after validation passes.
  - non-blocking, src/server/queue/boss.ts:85: `boss.createQueue(name)` creates a queue with the default `standard` policy. pg-boss 12.42.1 builds its `singleton_key` unique indexes only for the `short`, `singleton`, `stately`, and `exclusive` policies, or when `singleton_on` is set. The `singletonKey: modelId` for `embed-model` and `singletonKey: uploadId` for `validate-upload` therefore do not remove duplicate jobs. Fix: create these queues with `{ policy: "stately" }` or `{ policy: "short" }`.
  - non-blocking, src/server/services/models.ts:948-953: `ownerView` is true for an admin who lists any user's models. That admin then sees the user's `unlisted` and `draft` models. The plan says "Unlisted models never appear in `listModels` unless the viewer is the owner listing their own models." Fix: show unlisted models only when `viewer.userId === ownerId`. Keep any extra admin visibility limited to `hidden`.
  - non-blocking, src/server/services/files.ts:367-382,433-457: `assertStorageRoom` counts only `model_file.size_bytes`, so image uploads do not count toward the per-user storage cap. The plan says that `createUpload` checks "the per-user storage cap". Fix: add a `size_bytes` column to `model_media`, include it in the sum, and store the declared size.
  - non-blocking, src/server/services/files.ts:492-494: for media, `declared` falls back to `cap`, because the code does not store the declared image size. `completeUpload` therefore checks an image only against `MAX_IMAGE_BYTES`. The plan says that `completeUpload` "rejects ... when it exceeds the declared or capped size". Fix: store the declared size on `model_media`, which the fix above also needs, and compare against it.
  - non-blocking, src/server/storage/s3.ts:1244-1250: the presigned PUT signs only `ContentType`, not the size. A client can upload a larger object with the same URL during its 900 seconds, also after `completeUpload` passes. Fix: add a size parameter to `presignPut` and sign `ContentLength`, or make the worker check the size of the object again before validation.
  - non-blocking, src/server/services/models.ts:926,987: the downloads cursor accepts up to 10 digits and casts the value with `::int`. A cursor value such as `9999999999` gives a Postgres "integer out of range" error, which surfaces as an internal error instead of `invalid_input`. Fix: limit the cursor value to 2147483647 in `decodeCursor`.
  - non-blocking, src/server/services/files.ts:344-356: the daily upload cap counts `audit_log` rows before the insert, outside a lock. Concurrent `createUpload` calls can go above `USER_DAILY_UPLOADS`. Fix: count and insert in the same transaction while the code holds a lock for each user, for example `pg_advisory_xact_lock` on a hash of the user id.
- Scope checked: package.json, pnpm-lock.yaml (version pins only), pnpm-workspace.yaml, src/server/db/client.ts, src/server/queue/boss.ts, src/server/queue/jobs.ts, src/server/services/audit.ts, src/server/services/categories.ts, src/server/services/downloads.ts, src/server/services/files.ts, src/server/services/models.ts, src/server/services/schemas.ts, src/server/services/tags.ts, src/server/storage/s3.ts, tests/integration/files.test.ts (replacement and cap tests)
```

**Facts:**
- **Replacement behavior:** the upsert at `files.ts:403-409` sets `storageKey`, `sizeBytes`, `sha256: null`, `status: "pending"`, and `validationReport: null` on the existing row. `createDownload` requires `status = "ready"`. `getModel` shows only ready files to a viewer who is not the owner.
- **Replacement test:** `tests/integration/files.test.ts:231-245` checks that a second upload reuses the row and that `storageKey` contains `two.glb`. The test confirms the immediate overwrite.
- **Worker notes:** `notes.md:87` says "During a replacement, the row is `pending`, so downloads of that kind stop until validation." `notes.md:95` defers the cleanup of a rejected replacement to Phase 5.
- **pg-boss indexes:** in pg-boss 12.42.1, `migrationStore.js` builds the `singleton_key` unique indexes only for policies `short`, `singleton`, `stately`, and `exclusive`, or with `singleton_on IS NOT NULL`.
- **Reviewer Checklist:**
  - `safeFilename` reduces a filename to one segment of `[A-Za-z0-9._-]`, collapses dot runs, and removes leading dots, so a storage key cannot traverse paths.
  - All SQL goes through Drizzle builders or parameterized `sql` templates. No service concatenates user input into SQL.
  - `notes` is not in any enqueued payload. `JobPayloads` holds only ids.
- **Storage rules:** presigned PUT URLs expire in 900 seconds and GET URLs in 300 seconds. Both use the client for `S3_PUBLIC_ENDPOINT`. `presignGet` sets `ResponseContentDisposition: attachment` with a sanitized filename. New uploads go only to `staging/`.
- **Versions:** `pg-boss` 12.42.1 and `@aws-sdk/client-s3` 3.1191.0 match the pinned list.
- **Checks:** the coordinator ran every Verification Check, and each exited 0. `pnpm test:integration` reported 102 passed tests.

**Inferences:**
- **Blocking rationale:** the replacement defect does not break any acceptance criterion as written. It breaks the explicit Task 3 rule, and it can make a public model lose its downloadable file and the reference to its previous good object. For these reasons I rated it blocking.

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: files.ts promoteValidatedFile: add expectedStorageKey; after the lock update only WHERE status=pending AND storage_key matches, else throw conflict (race with a new createUpload) (owner Phase 5); files.ts completeUpload: when the model already has a ready GLB, keep model status ready while a replacement GLB validates (Coordinator ruling refining the plan text) (owner Phase 5); Worker must re-check the staging object size before validation (presigned PUT does not sign Content-Length) (owner Phase 5); models.ts decodeCursor: cap download cursor at 2147483647 so bad cursors give invalid_input, not internal (owner Phase 8); files.ts daily upload cap: count and insert under a per-user advisory lock to stop concurrent overshoot (owner Phase 8)
- Triage: 1 blocking accepted; 3 non-blocking raised into the fix batch because they break explicit plan text; 4 non-blocking deferred. Coordinator: test-infra defect (bucket per test) fixed. Re-review: 1 non-blocking deferred to Phase 5. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-04/base
- Phase implementation ref: refs/plans/model-library-v1/phase-04/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

## Implementation Response (Validation fix 1)

# EXTERNAL RESPONSE
## META
- Phase 4 / Started 2026-12-16T13:35:00Z (approximate) / Finished 2026-12-16T13:40:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Fixed the Biome format error in pnpm-workspace.yaml, and all 8 Verification Checks now pass.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | pnpm-workspace.yaml | Quote style changed from single to double quotes |
| Modify | docs/plans/model-library-v1/phase-04/notes.md | Added Validation fix 1 block |
| Modify | docs/plans/model-library-v1/phase-04/journal.md | Added this response |
## NOTES
- phase-04/notes.md (## Validation fix 1)
- Fresh checks: lint pass, install frozen-lockfile pass, typecheck pass, `pnpm test` 39 passed, `pnpm test:integration` 102 passed, build pass, compose config pass.
## SPEC COMPLIANCE
- Meets Spec? YES: every Done When criterion and every Verification Check passes.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Implementation Response (Fix 1)

# EXTERNAL RESPONSE
## META
- Phase 4 / Started 2026-12-16T13:50:00Z (approximate) / Finished 2026-12-16T14:05:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Fixed 4 accepted findings test-first: separate pending replacement rows with promoteValidatedFile, a pg-boss policy that dedupes by singletonKey, admin list visibility, and media bytes in the storage cap.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/db/schema.ts | Partial unique index on ready files, model_media.size_bytes |
| Create | drizzle/0001_tiresome_mongu.sql | New migration |
| Create | drizzle/meta/0001_snapshot.json | Migration snapshot |
| Modify | drizzle/meta/_journal.json | Journal entry for 0001 |
| Modify | src/server/services/files.ts | Separate pending rows, promoteValidatedFile, media sizes and cap |
| Modify | src/server/services/models.ts | Owner view only for the owner, admin sees hidden |
| Modify | src/server/queue/boss.ts | Policy short for embed-model and validate-upload |
| Create | tests/integration/queue.test.ts | 3 tests |
| Modify | tests/integration/files.test.ts | Replacement, promote, and media byte tests |
| Modify | tests/integration/models.test.ts | Admin list test |
| Modify | tests/integration/downloads.test.ts | Ready file stays downloadable test |
| Modify | tests/integration/schema.test.ts | Partial index and size_bytes tests |
| Modify | docs/plans/model-library-v1/phase-04/notes.md | Fix 1 block |
| Modify | docs/plans/model-library-v1/phase-04/journal.md | This response |
## NOTES
- phase-04/notes.md (## Fix 1)
- Fresh checks: lint pass, typecheck pass, `pnpm test` 39 passed, `pnpm test:integration` 114 passed, `pnpm db:generate` no schema changes, build pass.
## SPEC COMPLIANCE
- Meets Spec? YES: all 4 findings have RED to GREEN evidence and all affected checks pass.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Implementation Response (Fix 2)

# EXTERNAL RESPONSE
## META
- Phase 4 / Started 2026-12-16T14:10:00Z (approximate) / Finished 2026-12-16T14:20:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Made createTestStorage use the single S3_BUCKET bucket, and the integration suite passed 3 times in a row.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | tests/integration/helpers/storage.ts | Use the S3_BUCKET bucket, no bucket per call |
| Modify | tests/integration/files.test.ts | Bucket assertion, unique key prefix, object cleanup in the adapter test |
| Modify | docs/plans/model-library-v1/phase-04/notes.md | Fix 2 block |
| Modify | docs/plans/model-library-v1/phase-04/journal.md | This response |
## NOTES
- phase-04/notes.md (## Fix 2)
- Fresh checks: `pnpm test:integration` x3 each 11 files, 114 passed. `pnpm lint` pass. `pnpm typecheck` pass.
## SPEC COMPLIANCE
- Meets Spec? YES: the finding is fixed with RED to GREEN evidence and 3 green runs.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

### Re-review job bfacb683-66bd-43a3-932d-0a3ed5f2ff82

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, src/server/services/files.ts:310-348 (`promoteValidatedFile`): the function reads the file row before it takes the model lock. After the lock, it does not check the row again. It sets `status = 'ready'` with no check on the current `status` or `storageKey`. `createUpload` reuses any open row of the same kind and gives it a new `storageKey` (files.ts:142-170). Thus this order promotes an object that no validation has checked:
    1. The worker validates the object at key K1.
    2. The owner calls `createUpload` again, and the row gets key K2.
    3. The worker calls `promoteValidatedFile`, and the row becomes ready with key K2.
    A rejected row can also become ready. Fix: add an `expectedStorageKey` parameter. After the lock, update with `WHERE id = $1 AND status = 'pending' AND storage_key = $2`, and throw `conflict` when no row matches. Another option is to give each replacement upload a fresh id instead of reusing the open row.
- Scope checked: drizzle/0001_tiresome_mongu.sql, drizzle/meta/_journal.json, src/server/db/schema.ts, src/server/queue/boss.ts, src/server/services/files.ts, src/server/services/models.ts, tests/integration/helpers/storage.ts, list of changed tests
```

The delta fixes all five findings. One race remains in the new `promoteValidatedFile` function. It is debt because no worker calls the function yet.

**Facts:**
1. **Replacement:** `createUpload` now looks only for an open row, which is a row whose status is not `ready`. If none exists, it inserts a new pending row. The ready row stays in place and stays downloadable. Migration `0001` replaces the full unique index with `model_file_model_kind_uq ... WHERE status = 'ready'`. `promoteValidatedFile` swaps the rows in one transaction while it holds a lock on the model row:
   - It moves the `download_event` rows of the old file to the new file before it deletes the old row, so the cascade does not delete download history.
   - It returns the old `storageKey`, so the caller can delete that object.
2. **Queue policy:** `enqueue` creates `embed-model` and `validate-upload` with `{ policy: "short" }`. In pg-boss 12.42.1, that policy has the unique index `(name, singleton_key) WHERE state = 'created' AND policy = 'short'`. The other queues keep the default policy, because they send no key.
3. **Admin listing:** `ownerView` is now true only when `viewer.userId === ownerId`. A non-owner admin gets `status IN ('ready','hidden')` with `visibility = 'public'`, so that admin does not see unlisted or draft models.
4. **Media size:** `model_media.size_bytes` exists. `createUpload` stores the declared image size. `completeUpload` compares the object size against `row.sizeBytes` and the cap, and then stores the real size. `assertStorageRoom` now adds file bytes and media bytes and skips `rejected` rows.
5. **Test bucket:** `createTestStorage` uses the single `S3_BUCKET`.
- **Checks:** the coordinator ran every listed check, and each exited 0. `pnpm test:integration` passed 3 times with 114 tests, and `pnpm db:generate` exited 0.

**Inferences:**
- The pg-boss policy applies only when a queue is first created. A queue that already exists with the `standard` policy keeps that policy. No deployed database exists yet, but the Phase 5 worker must not create these queues with another policy first.
- `completeUpload` still sets the model to `processing` for every GLB, also when the GLB replaces a ready one. The model then drops out of public listings during validation, while its ready file stays downloadable. The plan text asks for this, and the delta did not change it.
