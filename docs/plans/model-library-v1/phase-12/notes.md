<!-- refract-shared-version: 4.1.13 -->

# Phase 12 Decision Notes

## Task 0 (carried debt and two coordinator-approved service additions)

### Decisions made
- `refract ask` approved `getUploadStatus(db, actor, modelIdOrSlug, uploadId)` in `src/server/services/files.ts`. It is read-only, owner or admin only, and returns status, kind, role, and validationReport. It returns no storage key and no URL. Test: `tests/integration/upload-status.test.ts`.
- `refract ask` approved `listMyModels(db, actor, {limit})` in `src/server/services/models.ts`. It returns id, slug, title, status, visibility, and updatedAt for the actor's non-deleted models, newest first, with a cap of 100. Test: `tests/integration/my-models.test.ts`.
- Phase 3 debt: `src/app/api/auth/[...all]/route.ts` answers 404 for every `/api/auth/api-key` path. Keys are created and revoked only through the service functions.
- Phase 10 `safe-next.ts`: `hidesUnsafeText` now runs on the normalized result.
- Phase 10 `seed-demo.ts`: a re-run calls `updateModel` for description, tags, and prompt, and deletes open (non-ready) GLB rows before it uploads again.
- Phase 10 `tag/[slug]/page.tsx`: uses the new `getTagBySlug`, which returns a tag only while a public ready model uses it. This keeps the old 404 behavior.
- Phase 10 `header.tsx`: one `getSession` call. The menu grants no access, so the actor lookup is gone. A banned user shows as signed out.
- Phase 11 `prompt-block.tsx` shows "Copy failed". `download-menu.tsx` shows a disabled "No files available" button. The console-error filter for `/upload?` is removed from `model-detail.spec.ts`.
- Phase 10 `browse.spec.ts`: the category test now asserts that every card on `/category/animal` shows "Animal".
- `react-hook-form` 7.93.0 is added to `package.json` and `pnpm-lock.yaml`. The plan pins this version. Each form has a small local resolver that runs the Phase 4 Zod schema. `@hookform/resolvers` is not a plan package, so it is not added.
- Both e2e specs that create public ready models (`upload.spec.ts`, `requests.spec.ts`) soft-delete them in `afterAll`. Without this, accumulated models push the demo models off the first 12 cards of `/`, and `browse.spec.ts` fails on a later run.

### Spec deviations
- These paths are outside the `Files` list. Each one is a debt item, an approved service addition, or the test for one of them: `src/server/services/files.ts`, `src/server/services/models.ts`, `src/server/services/tags.ts`, `src/app/api/auth/[...all]/route.ts`, `src/lib/safe-next.ts`, `src/server/db/seed-demo.ts`, `src/app/(site)/tag/[slug]/page.tsx`, `src/components/site/header.tsx`, `src/components/models/prompt-block.tsx`, `src/components/models/download-menu.tsx`, `tests/e2e/browse.spec.ts`, `tests/e2e/model-detail.spec.ts`, `tests/unit/safe-next.test.ts`, `tests/integration/auth-route.test.ts`, `tests/integration/tags.test.ts`, `tests/integration/seed-demo.test.ts`, `tests/integration/upload-status.test.ts`, `tests/integration/my-models.test.ts`.
- No test covers "Copy failed" or "No files available". `model-detail.spec.ts` may change only to remove the filter, so these two items have no new check.

### Tradeoffs accepted
- `getTagBySlug` joins public ready models, so it costs one query that the old code split between a list and a scan.
- A re-run of `seed:demo` embeds each ready demo model again. The test environment has no Voyage key, so this makes no external call there.

### Assumptions
- The `api-key` client paths are not used by any page in this app. A search of `src` found no caller.

### Follow-ups for human
- `src/components/site/user-menu.tsx` links to `/my-models`, which does not exist. The link belongs on `/dashboard`. The file is outside this phase file set.
- A model owner cannot remove an existing image or file. No service offers it.
- `listMyModels` has no cursor. A user with more than 100 models sees the newest 100.

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/upload-status.test.ts` -> `promise resolved "{ status: 'pending', kind: 'glb', ...}" instead of rejecting` and the report assertion failed against the inert stub. 2 failed.
  - GREEN: same command -> 1 file, 2 tests passed.
  - RED: `... tests/integration/my-models.test.ts` -> `expected [] to deeply equal [ 'Second', 'First' ]`. 2 failed.
  - GREEN: same command -> 2 passed.
  - RED: `... tests/integration/auth-route.test.ts` -> `expected 401 to be 404`. 1 failed, 2 passed.
  - GREEN: same file plus `api-keys.test.ts` -> 14 passed.
  - RED: `pnpm exec vitest run --project unit tests/unit/safe-next.test.ts` -> `expected '/%2fevil.com' to be '/'` for 3 new inputs.
  - GREEN: same command -> 21 passed.
  - RED: `... tests/integration/tags.test.ts` -> `expected null to be 'not_found'` for a tag with no public model.
  - GREEN: same command -> 12 passed.
  - RED: `... tests/integration/seed-demo.test.ts` -> `expected [ 'rejected', 'ready' ] to deeply equal [ 'ready' ]`.
  - GREEN: same file plus `search.test.ts` -> 17 passed.
- Root cause (bugfix only): safe-next, a rejected GLB row that stays after a failed seed run, and the open api-key paths each reproduce in the RED tests above. The fix changes the source of the bad value in each case.

## Task 1

### Decisions made
- `/upload` and `/models/[slug]/edit` share `ModelForm`. The file input is native, inside `GlbDropzone`, so keyboard users can pick a file. Drag and drop adds to it.
- The category combobox is a native input with a `datalist`. Any other text creates a category through `ensureCategory` when the model is saved.
- Files go from the browser to the presigned PUT URL (XHR for progress). The Next.js server only creates the upload and marks it complete.
- The browser captures a thumbnail with `model-viewer` `toBlob` and uploads it with role `thumbnail`. A failure is ignored, and the worker then renders one. DB check: all 3 e2e models have `thumbnail_media_id` and one ready `thumbnail` media row.
- The form polls `getUploadStatusAction` and `getModelProgressAction` every 1.5 s for up to 90 s. A rejected file shows `validationReport.reasons` in a `role="alert"` block.
- Anonymous visitors go to `/?signin=1&next=<encoded path>`. A model of another user shows the not found page on the edit route.
- Each field message links to its field with `aria-describedby`.

### Spec deviations
- none

### Tradeoffs accepted
- The component `chooseGlb` in the e2e spec clears and sets the file in a retry loop, because a choice before hydration is lost.

### Assumptions
- The upload id of a GLB identifies the model file row, so the status poll reads that row.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/upload.spec.ts tests/e2e/dashboard.spec.ts tests/e2e/requests.spec.ts --reporter=line` before any page existed -> `9 failed`. The upload tests failed on `waiting for getByLabel('GLB file')` and a 404 console error. The anonymous tests failed because the redirect did not happen.
  - GREEN: same command, final run -> `9 passed (55.5s)`.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `/dashboard` uses Base UI `Tabs` directly in the server page. The tabs are My models, My requests, and API keys.
- The key form shows the new key once in a dialog with a copy button. The key lives only in client state and is cleared when the dialog closes. The list shows only the stored prefix.
- The MCP example is rendered on the server with the origin of `BETTER_AUTH_URL` and the placeholder `<YOUR_API_KEY>`.
- Delete and revoke ask for confirmation in a dialog.

### Spec deviations
- The confirm dialogs use role `dialog`, not `alertdialog`, because `src/components/ui/dialog.tsx` has no alert variant.

### Tradeoffs accepted
- none

### Assumptions
- Expiry choices are 30, 90, and 365 days, or never. The service accepts 1 to 365 days and null.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: same Playwright command as Task 1 -> the dashboard tests failed because `/dashboard` did not exist.
  - GREEN: same command -> `9 passed`. The key test checks that the key is absent from `page.content()` after Done and after reload, that the prefix is shorter than the key and starts it, and that `GET /api/v1/models/{id}/download?format=glb` gives 200 before revoke and 401 after.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `/requests` filters by status with a `status` query value that a select writes with `router.replace`.
- The request form uses React Hook Form with `createRequestInput`. Claim, cancel, and fulfill call the Phase 7 service functions through server actions.
- The fulfill picker lists the ready models of the user from `listMyModels`.

### Spec deviations
- none

### Tradeoffs accepted
- A request shows "Your request" or "Community request", because the services return no requester name.

### Assumptions
- The category name comes from `listCategories`, matched by id.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: same Playwright command as Task 1 -> the requests tests failed because `/requests` did not exist.
  - GREEN: same command -> `9 passed`. The request test moves a request open, claimed, fulfilled and checks the database row.
- Root cause (bugfix only): none

## Task 4

### Decisions made
- `upload.spec.ts` covers the anonymous redirect, `cube.glb` with a title to a ready public model on `/`, a rejected file with its report, and an owner edit plus a not found for another user.
- `dashboard.spec.ts` covers the anonymous redirect, the key shown once, the revoked key, and My models with status, visibility, and delete.
- `requests.spec.ts` covers the anonymous redirect and open, claimed, fulfilled.

### Spec deviations
- none

### Tradeoffs accepted
- The tests insert a ready model by SQL for the user who fulfills a request, and for the My models check. This avoids a second upload.

### Assumptions
- The "visible on `/` within 60 seconds" check uses the ready status wait of 60 s, then loads `/`.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: see Task 1.
  - GREEN: Done When command `pnpm lint && pnpm typecheck` -> clean. `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/upload.spec.ts tests/e2e/dashboard.spec.ts tests/e2e/requests.spec.ts` -> `9 passed (55.5s)`. After the `afterAll` cleanup, `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e` was run twice, and the second run gave `23 passed (2.3m)`.
  - Other fresh counts: `pnpm test` 105 passed. Integration subset (auth-route, tags, files, my-models, seed-demo, upload-status, search, api-keys, models) 88 passed.
- Root cause (bugfix only): the early flaky failure came from a file choice before hydration. The same file did not raise a second change event. The fix in the spec clears the input first.

## Validation fix 1

### Decisions made
- Root cause of `pnpm build` exit 1: my Phase 12 change to `src/components/site/header.tsx` wrote `getAuth().api.getSession({ headers: await headers() })`. JavaScript evaluates `getAuth()` before `await headers()`. `getAuth()` reads the environment, which the build does not have, and the prerender of `/` failed. The old code called `headers()` first, which made the page dynamic and skipped prerender. The fix awaits `headers()` into a variable before `getAuth()`.
- The first full `pnpm test:e2e` run after the fix had 3 failures that are test bugs, not app bugs. `upload.spec.ts` used one fixed user, and repeated runs reached the service cap `USER_DAILY_UPLOADS` of 50 uploads for 24 hours ("Daily upload limit reached"). The spec now uses a new user email for each run. `dashboard.spec.ts` picked a model with `limit 1` and no `deleted_at is null`, and chose a soft-deleted model that gave 404 on download. The query now filters deleted models.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- The Coordinator build has no environment variables. My shell has none of `DATABASE_URL`, `S3_BUCKET`, or `IP_HASH_SALT` (count 0), so my `pnpm build` run reproduces that condition.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: Coordinator `pnpm build` -> exit 1, `ZodError` from `src/lib/env.ts:46` via `src/server/auth/auth.ts:78` via `src/components/site/header.tsx:10`, "Export encountered an error on /(site)/page".
  - GREEN: `pnpm build` -> exit 0 after the header fix.
  - RED: `pnpm test:e2e` -> 3 failed, 20 passed (download 404 in `dashboard.spec.ts`, "Daily upload limit reached" in `upload.spec.ts`).
  - GREEN: `pnpm test:e2e` -> 23 passed (2.1m).
- Verification Checks, each run once, from `/home/ngosi/projects/tripo3d`:
  - `pnpm install --frozen-lockfile` -> Already up to date.
  - `pnpm lint` -> clean, 186 files.
  - `pnpm typecheck` -> clean.
  - `pnpm test` -> 12 files, 105 tests passed.
  - `docker compose -f compose.test.yaml up -d --wait` -> services healthy.
  - `pnpm test:integration` -> 25 files, 261 tests passed.
  - `pnpm build` -> exit 0 (run after the header fix; the later edits changed only test files).
  - `docker compose --env-file .env.example config --quiet` -> exit 0.
  - `pnpm e2e:install` -> done.
  - `pnpm test:e2e` -> 23 passed.
- Root cause (bugfix only): shown above.
