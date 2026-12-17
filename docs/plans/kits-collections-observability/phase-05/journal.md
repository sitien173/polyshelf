<!-- refract-shared-version: 4.1.15 -->

# Phase 5 Journal: Kits data model, services, and ZIP builder

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-17T13:48:49+07:00
- Finished: 2026-12-17T14:01:18+07:00

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 5 / Started 2026-12-17T13:48:49+07:00 / Finished 2026-12-17T14:01:18+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Kits exist in the service layer with the owner rule in Postgres, a shared visibility predicate, and a `build-kit-zip` worker job that streams a cached ZIP, and `getKitDownload` serves it only while its hash is current.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | package.json | add `yazl` 3.3.1, `@aws-sdk/lib-storage` 3.1191.0, `@types/yazl` 3.3.1 |
| Modify | pnpm-lock.yaml | lock the new packages |
| Modify | src/server/db/schema.ts | `kit`, `kit_model`, `kit_download_event`, enum `kit_zip_status`, `UNIQUE (id, owner_id)` on `model` |
| Create | drizzle/0003_flawless_purple_man.sql | migration with deferrable position key and fixed statement order |
| Create | drizzle/meta/0003_snapshot.json | generated snapshot |
| Modify | drizzle/meta/_journal.json | generated journal entry |
| Create | src/server/services/visibility.ts | `visibleModelCondition`, `managedModelCondition` |
| Create | src/server/services/kits.ts | kit services and `enqueueKitRebuilds` |
| Create | src/server/services/kit-zip.ts | `kitBuildHash`, member loader, current hash |
| Create | src/worker/jobs/build-kit-zip.ts | `buildKitZip`, `removeKitZip` |
| Modify | src/server/services/models.ts | use the predicate, rebuild hooks, export cursor helpers |
| Modify | src/server/services/files.ts | rebuild hooks in `promoteValidatedFile` and `deleteFile` |
| Modify | src/server/services/downloads.ts | `recordKitDownload` |
| Modify | src/server/services/schemas.ts | kit input schemas |
| Modify | src/server/storage/s3.ts | `getStream`, `putStream` |
| Modify | src/server/queue/jobs.ts | `build-kit-zip`, `remove-kit-zip` |
| Modify | src/server/queue/boss.ts | keyed queue, queue options, `startAfter` |
| Modify | src/worker/index.ts | register both jobs |
| Modify | src/lib/env.ts | `MAX_KIT_ZIP_BYTES` |
| Modify | .env.example | `MAX_KIT_ZIP_BYTES` |
| Modify | src/app/(site)/admin/actions.ts | pass `{ enqueue }` |
| Modify | src/app/(site)/dashboard/actions.ts | pass `{ enqueue }` |
| Modify | src/app/api/v1/models/[id]/route.ts | pass `{ enqueue }` |
| Modify | src/app/api/v1/models/[id]/files/[fileId]/route.ts | pass `{ enqueue }` |
| Modify | src/server/mcp/tools/owner.ts | pass `{ enqueue }` |
| Modify | src/server/mcp/tools/uploads.ts | pass `{ enqueue }` |
| Modify | src/worker/jobs/validate-upload.ts | pass `{ enqueue }` |
| Create | tests/unit/kit-hash.test.ts | hash tests |
| Create | tests/integration/kits.test.ts | owner rule, order, visibility, hooks |
| Create | tests/integration/kit-zip.test.ts | ZIP build, stale hash, limits, stream storage |
| Create | tests/integration/visibility.test.ts | predicate tests |
| Modify | docs/plans/kits-collections-observability/phase-05/notes.md | task blocks |
| Modify | docs/plans/kits-collections-observability/phase-05/journal.md | META and this response |
## NOTES
- phase-05/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4, ## Final checks)
- Fresh checks: unit `kit-hash` 11 passed. Integration `kits`, `kit-zip`, `visibility`, `models` 4 files and 53 tests passed. `pnpm lint` pass (247 files). `pnpm typecheck` pass.
- Deviations: column `kit.zip_error`, second composite key `kit (id, owner_id)`, extra queue `remove-kit-zip`, optional `deps` parameters that default to the shared `enqueue`, and `link` option on the predicate.
## SPEC COMPLIANCE
- Meets Spec? YES: every Done When item has a passing test, and the four listed commands pass on the final state.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 5 / Started 2026-12-17T14:05:00+07:00 / Finished 2026-12-17T14:17:43+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 1 closes the 7 quality findings: one snapshot for kit downloads, rebuild hooks that never throw and run after the final commit, self-healing and lock-based rebuild decisions, unique ZIP keys, a limit that counts all rows, deterministic ZIP bytes, and a cover that shows only to viewers who see it.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/kits.ts | snapshot read in `getKitDownload`, self-heal enqueue, safe enqueue helpers, `updateKit` title compare under lock, cover filter |
| Modify | src/server/services/kit-zip.ts | `KIT_ZIP_FORMAT` 2, `loadKitBuildMembers` accepts `Tx` |
| Modify | src/server/services/files.ts | `promoteValidatedFile` queues only when given `deps` |
| Modify | src/worker/jobs/build-kit-zip.ts | unique key per build, count of all rows, outcome-based early return, fixed entry time |
| Modify | src/worker/jobs/validate-upload.ts | kit hook runs last, after the final key and the model status |
| Modify | tests/unit/kit-hash.test.ts | format version test |
| Modify | tests/integration/kits.test.ts | failing hooks, title under lock, cover tests |
| Modify | tests/integration/kit-zip.test.ts | key reuse, hidden count, same bytes, self-heal, snapshot tests |
| Modify | tests/integration/worker-validate.test.ts | kit hook tests |
| Modify | docs/plans/kits-collections-observability/phase-05/notes.md | `## Fix 1` block |
| Modify | docs/plans/kits-collections-observability/phase-05/journal.md | this response |
## NOTES
- phase-05/notes.md (## Fix 1)
- Fresh checks: unit `kit-hash` 12 passed. Integration `kits`, `kit-zip`, `worker-validate`, `models`: 81 passed, 1 failed. `pnpm lint` pass (247 files). `pnpm typecheck` pass.
- The 1 failure is `worker-validate` "turns an uploaded cube into a ready model with stats and a thumbnail". It times out because `render-thumbnail` fails: Playwright wants chromium build 1259 and the host has 1254 and 1255. This code was not changed. I could not run a baseline without `git stash` or `git checkout`.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all 7 findings are fixed with tests, but one listed check has 1 environment failure that needs a Playwright browser install.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 5 / Started 2026-12-17T14:30:00+07:00 / Finished 2026-12-17T14:27:52+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 2 closes the 3 findings: a download checks again after signing and discards a stale URL, the over-limit state is part of the kit hash in both the download and the builder, and the upload job runs the kit hook only after the final key and the model status are stored.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/kits.ts | second snapshot after `presignGet`, shared `readKitSnapshot`, download recorded after the check |
| Modify | src/server/services/kit-zip.ts | `overMemberLimit` in `kitBuildHash`, format version 3, `loadKitState` |
| Modify | src/worker/jobs/build-kit-zip.ts | builder reads one `REPEATABLE READ` snapshot through `loadKitState` |
| Modify | src/worker/jobs/validate-upload.ts | kit hook gated on the final-key update and the GLB status update, `finally` removed |
| Modify | tests/unit/kit-hash.test.ts | version 3 and over-limit flag tests |
| Modify | tests/integration/kit-zip.test.ts | stale URL tests, hidden 51st member flow |
| Modify | tests/integration/worker-validate.test.ts | failed key update and failed thumbnail queue tests |
| Modify | docs/plans/kits-collections-observability/phase-05/notes.md | `## Fix 2` block |
| Modify | docs/plans/kits-collections-observability/phase-05/journal.md | this response |
## NOTES
- phase-05/notes.md (## Fix 2)
- Fresh checks: unit `kit-hash` 13 passed. Integration `kits`, `kit-zip`, `worker-validate`: 3 files and 65 passed, run with `PLAYWRIGHT_BROWSERS_PATH=0`. `pnpm lint` pass (247 files). `pnpm typecheck` pass.
## SPEC COMPLIANCE
- Meets Spec? YES: each of the 3 findings has a failing test that now passes, and the 4 listed checks pass on the final state.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 5 / Started 2026-12-17T14:50:00+07:00 / Finished 2026-12-17T14:38:11+07:00 / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Fix 3 sets `keyStored` only when the final-key update returned a row, runs the GLB kit hook only after the status update returned a row, and gives `kitBuildHash` a default of `false` for its third argument.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/worker/jobs/validate-upload.ts | `RETURNING` on the final-key update, hook gated on `published` |
| Modify | src/server/services/kit-zip.ts | `overMemberLimit = false` default |
| Modify | tests/unit/kit-hash.test.ts | direct two-argument call, no wrapper |
| Modify | tests/integration/worker-validate.test.ts | `dbWithKeyUpdate` helper, no-row and deleted-file tests |
| Modify | docs/plans/kits-collections-observability/phase-05/notes.md | `## Fix 3` block |
| Modify | docs/plans/kits-collections-observability/phase-05/journal.md | this response |
## NOTES
- phase-05/notes.md (## Fix 3)
- Fresh checks: unit `kit-hash` 14 passed. Integration `worker-validate` and `kit-zip`: 2 files and 47 tests passed, run with `PLAYWRIGHT_BROWSERS_PATH=0`. `pnpm lint` pass (247 files). `pnpm typecheck` pass.
## SPEC COMPLIANCE
- Meets Spec? YES: both findings have tests that failed first and now pass, and the 4 listed checks pass on the final state.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

## Review Result

Coordinator validation at the checkpoint: lint, typecheck, unit 136, integration 397, e2e 34, all exit 0. All changed paths are in the phase file set.

### Triage of review 49a9d869-3774-4649-818a-39ea3ce63e48 (profile openai)

- Q1 accepted, blocking. `getKitDownload` reads the kit row and the members separately, so it can validate a stale hash.
- Q2 accepted, blocking. A kit enqueue error inside `promoteValidatedFile` after commit is treated as a failed promotion, and the worker deletes the new final object.
- Q3 accepted, blocking. A committed kit edit can miss its rebuild, and `getKitDownload` then reports `building` with no job.
- Q4 accepted, blocking, plan conflict ruled. Key reuse for content A to B to A lets an old removal delete a new ZIP. Ruling: each build writes a unique key `kits/{kitId}/{hash}-{buildId}.zip`. This deviates from the DESIGN.md key format.
- Q5 accepted, blocking. The 50-member limit counts visible members only.
- Q6 downgraded to debt: no stream verification of size and digest, size not in the hash. Ready rows get both from validation. Owner: user.
- Q7 accepted, blocking. yazl uses the current time as mtime, so equal inputs give different bytes.
- Q8 accepted, blocking. Kit detail returns `coverModelId` of a member the viewer cannot see.
- QN9 accepted, debt: upload failure may not tear down the source stream. Owner: user.
- QN10 accepted, debt: ZIP retirement is not durable, and deleted kits keep their ZIP. Owner: user.

- Fix 3 closed R3B1 and R3B2 without re-review, by user decision.
- Final evidence at HEAD after fix 3: lint exit 0, typecheck exit 0, unit exit 0, integration exit 0, e2e exit 0.

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: fix 3 has no independent re-review (owner user); no stream verification of size and digest (owner user); source stream teardown on upload failure (owner user); ZIP retirement not durable, deleted kits keep their ZIP (owner user). Recorded deviations: kit.zip_error column, kit (id, owner_id) key, remove-kit-zip queue, unique ZIP key per build, optional deps parameters.

### Triage of re-review dfac5f55-8700-46b6-9c54-299a67e27ee5 (profile openai)

- Fix 1 closed Q1 to Q5, Q7, Q8 except the parts below, per this re-review. Checks: unit 137, integration 409, e2e 34, all exit 0.
- RQ1 accepted, blocking. A hide during `presignGet` can still return a URL for a stale ZIP. Fix: recheck the hash after signing.
- RQ2 accepted, blocking. The download check ignores the total member count, so a hidden 51st member does not change currency. Fix: the over-limit flag joins the hash input.
- RQ3 accepted, blocking. The rebuild hook runs in a `finally` and can run when publication failed. Fix: run it only after the final key and status publish.
- Note: worker runs of the render test time out because vitest without `PLAYWRIGHT_BROWSERS_PATH=0` looks for another Chromium build. Coordinator runs use the package scripts, which set it.

### Triage of re-review a995c058-0ef5-40ff-a377-f4b2b0f4b495 after fix cycle 2 (profile openai)

- Fix 2 closed RQ1 and RQ2, per this re-review. Checks: unit 138, integration 413, e2e 34, all exit 0.
- R3B1 accepted, blocking. The GLB path enqueues before it checks that the status update matched a row, and `keyStored` is true even when the final-key update matched no row.
- R3B2 accepted, blocking. `kitBuildHash` now requires a third argument, which breaks the Phase 5 Interfaces line `kitBuildHash(kit, members)`.
- Hard stop: blocking findings remain after the second fix cycle. Handover set to BLOCKED.
- User decision 2026-12-17: "Small fix, apply rule later". Fix 3 runs with checks and no re-review. The same rule applies to later phases.

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-05/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-05/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
