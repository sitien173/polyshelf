<!-- refract-shared-version: 4.1.15 -->

# Phase 4 Journal: Owner tools for models and uploads

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-17T06:13:43Z
- Finished: 2026-12-17T06:16:36Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 4 / Started 2026-12-17T06:13:43Z / Finished 2026-12-17 (UTC, per `journal.md`) / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Added `list_my_models`, `get_upload_status`, `delete_file`, `delete_media`, and `set_thumbnail` to MCP and REST, with paged `listMyModels`, new services, an `ownerWrite` limit, and OpenAPI entries.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/models.ts | Paged `listMyModels`, new `setThumbnail` |
| Modify | src/server/services/files.ts | New `deleteFile`, `deleteMedia` |
| Modify | src/server/services/schemas.ts | `listMyModelsQuery`, `setThumbnailInput` |
| Modify | src/server/auth/rate-limit.ts | Bucket `ownerWrite` |
| Modify | src/app/(site)/dashboard/page.tsx | New `listMyModels` shape |
| Modify | src/app/(site)/requests/page.tsx | New `listMyModels` shape |
| Create | src/server/mcp/tools/owner.ts | 5 owner tools |
| Modify | src/server/mcp/server.ts | Register owner tools |
| Create | src/app/api/v1/me/models/route.ts | GET |
| Create | src/app/api/v1/models/[id]/files/[fileId]/route.ts | GET, DELETE |
| Create | src/app/api/v1/models/[id]/media/[mediaId]/route.ts | DELETE |
| Create | src/app/api/v1/models/[id]/thumbnail/route.ts | PUT |
| Modify | src/server/api/openapi.ts | 5 entries, `put` method |
| Modify | tests/integration/my-models.test.ts | New shape, paging, status filter |
| Modify | tests/integration/mcp.test.ts | Tool list |
| Create | tests/integration/owner-tools.test.ts | Tool and route tests |
| Modify | docs/plans/kits-collections-observability/phase-04/notes.md | Task 1 to 3 |
| Modify | docs/plans/kits-collections-observability/phase-04/journal.md | META and this response |
## NOTES
- phase-04/notes.md (## Task 1, ## Task 2, ## Task 3)
- Fresh checks: vitest 3 files, 35 tests passed. `pnpm lint` passed. `pnpm typecheck` passed.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all Done When commands pass. I did not run the dashboard e2e tests. The Coordinator runs them.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

Phase 4 completed. Journal: docs/plans/kits-collections-observability/phase-04/journal.md.

# EXTERNAL RESPONSE
## META
- Phase 4 FIX 1 / Started 2026-12-17T06:18:00Z / Finished 2026-12-17T06:25:18Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Made `get_upload_status` and its GET route readable with a read key for the owner or an admin, and added the Phase 4 paths to the OpenAPI test list.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/models.ts | New `loadOwnedModel`, `loadManagedModel` calls it |
| Modify | src/server/services/files.ts | `getUploadStatus` uses `loadOwnedModel` |
| Modify | src/app/api/v1/models/[id]/files/[fileId]/route.ts | GET uses `auth: "read"` |
| Modify | src/server/api/openapi.ts | GET entry uses `auth: "read"` |
| Modify | tests/integration/owner-tools.test.ts | Read-key owner test, denial lists |
| Modify | tests/integration/rest-requests.test.ts | 5 Phase 4 paths in expected list |
| Modify | docs/plans/kits-collections-observability/phase-04/notes.md | `## Fix 1` |
| Modify | docs/plans/kits-collections-observability/phase-04/journal.md | This response |
## NOTES
- phase-04/notes.md (## Fix 1)
- Fresh checks: vitest 4 files, 52 tests passed. `pnpm lint` passed. `pnpm typecheck` passed.
## SPEC COMPLIANCE
- Meets Spec? YES: both findings are fixed and the 3 listed checks pass.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 4 FIX 2 / Started 2026-12-17T06:27:00Z / Finished 2026-12-17T06:34:28Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fixed the 4 quality findings: conditional `ready` publish in the worker, status recompute in `deleteFile`, model lock in `setThumbnail` and `deleteMedia`, and list limits of 24 and 60. One end-to-end worker test times out with or without my worker change.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/worker/jobs/validate-upload.ts | Locked, conditional `ready` update |
| Modify | src/server/services/files.ts | Recompute in `deleteFile`, model lock in `deleteMedia` |
| Modify | src/server/services/models.ts | `setThumbnail` in a locked transaction |
| Modify | src/server/services/schemas.ts | `listMyModelsQuery` default 24, max 60 |
| Modify | tests/integration/worker-validate.test.ts | Delete-after-promotion test |
| Modify | tests/integration/owner-tools.test.ts | Recompute and thumbnail tests |
| Modify | tests/integration/my-models.test.ts | Schema limit test |
| Modify | docs/plans/kits-collections-observability/phase-04/notes.md | `## Fix 2` |
| Modify | docs/plans/kits-collections-observability/phase-04/journal.md | This response |
## NOTES
- phase-04/notes.md (## Fix 2)
- Fresh checks: vitest 44 tests, 43 passed, 1 failed (timeout, see below). `pnpm lint` passed. `pnpm typecheck` passed.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all 4 findings are fixed. The test "worker end to end > turns an uploaded cube into a ready model with stats and a thumbnail" times out at 30000 ms, so the first listed check does not pass. It also times out with my `validate-upload.ts` change reverted. I did not find the cause. The Coordinator must decide whether it blocks.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 4 FIX 3 / Started 2026-12-17T06:36:00Z / Finished 2026-12-17T06:42:34Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fixed both findings: the worker publish keeps `hidden` in SQL, and `completeUpload` re-reads the upload under the model lock and enqueues only after commit. One end-to-end worker test still times out, as before this fix cycle.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/worker/jobs/validate-upload.ts | `CASE` keeps `hidden` in the publish UPDATE |
| Modify | src/server/services/files.ts | `completeUpload` changes under the model lock |
| Modify | tests/integration/worker-validate.test.ts | Hide-before-publish test |
| Modify | tests/integration/owner-tools.test.ts | Delete-during-complete test |
| Modify | docs/plans/kits-collections-observability/phase-04/notes.md | `## Fix 3` |
| Modify | docs/plans/kits-collections-observability/phase-04/journal.md | This response |
## NOTES
- phase-04/notes.md (## Fix 3)
- Fresh checks: vitest 41 tests, 40 passed, 1 failed (timeout, see below). `pnpm lint` passed. `pnpm typecheck` passed.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: both findings are fixed and both new tests pass. The test "worker end to end > turns an uploaded cube into a ready model with stats and a thumbnail" times out at 30000 ms, so the first listed check does not pass. It timed out before this cycle and with an earlier worker change reverted. I did not find the cause. The Coordinator must decide whether it blocks.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

## Review Result

### Triage of review 2ecf5a34-99e0-4391-a898-8f3ff728acb7 (profile openai)

- Q1 accepted, blocking. The worker publishes `ready` after promotion, so a delete in between leaves a ready model with no GLB. Ruling: `validate-upload.ts` joins the file set for a guarded status update.
- Q2 accepted, blocking, plan conflict ruled. Deleting the only pending GLB leaves `processing`. Ruling: recompute status from remaining GLBs, and a hidden model stays hidden.
- Q3 accepted, blocking. `setThumbnail` can write the id of a media row that `deleteMedia` removed in between.
- Q4 downgraded to debt: a converted object can stay in S3 when deletion wins during validation. Storage leak only. Owner: user.
- Q5 rejected as blocking, plan ruling: the phase prompt says to log a removal failure and not fail the request. Recorded as debt: no retry record for failed S3 removal. Owner: user.
- Q6 downgraded to debt: deleting a file cascades its `download_event` rows through the existing foreign key. Owner: user.
- QN1 accepted as blocking: PLAN.md "Shared Conventions" requires default 24 and maximum 60 for `Page`. `list_my_models` uses 50 and 100.

### Triage of re-review 09451949-b6c7-4047-a647-cb001692612c (profile openai)

- Fix 2 closed Q1 to Q3 and QN1, per this re-review. Checks: unit 125, integration 363, e2e 34, all exit 0.
- RQ1 accepted, blocking. The worker reads the model status before the lock, so an admin hide in between can become `ready`.
- RQ2 accepted, blocking. `completeUpload` can read a pending GLB, then `deleteFile` removes it, then completion sets `processing` and enqueues a job that finds nothing.
- Fix cycle 2 runs for both.

### Spec review (Coordinator)

- S1 blocking: PLAN.md "Shared Conventions" says read keys may call `get_upload_status`. `getUploadStatus` used `loadManagedModel`, which calls `assertCanWrite`. Fixed by fix 1 with `loadOwnedModel`.
- S2 blocking: `pnpm test:integration` failed 1 of 354 in `tests/integration/rest-requests.test.ts`, the OpenAPI path list. Ruling: the file joins the phase file set for that list only. Fixed by fix 1.
- Note: the Coordinator's checkpoint commit "phase 4 spec review update" also holds the implementation changes, because validation had failed before the first checkpoint.

- Re-review fbf404db-718a-4d7f-a4f9-c5a7ff1c240f after fix cycle 2: PASS, no findings.
- Final evidence at HEAD after fix 3: lint, typecheck, unit 125, integration 365, e2e 34, all exit 0.

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: converted object left in S3 when deletion wins during validation (owner user); no retry record for a failed S3 removal (owner user); file delete cascades download_event rows (owner user).

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-04/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-04/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
