<!-- refract-shared-version: 4.1.15 -->

# Phase 6 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- Wrote `tests/integration/rest-kits.test.ts`, kit tool tests in `tests/integration/mcp.test.ts`, and kit paths in the OpenAPI list of `tests/integration/rest-requests.test.ts`.
- Used inert route stubs that return 501, so RED shows behavior failures and not import errors.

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
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-kits.test.ts` -> `AssertionError: expected 501 to be 201`, 5 of 5 tests failed. The MCP and OpenAPI tests failed with `expected [ 'cancel_request', ...(21) ] to deeply equal [ 'add_kit_models', ...(30) ]`, `Tool create_kit not found`, and a missing `/kits` path.
  - GREEN: see Task 2.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- Added `kitModelsInput` and `listKitsQuery` to `src/server/services/schemas.ts`.
- Added bucket `kitWrite` (120 per hour, as `ownerWrite`). `checkKitWrite` runs in `createKit` and in `loadManagedKit`, after the owner check. This covers update, delete, add, remove, and reorder, per user and per key.
- A failed kit build returns HTTP 409 with the body `{ status: "failed", reason }`. `AppError` maps `conflict` to 409. The existing model download route has no non-downloadable state code.
- `download_kit` returns the service result as is.

### Spec deviations
- none

### Tradeoffs accepted
- The rate limit runs after the owner check, so a denied call does not use quota. This follows `setThumbnail`.

### Assumptions
- DELETE and PUT on `/kits/{id}/models` take a JSON body `{ models: [...] }`, as POST does.

### Follow-ups for human
- The "route files hold no SQL" test in `tests/integration/rest-requests.test.ts` does not list the kit routes. The file set allows only the OpenAPI path list there.

### Test evidence
- RED -> GREEN:
  - RED: see Task 1.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-kits.test.ts tests/integration/mcp.test.ts tests/integration/rest-requests.test.ts` -> 3 files passed, 42 tests passed.
  - `pnpm lint` -> `Checked 253 files in 313ms. No fixes applied.`
  - `pnpm typecheck` -> passed.
- Root cause (bugfix only): none

## Fix 1

### Decisions made
- Finding 1: `safeExtend` keeps the refinement but counts `kit` as a field, so `{ kit }` passes. A refinement on the tool schema also makes the MCP SDK reject the call as plain text, not as `invalid_input`. The fix exports `updateKitFields` from `schemas.ts`. The `update_kit` tool uses it plus `kit`, and checks with `updateKitInput.safeParse` in the handler. It throws `AppError("invalid_input")`.
- Finding 2: added `reorderKitModelsInput` (empty list allowed) in `schemas.ts`. The REST PUT route, the OpenAPI body for PUT, and `reorder_kit_models` use it. Add and remove keep `kitModelsInput` with a minimum of 1.
- Finding 3: no service change. Tests show another user gets a public kit, gets an unlisted kit by link, does not see an unlisted kit in a list, gets `building` from `download_kit` and a 202 from REST, and gets `not_found` for an unknown id. Kit visibility has only `public` and `unlisted`, so no private kit state exists. The service answer for a kit the viewer must not see is `not_found`, shown by the unknown id case.
- Finding 4: `Route` in `openapi.ts` has an optional `extra` map. The download entry declares 202 with the `Retry-After` header and the `{ status: "building" }` body, and 409 with the `{ status: "failed", reason }` body.
- Finding 5: the read-key denial test uses a read key of the kit owner. The non-owner checks stay.

### Spec deviations
- Finding 1 differs from the suggested `safeExtend`, for the reason above.

### Tradeoffs accepted
- `add_kit_models` with `models: []` is rejected by the MCP SDK as a plain-text error result, as for any SDK-level input failure. The test checks `isError`.

### Assumptions
- none

### Follow-ups for human
- Finding 3 asks for the service error for a "private kit". The kit visibility enum has no private value, so the test uses an unknown id. Confirm that this is the intended case.

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-kits.test.ts tests/integration/mcp.test.ts` -> 4 failed, 28 passed. `expected 'internal' to be 'invalid_input'` (update_kit), `expected 400 to be 200` (REST reorder with `[]`), MCP reorder with `[]` rejected with `Input validation error`, and OpenAPI `Cannot read properties of undefined (reading 'headers')`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-kits.test.ts tests/integration/mcp.test.ts tests/integration/rest-requests.test.ts` -> 3 files passed, 48 tests passed.
  - `pnpm lint` -> `Checked 253 files in 249ms. No fixes applied.`
  - `pnpm typecheck` -> passed.
- Root cause (bugfix only): `updateKitInput` refinement counted `kit` as a field after extension, and the SDK reports a refinement failure as plain text. An empty-list schema `min(1)` was shared by reorder.

