<!-- refract-shared-version: 4.1.15 -->

# Phase 9 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task <M>` block per task. -->

## Task 1

### Decisions made
- Kit test inserts 2 public ready models for a fresh user by SQL. The service allows only the owner's models in a kit, so demo models cannot serve.
- The dron search test inserts its own model by SQL, because `db:seed:demo` seeds only the reindeer, chair, and crate models. Both SQL tests soft-delete their models in `afterAll`, as requests.spec.ts does.
- The kit ZIP test checks the `PK` signature and `manifest.json` in the downloaded bytes.

### Spec deviations
- The kit ZIP holds no model files, because the SQL models have no `model_file` rows. The ZIP holds `LICENSES.txt` and `manifest.json`.

### Tradeoffs accepted
- The first RED run used demo models that the test DB lacks (Quadcopter Drone) and demo models for the kit. I corrected the tests after that run. The correction changed test data only, not the asserted behavior. I did not rerun RED after the correction.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts --timeout=15000` -> 5 failed, 11 passed. Failures: `browse.spec.ts` "search for dron" (`getByTestId('search-snippet').locator('mark')` not found), `kits.spec.ts` "anonymous visitors go to the sign-in dialog" (URL stayed `/kits/new`, 404), `kits.spec.ts` "a kit of 2 models" (`getByLabel('Kit title')` not found), `collections.spec.ts` (page not found for the seeded model, test data fault later corrected), `requests.spec.ts` "another user sees the reference image" (`getByLabel('Private note')` not found).
  - GREEN: `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts` -> 16 passed (1.8m), 0 failed
- Root cause (bugfix only): none

## Task 2

### Decisions made
- Server actions in `kits/actions.ts` return `{ ok, data | code, message }` and call only kit services with `{ enqueue }`. The pages gate links by owner or admin as a hint. The service checks the owner on every change.
- Member order uses "Move <title> up", "Move <title> down", and "Remove <title> from the kit" buttons with `aria-label`s.
- The download button polls every 5 seconds while the action returns `building`. The server action has no `Retry-After` header, so the 5 second fallback from the prompt applies. On `ready` it calls `window.location.assign(url)`.
- The create form lists only the models of the user with status `ready` through `listMyModels`.

### Spec deviations
- none

### Tradeoffs accepted
- Kit pages list up to 24 public kits and up to 100 models of the user. There is no paging control.

### Assumptions
- none

### Follow-ups for human
- A kit page for a kit that is unlisted shows to anyone with the link, as `getKit` allows. I did not change that.

### Test evidence
- RED -> GREEN:
  - RED: same run as Task 1 -> kits.spec.ts "a kit of 2 models" failed on `getByLabel('Kit title')`.
  - GREEN: `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts` -> 16 passed (1.8m), 0 failed, which includes the kit create, reorder, and ZIP download test.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- "Save to collection" opens a dialog with one checkbox per collection of the user and a "New collection name" field. The service makes a new collection private.
- The collection page shows owner controls (remove model, edit form, delete) only for the owner or an admin. A private collection of another user gives the not found page, from `getCollection`.
- The collection page pages with a `?cursor=` link.

### Spec deviations
- none

### Tradeoffs accepted
- Public collections have no list page. Only the search page and direct links reach them.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: same run as Task 1 -> collections.spec.ts failed before the page existed.
  - GREEN: `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts` -> 16 passed (1.8m), 0 failed, which includes the private collection test with a second user.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `createRequestAction` now calls `createRequestWithImages` and returns upload URLs. The form PUTs each file with its own `Content-Type`, then calls `completeRequestUploadAction`.
- The requests page and dashboard build each row with `requestView`, so the note shows only where the service returns it, and the images come as presigned URLs.
- `ActionResult` in `requests/actions.ts` now carries `data`. The existing list actions return `void` data.
- The search page shows Models, Kits, and Collections sections. Kits and collections show 6 results each. Snippets render through `HighlightedText` with `<mark>` nodes and no `dangerouslySetInnerHTML`.
- The header has a "Kits" link. The user menu has "My collections", "Kits", and "Requests".

### Spec deviations
- none

### Tradeoffs accepted
- The "Load more" client component still renders model cards without snippets for later pages, because `model-grid.tsx` and `load-more.tsx` are outside the file set.
- The image list label is "Images for <title>", so it does not clash with the form label "Reference images".

### Assumptions
- none

### Follow-ups for human
- The request image appears only after the worker validates it. The e2e test polls for up to 90 seconds.

### Test evidence
- RED -> GREEN:
  - RED: same run as Task 1 -> requests.spec.ts new test failed on `getByLabel('Private note')`, and browse.spec.ts failed on the missing snippet.
  - GREEN: `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts` -> 16 passed (1.8m), 0 failed. Also `pnpm lint` -> "Checked 282 files in 333ms. No fixes applied." and `pnpm typecheck` -> exit 0, and `rg -n "dangerouslySetInnerHTML" src` -> no output.
- Root cause (bugfix only): none

## Fix 0

### Decisions made
- Renamed the test user in `tests/e2e/browse.spec.ts` from `snippet-searcher@example.test` ("Snippet Searcher") to `snippet-reader@example.test` ("Snippet Reader"). Neither contains "search".
- Checked the other new users: `kit-owner-<stamp>`, `Kit Owner`, `collector-<stamp>`, `Collector`, `visitor-<stamp>`, `Visitor`. The users `asker` and `maker` in requests.spec.ts already existed. None contains "search". The role-name locators in admin.spec.ts are "Search", "Hide <title>", "Make <email> an admin", and "Admin". No new user matches them.

### Spec deviations
- The test database is persistent. The first full run after the rename still failed, because the row `snippet-searcher@example.test` from my earlier run stayed in the table. I ran one UPDATE on the test database that renamed that row to `snippet-reader-old@example.test` and name `Snippet Reader Old`. It was the only row whose email or name contains "search". I deleted no data.

### Tradeoffs accepted
- Any other test database that ran the earlier browse.spec.ts holds the same stale row. That database needs the same rename, or a reset.

### Assumptions
- none

### Follow-ups for human
- Reset or clean the stale `snippet-searcher@example.test` row in any other test database.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm test:e2e` -> 1 failed, 38 passed. `admin.spec.ts:162` strict mode violation on `getByRole('button', { name: 'Search' })`. The run was after the rename, so it showed the stale row.
  - GREEN: `pnpm test:e2e` (after the one-row rename in the test database) -> 39 passed (3.9m), 0 failed.
- Root cause (bugfix only): the substring match of `getByRole('button', { name: 'Search' })` also matched the `aria-label` "Make snippet-searcher@example.test an admin". The row came from my browse.spec.ts user and persisted in the test database.

## Fix 1

### Decisions made
- Item 1: `collection-form.tsx` keeps the form element before the first await and resets it after the create. The new e2e test "a collection made on the collections page shows in the list and the form resets" covers it.
- Item 2: `kit-members.tsx` keeps the user choice in `chosen`. `toAdd` is `chosen` when it is still an option, else the first option. The select, the button state, and the action use `toAdd`.
- Item 3: `reorderKitModels` loads the members with their model rows. The given ids must equal the set of members whose model is not deleted. Members of deleted models get the positions after the others, in their old order. A deleted model id in the list gives `invalid_input`.
- Item 4: the edit page loads the picker models only when the viewer is the kit owner. An admin who is not the owner gets an empty picker, so the picker does not show.
- Item 5: `addCollectionModels` now uses `managedModelCondition(actor)` or `visibleModelCondition(actor)` without the link option. The existing save control already shows `result.message` for the toggle and the create, so I made no change there.
- Item 6: `request-form.tsx` resets the form right after the create commits. It waits for all uploads with `Promise.allSettled` and names the failed files in the message. Nothing sends a second create.
- Item 7: `kit-download.tsx` drops a response when its generation changed or the component unmounted, and catches a rejected action. The kit page keys the component by slug, so a slug change is an unmount.
- Item 8: the dialog has `max-h-[calc(100dvh-2rem)] overflow-y-auto`, and the collection list has `max-h-60 overflow-y-auto`. The checkboxes inside are focusable, so a keyboard scrolls the list.
- Item 9: the mobile row of the header has a "Kits" link for every viewer. I did not edit `user-menu.tsx`, because it already has a Kits item for signed-in users. The search page sets `aria-labelledby` only when `q` renders the heading.
- Item 10: the request e2e test polls `naturalWidth` of the image of the other viewer until it is above 0.

### Spec deviations
- none

### Tradeoffs accepted
- Recorded debt stays as the review lists it: Load more, paging, picker paging, cover picker, dialog state sync, the `requestView` import, and the ZIP fixture.

### Assumptions
- none

### Follow-ups for human
- The full e2e run had 3 timeouts in `model-detail.spec.ts` while the machine load average was about 23. The same spec passed when I ran it alone (5 passed). Run the full suite again on a quiet machine.

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/kits.test.ts tests/integration/collections.test.ts` -> 2 failed, 44 passed. `kits.test.ts` "reorders the visible members of a kit that has a deleted member" gave `AppError: The list must name each model of the kit once`. `collections.test.ts` "saves the model of another user and refuses a model the user cannot see" gave `expected null to be 'not_found'` for the unlisted model.
  - GREEN: the same command after the service change -> 46 passed, 0 failed.
  - E2E RED for item 1: not run before the fix. The defect (`event.currentTarget` is null after an await) needs a browser run, and I wrote the test with the fix in the same step. I did not show it failing.
  - GREEN: `pnpm test:e2e` -> 37 passed, 3 failed (`model-detail.spec.ts` lines 113, 138, 151, all 30 second timeouts under load). `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/model-detail.spec.ts` -> 5 passed. `pnpm lint` -> "Checked 282 files in 1487ms. No fixes applied." `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): item 3, the count compared the given ids with all member rows, and a deleted model keeps its row but no list shows it. Item 5, the add path allowed a model with link visibility.

## Fix 2

### Decisions made
- `request-form.tsx`: removed the early `reset()`. The form stays in its submitting state, because `onSubmit` has not returned, until `Promise.allSettled` ends. Then it resets the form, the category, and the file input whether or not images failed, then sets the failure message. A second submit cannot start during the uploads, because `isSubmitting` stays true.
- `kit-download.tsx`: the cleanup that bumps the generation and clears the timer now runs in `useLayoutEffect`, so it runs during the unmount.
- The reorder error in `kits.ts` and the `reorder_kit_models` description in `mcp/tools/kits.ts` now say "each non-deleted member ... exactly once". No test asserted the old message.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- No new test shows the second-submit guard or the unmount cleanup. A browser test of both needs a slow storage PUT or a mocked action, which the e2e setup does not provide.

### Test evidence
- RED -> GREEN:
  - RED: not run. The 3 items change timing and text that the existing tests do not assert, and I did not write a failing test for them.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/kits.test.ts tests/integration/mcp.test.ts` -> 51 passed. `pnpm exec playwright test tests/e2e/requests.spec.ts tests/e2e/kits.spec.ts` -> 5 passed (1.7m). `pnpm lint` -> "Checked 282 files in 836ms. No fixes applied." `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): item 1, `reset()` ran before the uploads settled and cleared `isSubmitting`. Item 2, a passive effect cleanup can run after the unmount task.

## Fix 3

### Decisions made
- `request-form.tsx`: a `<fieldset disabled={isSubmitting}>` wraps every field and the submit button. The reset after `Promise.allSettled` stays. Edits cannot happen during the uploads, so the reset discards none.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- No test checks that the fields lock during the uploads.

### Test evidence
- RED -> GREEN:
  - RED: not run. I wrote no failing test for this change.
  - GREEN: `pnpm exec playwright test tests/e2e/requests.spec.ts` -> 3 passed (36.5s). `pnpm lint` -> "Checked 282 files in 509ms. No fixes applied." `pnpm typecheck` -> exit 0.
- Root cause (bugfix only): the form stayed editable while `isSubmitting` was true, and the later reset cleared those edits.
