<!-- refract-shared-version: 4.1.13 -->

# Phase 5 Journal: Worker, file validation, mesh stats, images, thumbnails, and cleanup

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T20:43:00+07:00
- Finished: 2026-12-16T20:58:00+07:00

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 5 / Started 2026-12-16T20:43:00+07:00 / Finished 2026-12-16T20:58:00+07:00 / Plan dir docs/plans/model-library-v1
## SUMMARY
The worker now validates uploads, stores stats and WebP images, renders thumbnails in headless Chromium, and cleans up staging objects and deleted models, and the 3 Phase 4 debt items are fixed.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | package.json | Add `@gltf-transform/core`, `gltf-validator`, `sharp`, `@google/model-viewer` at pinned versions |
| Modify | pnpm-lock.yaml | Lock file update |
| Modify | src/server/services/files.ts | Phase 4 debt: `expectedStorageKey` guard in `promoteValidatedFile`, ready model stays ready in `completeUpload` |
| Create | src/worker/index.ts | `startWorker`, handler registration, schedules, process entry |
| Create | src/worker/jobs/validate-upload.ts | Validate, promote, stats, enqueue |
| Create | src/worker/jobs/render-thumbnail.ts | Thumbnail job |
| Create | src/worker/jobs/cleanup.ts | `cleanupStaging`, `purgeDeleted` |
| Create | src/worker/jobs/embed-model.ts | Stub for Phase 6 |
| Create | src/worker/glb/validate.ts | `validateGlb` |
| Create | src/worker/glb/stats.ts | `glbStats` |
| Create | src/worker/files/sniff.ts | `sniffFile` |
| Create | src/worker/images.ts | `reencodeImage` |
| Create | src/worker/render/thumbnail.ts | `renderThumbnail` |
| Create | src/worker/render/viewer.html | Viewer page |
| Create | scripts/make-fixtures.ts | Fixture generator |
| Create | tests/fixtures/README.md | Fixture list with triangle counts |
| Create | tests/fixtures/cube.glb | Fixture |
| Create | tests/fixtures/chair.glb | Fixture |
| Create | tests/fixtures/external-uri.glb | Fixture |
| Create | tests/fixtures/not-a-glb.glb | Fixture |
| Create | tests/fixtures/reference.png | Fixture |
| Create | tests/fixtures/evil.svg | Fixture |
| Create | tests/unit/glb-validate.test.ts | Unit tests |
| Create | tests/unit/glb-stats.test.ts | Unit tests |
| Create | tests/unit/sniff.test.ts | Unit tests |
| Create | tests/unit/images.test.ts | Unit tests |
| Create | tests/integration/worker-validate.test.ts | Integration tests |
| Create | tests/integration/thumbnail.test.ts | Integration tests |
| Modify | docs/plans/model-library-v1/phase-05/notes.md | Task 1 to 4 blocks and final checks |
| Modify | docs/plans/model-library-v1/phase-05/journal.md | META and this response |
## NOTES
- phase-05/notes.md  (## Task 1, ## Task 2, ## Task 3, ## Task 4, ## Final checks)
- Fresh checks: unit command 21 passed (4 files). Integration command 16 passed (2 files). `files.test.ts` regression 20 passed. `biome check` and `typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every Done When item passes. Non-blocking debt is in notes.md: `expectedStorageKey` is optional because `files.test.ts` is outside the Files list, Draco and KTX2 GLB files are rejected or render without a thumbnail, and `startWorker` copies `KEYED_QUEUES` from `boss.ts`.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


### Fix 1 Response

# EXTERNAL RESPONSE
## META
- Phase 5 FIX 1 / Started 2026-12-16T21:05:00+07:00 / Finished 2026-12-16T21:12:00+07:00 / Plan dir docs/plans/model-library-v1
## SUMMARY
The final key of a validated file is now `models/<modelId>/<fileId>.<ext>`, so a replacement never overwrites the ready object, and a failed promotion removes the new object.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/worker/jobs/validate-upload.ts | Key with file id, remove replaced object after promotion, remove new object after a failed promotion |
| Modify | tests/integration/worker-validate.test.ts | New failing-promotion test, key expectations, old object removal check |
| Modify | docs/plans/model-library-v1/phase-05/notes.md | `## Fix 1` block |
| Modify | docs/plans/model-library-v1/phase-05/journal.md | This response |
## NOTES
- phase-05/notes.md  (## Fix 1)
- Fresh checks: lint clean, typecheck clean, `pnpm test` 60 passed, `pnpm test:integration` 131 passed.
## SPEC COMPLIANCE
- Meets Spec? YES
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job 67e26ed2-3a37-4b6a-8e63-8e6c3dce1eb0

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, plan conflict, src/worker/jobs/validate-upload.ts:993,1018-1023: the job writes the validated bytes to the fixed key `models/<modelId>/<kind>.<ext>` before `promoteValidatedFile`. For a replacement, that key is also the key of the current ready row. If promotion then fails with `conflict` or another error, the old ready row serves the new bytes while its `sha256` and `size_bytes` still describe the old bytes. The same mismatch exists in the short window between the put and the promotion. The plan says to "move a valid object to `models/<modelId>/<kind>.<ext>`". Fix: put the object under a key that includes the file id, such as `models/<modelId>/<fileId>.<ext>`. Another option is to write the fixed key only after promotion succeeds, as the code already does for the `storageKey` update.
  - non-blocking, src/worker/jobs/validate-upload.ts:876-895 and src/worker/jobs/render-thumbnail.ts:793-797: `loadStaged` checks the object head and then calls `getBuffer`, which reads the whole object. A presigned PUT stays valid for 900 seconds, so the uploader can replace the object between the two calls. The worker then loads more than the cap into memory before the `buf.length` check. The Reviewer Checklist says "Validation reads at most the capped size into memory." Fix: add a `maxBytes` parameter to `getBuffer`, send `Range: bytes=0-<cap>`, and reject when the response reports a larger total size.
  - non-blocking, plan conflict, src/worker/jobs/render-thumbnail.ts:826-828: the handler catches every error, logs it, and sets no status. The Reviewer Checklist says "No job handler swallows an error without setting a rejected or failed status", but Task 4 says "On failure, log the error and leave the thumbnail empty". Fix: keep the behavior as Task 4 says and record the ruling. Optionally, store the failure reason so that an admin can see it.
  - non-blocking, src/worker/jobs/validate-upload.ts:957-989: any unexpected error marks the file `rejected` for good and deletes the staging object. This includes a short S3 or network outage. The user must then upload the file again. Fix: rethrow errors that are not a `Rejection` and use the pg-boss retries. Mark the file `rejected` only after the last retry.
  - non-blocking, src/worker/jobs/cleanup.ts:684-696: `cleanupStaging` deletes staging objects of abandoned uploads but leaves their `pending` rows. `assertStorageRoom` counts pending rows, so an abandoned upload keeps using the user's storage cap. Fix: in the same job, set to `rejected` each pending `model_file` and `model_media` row whose staging object was removed.
  - non-blocking, src/worker/images.ts:563-571: the SVG check looks only for a leading `<svg` or `<?xml`. An SVG that starts with a BOM, a comment, or a doctype reaches `sharp().metadata()`, so librsvg parses it before the format check rejects it. `limitInputPixels: 268_435_456` also allows about 1 GB of decoded pixels from a 20 MB file. Fix: accept only the PNG, JPEG, and WebP magic bytes before you call sharp, and lower `limitInputPixels`, for example to `8192 * 8192`.
  - non-blocking, src/worker/files/sniff.ts:275-277: the code accepts every file of 84 bytes or more with the `.stl` extension as a binary STL. Fix: give `sniffFile` the full length and check that `length === 84 + 50 * head.readUInt32LE(80)`.
  - non-blocking, src/worker/glb/validate.ts:503: `new Uint8Array(buf)` copies the buffer. A 200 MB GLB then uses at least one more 200 MB copy during validation. Fix: pass `new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)`.
  - non-blocking, src/worker/jobs/validate-upload.ts:1099-1141: a media upload with `role: "thumbnail"` becomes `ready`, but the code never sets `model.thumbnailMediaId`. `render-thumbnail` then still renders its own thumbnail, so a thumbnail that the browser captured is never used. Fix: when a ready media row has role `thumbnail`, set `model.thumbnailMediaId` with the same `isNull` guard that `render-thumbnail` uses.
- Scope checked: package.json, pnpm-lock.yaml (version pins only), scripts/make-fixtures.ts, src/server/services/files.ts, src/worker/files/sniff.ts, src/worker/glb/stats.ts, src/worker/glb/validate.ts, src/worker/images.ts, src/worker/index.ts, src/worker/jobs/cleanup.ts, src/worker/jobs/embed-model.ts, src/worker/jobs/render-thumbnail.ts, src/worker/jobs/validate-upload.ts, src/worker/render/thumbnail.ts, src/worker/render/viewer.html, tests/fixtures/README.md, list of fixture and test files
```

I found no blocking defect. The nine findings are debt for later phases. Three of them are marked plan conflict.

**Facts:**
- **Chromium routing:** `context.route("**/*")` fulfills only three in-memory URLs: the page, `model-viewer.min.js`, and `model.glb`. It aborts every other request with `blockedbyclient`. The context also sets `serviceWorkers: "block"`.
- **SVG rejection:** `reencodeImage` throws on input that starts with `<svg` or `<?xml`. It also throws for any sharp format other than `png`, `jpeg`, or `webp`. Sharp strips metadata by default, and the code does not call `withMetadata`.
- **ZIP and USDZ:** `sniffFile` checks only the zip magic bytes for `zip` and `usdz`. No code unpacks these files.
- **GLB checks:** `validateGlb` checks the magic bytes, version 2, the declared length, external `uri` values in buffers and images, the gltf-validator error count, the vertex limit, and the texture limit. `externalResourceFunction` always rejects.
- **Phase 4 debt:** `promoteValidatedFile` now updates only `WHERE status = 'pending'`, and it also checks `storage_key` when the caller passes `expectedStorageKey`. The worker passes `stagingKey`. `completeUpload` keeps a model `ready` while a replacement GLB validates.
- **Queues:** `startWorker` creates every `JOBS` queue, with the `short` policy for `embed-model` and `validate-upload`. It registers a handler for each queue and schedules `cleanup-staging` at `0 * * * *` and `purge-deleted` at `0 3 * * *`.
- **Versions:** `@gltf-transform/core` 4.5.1, `gltf-validator` 2.0.0-dev.3.10, `sharp` 0.35.6, `@google/model-viewer` 4.4.0, and `playwright-core` 1.66.0 match the pinned list.
- **Fixtures:** `tests/fixtures/README.md` records 12 triangles for `cube.glb` and 86 for `chair.glb`.
- **Checks:** the coordinator ran every Verification Check, and each exited 0. This includes `docker build -t model-library:check .` and `pnpm test:integration` with 130 passed tests.

**Inferences:**
- Model-viewer loads its Draco, KTX2, and Meshopt decoders from a CDN. The routing blocks the CDN, so a GLB that uses these extensions will get no thumbnail. The plan allows this, because the plan permits only local requests.

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: storage getBuffer: add maxBytes and Range request so the worker never loads more than the cap (object can change after head) (owner Phase 6); validate-upload: rethrow non-Rejection errors so pg-boss retries transient S3/network failures; reject only after the last retry (owner Phase 6); cleanupStaging: mark pending model_file/model_media rows rejected when their abandoned staging object is removed (storage cap leak) (owner Phase 6); images.ts: allow only PNG/JPEG/WebP magic bytes before sharp; lower limitInputPixels to 8192*8192 (owner Phase 6); sniff.ts: binary STL must satisfy length === 84 + 50 * triangleCount (owner Phase 6); validate.ts: avoid copying the GLB buffer (new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)) (owner Phase 6); validate-upload: a ready media row with role thumbnail must set model.thumbnailMediaId (isNull guard) so browser-captured thumbnails are used (owner Phase 6); createUpload reuses the open row id; give each upload a fresh file id so concurrent workers cannot collide on models/<modelId>/<fileId>.<ext> (owner Phase 6); GLB files that require Draco/meshopt/KTX2 extensions are rejected (no @gltf-transform/extensions pinned) and get no thumbnail (owner user)
- Triage: 0 blocking from reviewer; 2 plan conflicts ruled (1 fixed, 1 kept per Task 4); 7 non-blocking deferred. Re-review: 1 non-blocking deferred. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-05/base
- Phase implementation ref: refs/plans/model-library-v1/phase-05/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

## Coordinator Rulings

- Plan conflict (fixed final key models/<modelId>/<kind>.<ext> can serve new bytes under the old ready row): final key becomes models/<modelId>/<fileId>.<ext>; PLAN.md updated; fixed in this phase.
- Plan conflict (render-thumbnail swallows errors vs checklist): Task 4 text wins; log and leave the thumbnail empty.

### Re-review job 0c241edc-c5d2-461f-bfa2-03ac21a97bc4

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, src/worker/jobs/validate-upload.ts:159,186-189: the final key depends only on the model id, file id, and extension. `createUpload` reuses an open row with the same id, so two uploads to that row with the same extension get the same `destination`. If two workers process jobs for the old and new upload of one row at the same time, the job that loses the promotion conflict removes `destination`. That can delete the object that the winning job just made ready. A late `put` can also overwrite it with bytes that do not match the stored `sha256`. Fix: give each upload a fresh file id in `createUpload` instead of reusing the open row. This keeps the ruled key format `models/<modelId>/<fileId>.<ext>`.
- Scope checked: src/worker/jobs/validate-upload.ts, tests/integration/worker-validate.test.ts (change list only)
```

The delta fixes the accepted finding as the ruling requires. One race remains, but it needs two concurrent worker processes.

**Facts:**
- **Final key:** the final key is now `models/${file.modelId}/${file.id}.${extension}`. A replacement row has a different id from the ready row that it replaces, so the job no longer writes over the ready object.
- **After promotion:** after `promoteValidatedFile` succeeds, the code removes `replacedStorageKey` with no condition. That key can never equal the new `destination`, because the old row had another id.
- **Promotion failure:** if the put or the promotion throws, the code calls `removeQuietly(storage, destination)` before it handles the error. This covers both the `conflict` path and the other errors. The old ready row and its object stay unchanged.
- **Checks:** the coordinator ran `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration` with 131 passed tests, and `pnpm build`. Each exited 0.

**Inferences:**
- With one `worker` service and the pg-boss default of one active job per queue in each process, `validate-upload` jobs run one at a time. The race above therefore cannot happen in the current Compose setup. It becomes possible if someone runs more than one worker.
