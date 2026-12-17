<!-- refract-shared-version: 4.1.15 -->

# Phase 7 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- Wrote 19 service tests in `tests/integration/collections.test.ts`. They cover private and unlisted reads, hidden and deleted members, unhide, duplicate adds, ownership, read-only keys, paging, counts, and `listCollectionsForModel`.
- Added inert stubs in `src/server/services/collections.ts` that throw `not implemented`, so RED fails on behavior and not on import.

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
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts` -> 19 failed of 19, each with `Error: not implemented` from the stub. The first run, with no module, was an import error and does not count as RED.
  - GREEN: see Task 2.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- Schema: enum `collection_visibility`, tables `collection` and `collection_item`. Migration `drizzle/0004_friendly_robbie_robertson.sql` came from `pnpm db:generate`.
- Default visibility of a new collection is `private`, the safest choice. DESIGN.md names no default.
- A collection is addressed by id only. DESIGN.md gives the table no slug.
- A private collection is `not_found` for non-owners on read and on write, so a write probe leaks no existence. A public or unlisted collection gives `forbidden` to a non-owner write.
- Members use `or(managedModelCondition, visibleModelCondition)` on read, as `getKit` does. Add uses `managedModelCondition` or `visibleModelCondition(actor, { link: true })`, and a model that the actor cannot see gives `not_found`.
- Remove skips the visibility rule, so an owner can remove a hidden model.
- Member list order is newest added first, with a keyset cursor on `(added_at, model_id)`.
- Item count in `listMyCollections` uses one grouped query per page. A correlated subquery rendered `collection.id` unqualified and matched `model.id`, so the count was 0.
- `modelRefCondition` is copied from `kits.ts`, because `kits.ts` is outside the allowed paths and not exported.
- Added schemas `createCollectionInput`, `updateCollectionFields`, `updateCollectionInput`, `collectionModelsInput`, `listCollectionsQuery`, and bucket `collectionWrite` (120 per hour).

### Spec deviations
- none

### Tradeoffs accepted
- The copied `modelRefCondition` duplicates 10 lines. A later phase can export the one in `kits.ts`.

### Assumptions
- An item row that points to a model of another owner is allowed. DESIGN.md says a collection holds any visible model.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts` -> 19 failed of 19 (`not implemented`).
  - GREEN: same command -> first real run 17 passed, 2 failed. One failure came from my test: an unhide restores `draft` when no ready GLB exists, so the test now inserts a ready GLB row. The other was the correlated count bug above. After both fixes: 19 passed of 19.
- Root cause (bugfix only): count 0 instead of 2. Drizzle renders columns without a table prefix in a single-table select, so `collection_item.collection_id = collection.id` became `... = id` and bound to `model.id`.

## Task 3

### Decisions made
- MCP tools `create_collection`, `update_collection`, `delete_collection`, `get_collection`, `list_my_collections`, `add_collection_models`, `remove_collection_models` in `src/server/mcp/tools/collections.ts`, registered in `server.ts`. `update_collection` checks the refinement in the handler, as `update_kit` does.
- REST: `GET` and `POST /collections`, `GET`, `PATCH`, `DELETE /collections/{id}`, `POST` and `DELETE /collections/{id}/models`. `GET /collections` lists the caller's own collections and needs a key with `read`. `GET /collections/{id}` is public.
- Added 7 OpenAPI entries and the 7 paths to the list in `rest-requests.test.ts`.
- Added inert route stubs that return 501 before the real routes, so RED failed on status codes.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- `GET /collections` returns only the caller's collections. Public collection discovery belongs to the search phase.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-collections.test.ts tests/integration/mcp.test.ts tests/integration/rest-requests.test.ts` -> 13 failed, 39 passed. Failures: `expected 501 to be 201`, tool list mismatch, and the OpenAPI path list.
  - GREEN: same files plus `collections.test.ts` -> 4 files, 71 passed.
- Root cause (bugfix only): none

## Final checks
- `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts tests/integration/rest-collections.test.ts tests/integration/mcp.test.ts` -> 3 files, 55 passed.
- `pnpm lint` -> 260 files, no fixes, no errors.
- `pnpm typecheck` -> no errors.

## Fix 1

### Decisions made
- Item 1: `getCollection` reads the row, the owner, and the members in one `repeatable read` transaction. Presigning runs after the commit.
- Item 2: `addModelsTx` returns whether `onConflictDoNothing().returning()` gave a row. `changeMembers` touches `updatedAt` and audits only on a change. Remove follows the same rule: it counts the rows that `delete ... returning` gives.
- Item 3: `lockManagedCollection` selects the row `FOR UPDATE` in the write transaction. A missing row, or a private row of another user, gives `not_found`. A non-manager gives `forbidden`. `updateCollection`, `addCollectionModels`, and `removeCollectionModels` use it before any write or audit. The post-commit detail read is unchanged.
- Item 4: `normalizeRefs` lowercases UUID refs and removes duplicates. Slugs stay as they are. Add and remove use it.
- Item 5: `updateCollection` throws `invalid_input` for an input with no defined field, before the load, the rate limit, and any write.
- Item 6: `listCollectionsForModel` sets `contains` only when the model passes `memberVisibleCondition(actor)` and is not deleted. It uses separate queries, because a correlated subquery loses table prefixes in a single-table select (see Task 2).
- Item 7: added a test for a member whose model changes to `processing`.

### Spec deviations
- none

### Tradeoffs accepted
- Items 1 and 3 are races. I wrote no failing test for them, because a test needs a commit between two statements of one call. The code follows the requested design. Item 7 passed before the fix, because `visibleModelCondition` already filters on `ready`. The test only adds coverage.

### Assumptions
- A no-op remove also writes no audit entry and no `updatedAt` change. The review named only the add path.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts` -> 4 failed, 20 passed. Failures: updatedAt changed on a no-op add (`expected ...:51.606Z to deeply equal ...:51.590Z`), uppercase UUID add gave `Model not found`, empty update gave `No values to set` (not `invalid_input`), and `contains` stayed true for a hidden model.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts tests/integration/rest-collections.test.ts tests/integration/mcp.test.ts` -> 3 files, 60 passed.
  - `pnpm lint` -> 260 files, no fixes, no errors. `pnpm typecheck` -> no errors.
- Root cause (bugfix only): item 2 and item 5 wrote and audited on every call, because the code did not check the insert result or the input. Item 4 failed because the `found.find` match compared the raw ref with the lowercase id from Postgres.

## Fix 2

### Decisions made
- Item 1: `deleteCollection` calls `lockManagedCollection` in the delete transaction before the delete and the audit entry. A row that another transaction deleted gives `not_found`.
- Item 2: `listCollectionsForModel` runs one query. `contains` is an `exists` subquery that joins `collection_item` to `model` and applies `memberVisibleCondition(actor)`. An inner join with `user` makes Drizzle prefix each column. Without it, `collection.id` rendered unqualified and bound to `model.id` (the cause seen in Task 2).
- Item 3: the guard in `updateCollection` checks only `name`, `description`, and `visibility`.

### Spec deviations
- none

### Tradeoffs accepted
- The `user` join in item 2 only forces column prefixes, as `listKits` does.

### Assumptions
- none

### Follow-ups for human
- Items 1 and 2 are races. I wrote no failing test for them, as in Fix 1. The existing `listCollectionsForModel` tests, including the hidden-model case, pass on the new query.

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts` -> 1 failed, 24 passed. Failure: `Error: No values to set` for `{ name: undefined, extra: "x" }`, not `invalid_input`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/collections.test.ts tests/integration/rest-collections.test.ts tests/integration/mcp.test.ts` -> 3 files, 61 passed.
  - `pnpm lint` -> 260 files, no fixes, no errors. `pnpm typecheck` -> no errors.
- Root cause (bugfix only): the guard counted every own property of the input, so an undefined `name` plus an extra key passed it, and Drizzle then found no values to set.
