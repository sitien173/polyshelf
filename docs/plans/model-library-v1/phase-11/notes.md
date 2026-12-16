<!-- refract-shared-version: 4.1.13 -->

# Phase 11 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task <M>` block per task. -->

## Task 1

### Decisions made
- Coordinator approved option B through `refract ask`: a new service `getModelViewUrl(db, storage, viewer, idOrSlug)` in `src/server/services/models.ts`. It reuses `loadVisibleModel` (the access logic of `getModel`), presigns only the ready GLB for 900 seconds, writes no `download_event`, does not change `download_count`, and returns null without a ready GLB. Options A and C were rejected.
- `ModelViewer` loads `@google/model-viewer` with `import()` inside an effect, so the element code stays in a chunk that only `/models/[slug]` references. Checked: the chunk with `ModelViewerElement` appears only in `(site)/models/[slug]/page_client-reference-manifest.js`.
- Auto-rotate follows `prefers-reduced-motion` through `matchMedia`. Fullscreen uses the Fullscreen API on the frame element.
- `MediaStrip` keeps the viewer mounted and hides it while an image shows, so the GLB does not reload when the user returns to 3D.
- Added `tests/integration/model-view-url.test.ts` (approved by the Coordinator).

### Spec deviations
- `src/server/services/models.ts` and `tests/integration/model-view-url.test.ts` are outside the prompt file set. The Coordinator approved both in the `refract ask` answer.

### Tradeoffs accepted
- The GLB URL is presigned at page render and lasts 900 seconds. A visitor who keeps the tab open longer needs a reload.

### Assumptions
- The S3 public endpoint allows cross-origin GET from the app origin. The e2e test confirms `model-viewer.loaded === true` with the test stack.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/model-view-url.test.ts` with an inert stub returning null -> `TypeError: .toMatch() expects to receive a string, but got object` and `AssertionError: expected null to be an instance of AppError`; 2 failed, 1 passed.
  - GREEN: same command after the implementation -> 3 passed (1 file).
- Root cause (bugfix only): none

## Task 2

### Decisions made
- Info panel order: owner, title, description, tag chips (links to `/tag/[slug]`), `DownloadMenu`, reference images, `PromptBlock`, Notes (only when non-empty), `ModelInfo`, Report button.
- `ModelInfo` shows "Unknown" for a stat the worker did not record. `formatBytes` lives in `model-info.tsx` and `DownloadMenu` imports it.
- `ReportDialog` uses a native `<select>` and `<textarea>` with `useState`, per the simplicity rule.

### Spec deviations
- none

### Tradeoffs accepted
- Reference images appear in the strip and in the info panel, because task-1 and task-2 both name them.

### Assumptions
- The notes field shows to every visitor who can see the model, as DESIGN.md "Web UI" lists Notes in the panel.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec playwright test tests/e2e/model-detail.spec.ts` with `page.tsx` moved out of the tree -> 5 failed; `expect(locator).toBeVisible() failed` for heading level 1 "Cute Reindeer with Red Scarf", `element(s) not found`. The first attempt without `PLAYWRIGHT_BROWSERS_PATH=0` failed on `browserType.launch` and is not counted as RED.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/model-detail.spec.ts` -> 5 passed.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `downloadAction` validates the format against `fileKind.enumValues` and calls `createDownload` with `getWebActor()`, so the event channel is `web`. `reportAction` rejects an anonymous actor and details over 2000 characters, then calls `createReport`. Both return `{ error: AppErrorCode }` for an `AppError` and `internal` for any other error.
- Anonymous Download and anonymous Report open `SignInDialog` with `next` set to `/models/[slug]`.
- `RelatedModels` takes the actor from the page and calls `relatedModels` with limit 6. It renders nothing when the list is empty.
- `generateMetadata` uses the model title and the description cut to 160 characters. A React `cache` wrapper shares one load between metadata and page. A `not_found` error calls `notFound()`.

### Spec deviations
- none

### Tradeoffs accepted
- `ModelCard` keeps `prefetch={false}`. The file is outside the allowed paths.

### Assumptions
- none

### Follow-ups for human
- The header Upload link prefetches `/upload`, which answers 404 until a later phase builds it. The new spec ignores console errors whose URL contains `/upload?`. Remove that filter when the upload page exists.
- The Coordinator may enable `prefetch` on `ModelCard` now that the page exists.

### Test evidence
- RED -> GREEN:
  - RED: same RED run as Task 2. Tests 2 and 3 failed because the sign-in dialog and the menu never appeared on the missing page.
  - GREEN: same GREEN run as Task 2. Anonymous Download shows the dialog and fires 0 download events. Signed-in Download adds 1 `download_event` row with channel `web`.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- The spec reads slug, prompt, and description from the database, because the seeded values differ from `seed-demo.ts` text in the repository. It waits for `customElements.get("model-viewer")` before clicking, so the click happens after hydration. An earlier run clicked too early and failed.
- Test 1 waits for `model-viewer.loaded === true`. Test 3 reads the downloaded file and checks that the first 4 bytes are `glTF`. Test 5 checks that one `model_report` row exists after submit.

### Spec deviations
- none

### Tradeoffs accepted
- The spec uses `pg` directly for row counts. `pg` is an installed dependency.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: see Task 2 RED. A first GREEN attempt failed 4 of 5 tests for test defects (stale prompt constant, ambiguous button names, `/upload` 404 console error, one early click). Each defect was fixed in the spec, not in production code.
  - GREEN: `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/model-detail.spec.ts` with `PLAYWRIGHT_BROWSERS_PATH=0` -> 5 passed (final state). `pnpm lint && pnpm typecheck` -> no errors.
- Root cause (bugfix only): none
