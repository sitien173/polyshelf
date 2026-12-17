<!-- refract-shared-version: 4.1.15 -->

# Phase 3 Journal: Request notes and reference images

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: <name or default>
- Consultation Profile: <name, default, or n/a>
- Review Profile: <name or default>
- Implementation Job: <Refract job ID or n/a>
- Review Job: <Refract job ID or n/a>
- Started: 2026-12-17T11:55:00+07:00
- Finished: 2026-12-17T12:06:00+07:00

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 3 / Started 2026-12-17T11:55:00+07:00 / Finished 2026-12-17T12:06:00+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Requests now carry a private note and up to 5 validated reference images in services, REST, and MCP, with viewer-aware views, `update_request`, `complete_request_upload`, and an updated `/privacy`.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/db/schema.ts | `request_media` table, `model_request.note` |
| Create | drizzle/0002_lyrical_wallow.sql, drizzle/meta/0002_snapshot.json | Generated migration and snapshot |
| Modify | drizzle/meta/_journal.json | Migration entry |
| Modify | src/server/services/requests.ts | Note, `updateRequest`, `canSeeRequestNote`, `listReadyRequestImages` |
| Modify | src/server/services/files.ts | Request image reserve, create, update, complete, storage cap |
| Modify | src/server/services/schemas.ts | Request image, create, and update inputs |
| Modify | src/server/queue/jobs.ts | `request_media` job payload |
| Modify | src/worker/jobs/validate-upload.ts | `request_media` validation |
| Modify | src/server/auth/rate-limit.ts | `requestUpdate`, `requestUpload` buckets |
| Modify | src/server/api/openapi.ts | Viewer-aware `requestView`, 3 route entries |
| Modify | src/server/mcp/tools/requests.ts | `update_request`, `complete_request_upload`, viewer on all tools |
| Modify | src/app/api/v1/requests/route.ts, [id]/route.ts, [id]/claim, [id]/fulfill, [id]/cancel | Viewer passed, PATCH added |
| Create | src/app/api/v1/requests/[id]/images/route.ts, [id]/images/[imageId]/complete/route.ts | New image routes |
| Modify | src/app/(site)/privacy/page.tsx | Sections 2, 3, 5 |
| Modify | tests/integration/requests.test.ts, rest-requests.test.ts, mcp.test.ts, tests/e2e/smoke.spec.ts | New tests |
| Create | tests/integration/request-media.test.ts | Image cap, race, validation, REST tests |
| Modify | docs/plans/kits-collections-observability/phase-03/notes.md, journal.md | Phase records |
## NOTES
- phase-03/notes.md  (## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: vitest 4 files, 68 passed. `pnpm lint` clean. `pnpm typecheck` clean. e2e not run.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all Done When checks pass. Debt: staging cleanup for request images is outside the allowed paths, and the e2e test is not run here.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase 3 / Started 2026-12-17T12:20:00+07:00 / Finished 2026-12-17T12:50:00+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 1 closed findings B1, B2, B3, B4, and B6: write checks on every request image path, one lock order, one transaction for request, reservations, and URLs, expiry of pending reservations, and a full-input exported `updateRequest`.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/files.ts | `assertCanWrite` first, `lockRequest`, one transaction with presign, exported `updateRequest`, compensating delete removed |
| Modify | src/server/services/requests.ts | Text-only `updateRequest` removed, `createRequest` accepts `Db \| Tx` |
| Modify | src/server/mcp/tools/requests.ts | `update_request` calls `updateRequest` |
| Modify | src/app/api/v1/requests/[id]/route.ts | PATCH calls `updateRequest` |
| Modify | src/worker/jobs/cleanup.ts | Release of expired pending request image reservations |
| Modify | tests/integration/requests.test.ts | `updateRequest` new signature |
| Modify | tests/integration/request-media.test.ts | Read key, lock, atomicity, and cleanup tests |
| Modify | tests/integration/mcp.test.ts | Read key test for reservation and completion |
| Modify | docs/plans/kits-collections-observability/phase-03/notes.md, journal.md | Fix 1 records |
## NOTES
- phase-03/notes.md  (## Fix 1)
- Fresh checks: vitest 4 files, 75 passed. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? YES: all 5 accepted findings have a change and a test, with RED to GREEN evidence. Recorded deviations: the exported `updateRequest` returns `{ request, uploads }` and lives in `files.ts`, and the cleanup test is in `request-media.test.ts`.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 3 / Started 2026-12-17T13:10:00+07:00 / Finished 2026-12-17T13:40:00+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 2 added `created_at` and `completed_at` to `request_media`, an atomic completion claim, one DELETE for expiry, and a sweep that keeps keys of pending request images.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/db/schema.ts | `request_media.created_at`, `request_media.completed_at` |
| Delete | drizzle/0002_lyrical_wallow.sql | Replaced by one regenerated migration |
| Create | drizzle/0002_ordinary_winter_soldier.sql | Whole Phase 3 schema with the new columns |
| Modify | drizzle/meta/0002_snapshot.json, drizzle/meta/_journal.json | Regenerated |
| Modify | src/server/services/files.ts | Atomic claim in `completeRequestUpload` |
| Modify | src/worker/jobs/cleanup.ts | Expiry by `created_at` and `completed_at`, `isReferenced` covers pending request images |
| Modify | src/worker/jobs/validate-upload.ts | Removes the orphan WebP when expiry deleted the row |
| Modify | tests/integration/request-media.test.ts | Expiry, claim, and sweep tests |
| Modify | docs/plans/kits-collections-observability/phase-03/notes.md, journal.md | Fix 2 records |
## NOTES
- phase-03/notes.md  (## Fix 2)
- Fresh checks: vitest 3 files, 62 passed and 1 failed. The failure is the worker end-to-end test "turns an uploaded cube into a ready model with stats and a thumbnail", a 30000 ms timeout with `render-thumbnail failed` in the log. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all findings have a change and a test with RED to GREEN evidence. One listed check has a failing test in render code that this fix does not touch. I did not check it against the earlier state, so the Coordinator must confirm it.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 3 / Started 2026-12-17T14:00:00+07:00 / Finished 2026-12-17T14:25:00+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 3 made the completion claim and audit row one transaction with a release on enqueue failure, made `completed_at` a lease that validation renews, and gave each validation attempt its own WebP key.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/files.ts | Claim and audit in one transaction, release of the claim when enqueue throws |
| Modify | src/worker/jobs/validate-upload.ts | Lease renewal at the start, unique destination key, removal of only the own object |
| Modify | tests/integration/request-media.test.ts | Retry, lease, unclaimed row, and duplicate attempt tests |
| Modify | docs/plans/kits-collections-observability/phase-03/notes.md, journal.md | Fix 3 records |
## NOTES
- phase-03/notes.md  (## Fix 3)
- Fresh checks: vitest 2 files, 44 passed and 1 failed. The failure is the worker end-to-end test "turns an uploaded cube into a ready model with stats and a thumbnail", a 30000 ms timeout with `render-thumbnail failed`. It is the open item from Fix 2. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all 3 findings have a change and a test with RED to GREEN evidence. The render-thumbnail test still fails in a part of the code that this fix does not touch. The Coordinator must confirm it on a clean checkout.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 3 / Started 2026-12-17T15:00:00+07:00 / Finished 2026-12-17T15:20:00+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 4 made request image completion idempotent for pending staging rows, removed the claim release, and made the worker delete its own WebP only when no row references it.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/files.ts | Completion renews the claim and audit in one transaction, release removed |
| Modify | src/worker/jobs/validate-upload.ts | `removeOwnObject` checks the row before it deletes the attempt object |
| Modify | tests/integration/request-media.test.ts | Retry, conflict, and lost-reply tests, 2 earlier tests adjusted |
| Modify | docs/plans/kits-collections-observability/phase-03/notes.md, journal.md | Fix 4 records |
## NOTES
- phase-03/notes.md  (## Fix 4)
- Fresh checks: vitest `request-media.test.ts` 28 passed. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: both findings have a change and a test with RED to GREEN evidence. Debt: the render-thumbnail timeout in `worker-validate.test.ts` from Fix 2 and Fix 3 is unconfirmed, because this cycle did not run that file.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

## Review Result

Coordinator validation in the worktree after the rebase onto main with Phase 2: lint, typecheck, unit 125, integration 323, e2e 34, all exit 0.

### Triage of review 73ad6045-8fc0-426e-8136-a5591bdc3f59 (profile openai)

- B1 accepted, blocking. `completeRequestUpload` in `src/server/services/files.ts` checks ownership but never calls `assertCanWrite`, so a read key of the requester can complete an upload through MCP.
- B2 accepted, blocking. `updateRequestWithImages` takes the request row lock in `updateRequest` before the advisory locks in `reserveRequestImages`. `createRequestUpload` takes them in the other order.
- B3 accepted, blocking. `createRequestWithImages` commits the request before the image step and deletes it on failure, after another user may have claimed it.
- B4 accepted, blocking, plan conflict ruled. Pending reservations never expire, so they hold image slots and quota. Ruling: add `src/worker/jobs/cleanup.ts` to the phase file set.
- B5 downgraded to non-blocking. The stored WebP size can exceed the declared size, so the soft storage cap can overshoot by a bounded amount. Debt owner: user.
- B6 accepted, blocking, plan conflict ruled. The Interfaces line gives `updateRequest` the full `UpdateRequestInput`, but the export drops `images`. Ruling: the exported `updateRequest` takes the full input and returns `{ request, uploads }`, and the text-only helper becomes internal. This is a recorded deviation from the Interfaces return type, because upload URLs must reach the caller.
- N1 accepted, debt: deleting a requester cascades rows and leaves ready WebP objects. Owner: user.
- N2 accepted, debt: one image query per request in lists. Owner: user.

- Fix 4 closed R4B1 and R4B2 without re-review, by user decision.
- Final evidence at HEAD after fix 4: lint exit 0, typecheck exit 0, unit exit 0, integration exit 0, e2e exit 0. Integration 29 files, e2e 34 tests.

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: fix 4 has no independent re-review (owner user); stored WebP size can exceed the declared size (owner user); request cascade leaves ready WebP objects (owner user); one image query per request in lists (owner user); presignPut can create the bucket inside the transaction (owner user); sweep test advances the clock against the shared bucket (owner user); a retryable promotion failure leaves an unreferenced WebP (owner user).

### Triage of re-review 76371b60-7010-459d-a7a7-bbdef0f40e69 (profile openai)

- B1, B2, B3, B6 closed by fix 1, per the re-review.
- RB1 accepted, blocking. The generic staging sweep in `src/worker/jobs/cleanup.ts` can delete a staged request image that the expiry query keeps.
- RB2 accepted, blocking. Completion reads the pending row, then enqueues. Cleanup can delete the row between those steps. A recent audit row does not prove validation still owns the row.
- RN1 accepted, debt: `presignPut` can call S3 to create the bucket inside the transaction. Owner: user.
- Fix cycle 2 design: `request_media` gains `created_at` and `completed_at`. Completion claims the row with one atomic UPDATE. Cleanup deletes only unclaimed expired rows, or rows claimed more than 24 hours ago that are still pending. The generic sweep skips staging keys that a request_media row still references. Migration 0002 is unreleased, so it is regenerated.

### Triage of re-review 742b8e93-7c29-4633-b5ab-1a36f8d12a04 after fix cycle 2 (profile openai)

- Coordinator: the old 0002 migration was applied in the tmpfs test containers. The Coordinator recreated them with `docker compose -f compose.test.yaml up -d --wait --force-recreate`. Then all 5 checks passed: unit 125, integration 334, e2e 34.
- Fix 2 closed RB1 and RB2 of the first re-review, per this re-review.
- RRB1 accepted, blocking. The claim commits before audit and enqueue. If enqueue fails, a retry returns conflict. Model `completeUpload` keeps the row pending until the worker, so this is new behaviour.
- RRB2 accepted, blocking. A claim older than 24 hours can belong to a delayed validation that is still running.
- RRB3 accepted, blocking. Fix 2 added a delete of the WebP when the final update matches no row. A losing duplicate attempt can then delete the object that the ready row uses.
- RRN1 accepted, debt: the sweep test advances the clock against the shared test bucket. Owner: user.
- Hard stop: blocking findings remain after the second fix cycle. Handover set to BLOCKED.
- User decision 2026-12-17: "Third fix cycle". Handover set to ACTIVE.

### Triage of re-review 6c2ab994-b71d-4bf5-ab27-cd8e40bd67ff after fix cycle 3 (profile openai)

- Fix 3 closed RRB2 and RRB3, per this re-review. Checks after fix 3: unit 125, integration 338, e2e 34, all exit 0.
- R4B1 accepted, blocking. If Postgres fails after the claim commits, enqueue and the claim release can both fail, and a retry returns conflict until cleanup releases the row after 24 hours.
- R4B2 accepted, blocking. If the promotion update commits but its response is lost, the zero-row path deletes the WebP that the ready row references.
- R4N1 accepted, debt: a retryable promotion failure leaves the attempt's WebP unreferenced. Owner: user.
- Both blocking findings need a Postgres failure at one exact moment. Handover set to BLOCKED for a user decision.
- User decision 2026-12-17: "Small fix, then continue". Fix cycle 4 runs, then the phase closes without another re-review. Quality is capped at PASS_WITH_DEBT.

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-03/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-03/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
