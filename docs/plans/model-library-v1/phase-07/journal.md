<!-- refract-shared-version: 4.1.13 -->

# Phase 7 Journal: Request queue and moderation services

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T14:19:00Z
- Finished: 2026-12-16T14:23:05Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 7 / Started 2026-12-16T14:19:00Z / Finished 2026-12-16T14:23:05Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Added the request queue service and the report and moderation service with 27 passing integration tests.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/services/requests.ts | createRequest, listRequests, getRequest, claimRequest, fulfillRequest, cancelRequest |
| Create | src/server/services/reports.ts | createReport, listReports, resolveReport |
| Create | tests/integration/requests.test.ts | 16 tests |
| Create | tests/integration/reports.test.ts | 11 tests |
| Modify | docs/plans/model-library-v1/phase-07/notes.md | Task 1 and Task 2 blocks |
| Modify | docs/plans/model-library-v1/phase-07/journal.md | META and this response |
## NOTES
- phase-07/notes.md (## Task 1, ## Task 2)
- Fresh check: `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/requests.test.ts tests/integration/reports.test.ts` -> 2 files passed, 27 tests passed.
## SPEC COMPLIANCE
- Meets Spec? YES: every Done When criterion has a passing test.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job cf869d17-d79d-4260-aaf9-e92fc046050e

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, src/server/services/reports.ts, line 128: resolveReport changes the model before it closes the report and uses no transaction. Fix: wrap the read, the model action, the report update, and the audit in one db.transaction with SELECT ... FOR UPDATE on the report, or let the Phase 4 functions accept Tx.
  - non-blocking, plan conflict, src/server/services/requests.ts, line 25: the rate limit uses the user only. Fix: if actor.apiKeyId is set, also call checkRateLimit("request", actor.apiKeyId).
  - non-blocking, src/server/services/reports.ts, line 147: hide, delete, and dismiss all write the same audit action "report.resolve". Fix: write `report.${action}` or another action name for each case.
  - non-blocking, src/server/services/reports.ts, line 46: `reason` is a free text column, and only the TypeScript type checks it. Fix: check it at runtime against the 5 allowed values and throw invalid_input.
- Scope checked: src/server/services/requests.ts, src/server/services/reports.ts, tests/integration/requests.test.ts, tests/integration/reports.test.ts, docs/plans/model-library-v1/phase-07/journal.md and notes.md as claims
```

**Facts**

- The diff changes only the 4 claimed files and the phase-07 docs. No change is outside the allowed paths.
- `claimRequest` uses one `UPDATE ... WHERE id AND status = 'open' RETURNING`. If no row comes back, it throws `conflict`. `requests.test.ts` runs 2 concurrent claims with `Promise.allSettled`.
- `cancelRequest` throws `forbidden` if the actor is not the requester and not an admin. It cancels only from `open` or `claimed`.
- `fulfillRequest` throws `conflict` unless the status is `claimed`. It throws `forbidden` unless the actor is the claimer or an admin. `loadManagedModel` lets a user fulfill only with a model they own that is not deleted, and lets an admin use any model. It sets `fulfilledModelId` and status `fulfilled`. A test rejects fulfill on an `open` request.
- `listReports` and `resolveReport` call `assertAdmin` first. A test checks that a hidden model is absent from anonymous `listModels` and `searchModels`.
- Claim, fulfill, cancel, and resolve each write an audit row. `setModelHidden` and `deleteModel` also write `model.hide` and `model.delete`.
- Both services call `checkRateLimit` with the plan bucket and `actor.userId`. `checkRateLimit` throws `rate_limited`, so the call blocks the request.
- The coordinator check results show all 8 verification checks at exit 0. The integration run shows 184 tests passed.

**Finding details**

- **Finding 1, line 128.** Two admins can resolve one report at the same time, one with "hide" and one with "dismiss". Both pass the `status !== "open"` check. Then the hide runs, and the dismiss wins the conditional UPDATE. The model stays hidden while the report shows `dismissed`. The hide caller gets `conflict` after its change is already applied. The worker notes this tradeoff in `notes.md`. The note says "Hide is idempotent", but that does not cover this mix of actions.
- **Finding 2, line 25.** The plan says `checkRateLimit("request", actor.userId)`. `docs/plans/model-library-v1/DESIGN.md` line 215 says: "`request_new_model` per user and per key." The code follows the plan text, so this is a plan conflict.
- **Finding 3, line 147.** The audit log cannot show which action an admin took. The report row status shows `resolved` or `dismissed`. `resolved` does not show if the action was hide or delete without the separate model audit row.

**Inferences**

- No blocking defect exists. Every acceptance criterion and reviewer checklist item has matching code and a matching test.
- The worker claim of 27 passing phase tests is consistent with the coordinator's full integration run. The coordinator results do not show the per-file count directly.

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: reports.ts resolveReport: run read (FOR UPDATE), model action, report update, and audit in one transaction (let Phase 4 helpers accept Tx) (owner Phase 13); requests.ts and reports.ts and files.ts/downloads.ts: when actor.apiKeyId is set, also call checkRateLimit with the key id (DESIGN.md: per user and per key; Coordinator ruling: DESIGN wins) (owner Phase 8); reports.ts: write audit action report.hide / report.delete / report.dismiss instead of report.resolve (owner Phase 13); reports.ts createReport: validate reason at runtime against the 5 allowed values (invalid_input) (owner Phase 8)
- Triage: 0 blocking; 4 non-blocking accepted as debt (1 plan conflict ruled per DESIGN.md). 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-07/base
- Phase implementation ref: refs/plans/model-library-v1/phase-07/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
