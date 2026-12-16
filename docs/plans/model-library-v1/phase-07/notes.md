<!-- refract-shared-version: 4.1.13 -->

# Phase 7 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- `fulfillRequest` checks status `claimed` first (conflict), then claimer or admin (forbidden), then loads the model with `loadManagedModel`. That call gives owner-or-admin and not_found for a deleted model.
- `cancelRequest` allows status `open` and `claimed`. A closed request throws `conflict`.
- `listRequests` uses a keyset cursor on `(created_at, id)`, newest first. Default limit 24, maximum 60.
- `createRequest` has no audit row, because the task lists audit only for claim, fulfill, and cancel.

### Spec deviations
- none

### Tradeoffs accepted
- `claimRequest` and `cancelRequest` read the row first, then update. This gives `not_found` versus `conflict`. The atomic `UPDATE ... WHERE status` decides the outcome.

### Assumptions
- A requester may claim their own request. The prompt does not forbid it.
- A read-only API key cannot create, claim, fulfill, or cancel (uses `assertCanWrite`).

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/requests.test.ts tests/integration/reports.test.ts` with inert stubs that throw `AppError("internal", "not implemented")` -> `Test Files 2 failed (2)`, `Tests 27 failed (27)`. Each test failed on `AppError: not implemented` at the first service call.
  - GREEN: `pnpm vitest run --project integration tests/integration/requests.test.ts` -> `Tests 16 passed (16)`.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `resolveReport` requires an admin, then applies `setModelHidden(..., true)` or `deleteModel`, then closes the report with `UPDATE ... WHERE status = 'open'`, then writes audit `report.resolve`. The Phase 4 functions write their own audit rows.
- `hide` and `delete` set report status `resolved`. `dismiss` sets `dismissed`.
- A model that is already deleted gets no action. The report still closes.
- `listReports` returns `ReportRow` with `modelSlug` and `modelTitle`. Page size is 24 and the cursor is a keyset on `(created_at, id)`.
- `createReport` uses `loadVisibleModel`, so a draft or unknown model gives `not_found`.

### Spec deviations
- none

### Tradeoffs accepted
- The model action runs before the report update and not in one transaction, because the Phase 4 functions take `Db`, not `Tx`. A concurrent second resolve could apply the model action twice. Hide is idempotent. The second delete would throw `not_found` before the report update.

### Assumptions
- `details` defaults to an empty string, as the column default does.

### Follow-ups for human
- Consider a transaction for `resolveReport` if Phase 4 functions later accept `Tx`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/requests.test.ts tests/integration/reports.test.ts` with inert stubs -> `Tests 27 failed (27)` (same run as Task 1, reports tests included). Each failed on `AppError: not implemented`.
  - GREEN: `pnpm vitest run --project integration tests/integration/requests.test.ts tests/integration/reports.test.ts` -> `Test Files 2 passed (2)`, `Tests 27 passed (27)`. Run again once after `biome check --write` on the 4 files: same counts.
- Root cause (bugfix only): none
