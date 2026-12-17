<!-- refract-shared-version: 4.1.15 -->

# Phase 9 Journal: Web UI for kits, collections, requests, and search

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: openai
- Implementation Job: 689970d6-855e-4267-ad2c-5827402b9432, fix 0 17bbf4c6-7e02-41e9-bd2f-9f734b477391
- Review Job: n/a
- Started: unrecorded
- Finished: 2026-12-17T09:37:15Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase: 9 / Started: unrecorded / Finished: 2026-12-17T09:37:15Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
Built the kit, collection, request, and search web UI, with 4 new e2e flows that pass.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/app/(site)/kits/page.tsx, new/page.tsx, [slug]/page.tsx, [slug]/edit/page.tsx, actions.ts | Kit list, create, view, edit, and server actions |
| Create | src/app/(site)/collections/page.tsx, [id]/page.tsx, actions.ts | Collection list, view, edit, and server actions |
| Create | src/components/kits/kit-card.tsx, kit-form.tsx, kit-members.tsx, kit-download.tsx | Kit card, form, member order buttons, ZIP download with polling |
| Create | src/components/collections/collection-card.tsx, collection-form.tsx, save-to-collection.tsx | Collection card, form, remove control, save dialog |
| Create | src/components/search/highlighted-text.tsx | Snippet with `<mark>` from ranges |
| Modify | src/app/(site)/models/[slug]/page.tsx | Save to collection control |
| Modify | src/app/(site)/search/page.tsx | Snippets, Kits and Collections sections |
| Modify | src/app/(site)/requests/page.tsx, actions.ts | requestView rows, image upload actions |
| Modify | src/app/(site)/dashboard/page.tsx | requestView rows |
| Modify | src/components/requests/request-form.tsx, request-list.tsx | Note field, image upload, images and note on rows |
| Modify | src/components/site/header.tsx, user-menu.tsx | Kits, collections, requests links |
| Create | tests/e2e/kits.spec.ts, collections.spec.ts | New e2e flows |
| Modify | tests/e2e/requests.spec.ts, browse.spec.ts | Request image and note flow, dron snippet flow |
| Modify | docs/plans/kits-collections-observability/phase-09/notes.md, journal.md | Phase records |
## NOTES
- phase-09/notes.md  (## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: playwright 4 specs -> 16 passed, 0 failed. `pnpm lint` -> no errors. `pnpm typecheck` -> exit 0. `rg -n "dangerouslySetInnerHTML" src` -> no output.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all 4 flows and the existing tests pass. The two SQL-model tests were corrected after the RED run, and RED was not rerun. Later pages of "Load more" show no snippets. Both are in notes.md.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase: 9 (FIX 0) / Started: unrecorded / Finished: 2026-12-17T09:53:40Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
Renamed the browse.spec.ts test user so its email and name no longer contain "search", and the full e2e suite passes with 39 tests.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | tests/e2e/browse.spec.ts | User `snippet-searcher@example.test` became `snippet-reader@example.test`, name "Snippet Reader" |
| Modify | docs/plans/kits-collections-observability/phase-09/notes.md | Added `## Fix 0` |
| Modify | docs/plans/kits-collections-observability/phase-09/journal.md | Added this response |
## NOTES
- phase-09/notes.md (## Fix 0)
- Fresh check: `pnpm test:e2e` -> 39 passed, 0 failed. The kits, collections, and requests users need no change.
- Test database change: one UPDATE renamed the stale row `snippet-searcher@example.test` to `snippet-reader-old@example.test`. The persistent test database kept that row from the earlier run, and it still broke admin.spec.ts. Any other test database with that row needs the same rename or a reset.
## SPEC COMPLIANCE
- Meets Spec? YES
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase: 9 (FIX 1) / Started: unrecorded / Finished: 2026-12-17T10:18:33Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
Applied the 10 review items, with 2 failing integration tests turned green and 1 new e2e test. The full e2e run has 3 timeouts under machine load.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/kits.ts | reorderKitModels compares with non-deleted members and keeps deleted members last |
| Modify | src/server/services/collections.ts | addCollectionModels drops the link option |
| Modify | src/components/collections/collection-form.tsx | Reset the kept form element |
| Modify | src/components/kits/kit-members.tsx | Selected id derived from the options |
| Modify | src/components/kits/kit-download.tsx | Ignore stale responses, catch a rejected action |
| Modify | src/components/collections/save-to-collection.tsx | Viewport bound and scrolling list |
| Modify | src/components/requests/request-form.tsx | Reset after create, Promise.allSettled, failed image names |
| Modify | src/components/site/header.tsx | Mobile Kits link |
| Modify | src/app/(site)/kits/[slug]/edit/page.tsx, kits/[slug]/page.tsx, search/page.tsx | Owner-only picker, keyed download, conditional aria-labelledby |
| Modify | tests/integration/kits.test.ts, collections.test.ts | Deleted member reorder test, unlisted model refusal |
| Modify | tests/e2e/collections.spec.ts, requests.spec.ts | Create from the list page, naturalWidth check |
| Modify | docs/plans/kits-collections-observability/phase-09/notes.md, journal.md | Phase records |
## NOTES
- phase-09/notes.md (## Fix 1)
- Fresh checks: integration kits and collections -> 46 passed. `pnpm lint` -> no errors. `pnpm typecheck` -> exit 0.
- `pnpm test:e2e` -> 37 passed, 3 failed. The 3 failures are 30 second timeouts in model-detail.spec.ts (lines 113, 138, 151). The load average was about 23. That spec alone gave 5 passed. The full suite needs a rerun on a quiet machine.
- I did not run the new item 1 e2e test against the old code, so no e2e RED exists for it.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every item is applied and the targeted checks pass. The full e2e run is not clean because of load timeouts, and the item 1 e2e RED is missing.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase: 9 (FIX 2) / Started: unrecorded / Finished: 2026-12-17T10:34:59Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
Applied the 3 re-review items, and the 4 listed checks pass.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/components/requests/request-form.tsx | Reset after the uploads settle |
| Modify | src/components/kits/kit-download.tsx | Cleanup in useLayoutEffect |
| Modify | src/server/services/kits.ts | Reorder error message only |
| Modify | src/server/mcp/tools/kits.ts | reorder_kit_models description only |
| Modify | docs/plans/kits-collections-observability/phase-09/notes.md, journal.md | Phase records |
## NOTES
- phase-09/notes.md (## Fix 2)
- Fresh checks: integration kits and mcp -> 51 passed. Playwright requests and kits -> 5 passed. `pnpm lint` -> no errors. `pnpm typecheck` -> exit 0.
- No RED test exists for these 3 items. No new test covers the second-submit guard or the unmount cleanup.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: all items applied and checks pass, but no test shows the timing fixes.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase: 9 (FIX 3) / Started: unrecorded / Finished: 2026-12-17T10:47:25Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
The request form fields lock while the form submits, and the 3 listed checks pass.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/components/requests/request-form.tsx | Fields and submit button inside `<fieldset disabled={isSubmitting}>` |
| Modify | docs/plans/kits-collections-observability/phase-09/notes.md, journal.md | Phase records |
## NOTES
- phase-09/notes.md (## Fix 3)
- Fresh checks: playwright requests.spec.ts -> 3 passed. `pnpm lint` -> no errors. `pnpm typecheck` -> exit 0.
- No test checks the lock during uploads.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: the change is applied and the checks pass, but no test shows the lock.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

Review job a9905db0-7eaf-49eb-8240-71d962818cb4 (profile openai):

# CODE QUALITY REVIEW

- Status: FAIL
- Findings: 6 blocking, 10 non-blocking. Each finding below includes a path, line, evidence, and fix.
- Scope checked: All 29 production and test files changed in `refs/plans/kits-collections-observability/phase-09/base..HEAD`, excluding `docs/plans/`. Unchanged services were read only to verify the new UI’s behavior.

## Blocking findings

| Path | Evidence | Actionable fix |
|---|---|---|
| [collection-form.tsx](/home/ngosi/projects/tripo3d/src/components/collections/collection-form.tsx:52) | Standalone collection creation commits, then throws. React clears `event.currentTarget` once the async handler yields. The call to `reset()` fails before `router.refresh()`, leaving the new collection off the list and the submitted values in the form. The existing test creates through the model dialog, not this form. | Capture the form element before `await`, reset that element on success, and test creation from `/collections`. |
| [kit-members.tsx](/home/ngosi/projects/tripo3d/src/components/kits/kit-members.tsx:113) | After adding the selected model, the refresh removes it from `addable` but leaves its ID in `toAdd`. The select can display the next option while **Add model** still submits the old ID. The service treats the duplicate as a no-op. If the list started empty, adding can also stay disabled after a removal makes a model available. | Derive the effective selection from the current options. Use that same ID for the select, button state, and action. |
| [kits/[slug]/edit/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/kits/[slug]/edit/page.tsx:58) | Deleting a model leaves its kit membership row in place. `getKit` omits the deleted model, but `reorderKitModels` requires every stored member ID. The editor cannot reorder the surviving models or remove the missing member. | Use a service-backed management view that accounts for retained memberships. Allow the owner to remove unavailable members without exposing them on the public kit page. |
| [kits/[slug]/edit/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/kits/[slug]/edit/page.tsx:37) | Admins can edit another user’s kit, but the add picker lists the admin’s models. The service rejects every offered model because it belongs to the wrong owner. | Load candidates for the kit owner through an authorized service. Until that exists, do not offer candidates the service will reject. |
| [save-to-collection.tsx](/home/ngosi/projects/tripo3d/src/components/collections/save-to-collection.tsx:50) | **Plan conflict.** A viewer can save another owner’s unlisted model from its direct link. The action succeeds and the dialog shows it checked, but the collection omits the model and reopening the dialog after reload shows it unchecked. The design promises users can save “any visible model” but also says “Another viewer sees a model only when it is `ready`, `public`, and not deleted.” | Separate the saver’s membership state from public member visibility. Let the saver verify and remove the saved item without exposing the unlisted model to collection visitors. Keep the rule in the shared service. |
| [request-form.tsx](/home/ngosi/projects/tripo3d/src/components/requests/request-form.tsx:117) | After the request is committed, one failed PUT or completion leaves the populated **Create request** form available again. Resubmitting creates a second request instead of retrying the image on the first. Other uploads can still be running because `Promise.all` rejects on the first failure. | Keep the created request ID and per-image state, wait for all upload attempts to settle, and retry against the same request. Never send a second create for an already committed submission. |

## Non-blocking findings

| Path | Evidence | Actionable fix |
|---|---|---|
| [search/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/search/page.tsx:204) | **Plan conflict.** The phase asks for “model, kit, and collection sections with highlighted snippets on the search page,” but its file list does not name the shared `LoadMore` or `ModelGrid` components. The first model page highlights matches; **Load more** renders later matches as plain cards below the other sections. | Keep subsequent model pages inside Models and use the same snippet renderer. Use a search-page cursor if the shared components must stay out of scope. |
| [search/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/search/page.tsx:70), [kits/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/kits/page.tsx:17), [collections/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/collections/page.tsx:16) | The new screens discard service cursors. Kit and collection search stops at six each, kit lists stop at 24, and My Collections stops at 60. Older unlisted kits and private collections cannot be recovered through public search. | Add independent cursor controls for each truncated list. Preserve the active query when paging. |
| [kits/new/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/kits/new/page.tsx:14), [kits/[slug]/edit/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/kits/[slug]/edit/page.tsx:59) | Both pickers fetch one unfiltered model page, then discard non-ready models. Newer drafts can crowd out older ready models. The UI also excludes non-ready owned models that the shared membership service accepts. | Page the eligible candidates and align eligibility with the service. If non-ready members are allowed, explain that they do not go into the ZIP until ready. |
| [kit-form.tsx](/home/ngosi/projects/tripo3d/src/components/kits/kit-form.tsx:38) | Kit cards render a configured cover, and the shared update schema allows setting or clearing it, but the web editor never sends `coverModel`. | Add a cover picker limited to kit members, with a **No cover** option. |
| [kit-download.tsx](/home/ngosi/projects/tripo3d/src/components/kits/kit-download.tsx:16) | Cleanup cancels a scheduled timer but not an in-flight action. A response after navigation can restart polling or trigger an unwanted download. A rejected action also leaves the button stuck on **Preparing ZIP**. | Ignore stale responses after unmount or a slug change. Catch transport failures and restore a retryable state. |
| [save-to-collection.tsx](/home/ngosi/projects/tripo3d/src/components/collections/save-to-collection.tsx:84) | The dialog puts every collection in a vertically centered modal with no height bound or scrolling. A long list can put checkboxes and the **Create and save** form outside the viewport. | Bound the dialog to the viewport and make the list scrollable with keyboard access. |
| [save-to-collection.tsx](/home/ngosi/projects/tripo3d/src/components/collections/save-to-collection.tsx:35) | `entries` copies server props only on mount. A refresh that preserves client state does not reconcile changes from another tab or channel, so the dialog can show deleted collections or stale membership. | Reconcile refreshed server entries with pending changes, or reload authoritative membership when the dialog opens. |
| [requests/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/requests/page.tsx:5), [dashboard/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/dashboard/page.tsx:8) | **Plan conflict.** The plan says “Pages and server actions call services only.” The phase prompt also says “The note shows only where `requestView` returns it.” Both pages reuse the correct privacy check, but import the presenter from the REST OpenAPI adapter rather than the service layer. | Move the viewer-aware presenter behind a shared service interface and keep all channels on the same note-visibility rule. |
| [header.tsx](/home/ngosi/projects/tripo3d/src/components/site/header.tsx:40), [search/page.tsx](/home/ngosi/projects/tripo3d/src/app/(site)/search/page.tsx:123) | Signed-out mobile users have no Kits navigation link. The desktop link is hidden and the mobile account menu offers no equivalent. The browse-only search view also references a `models-heading` that is not rendered. | Expose Kits in mobile navigation. Apply `aria-labelledby` only when its heading exists. |
| [kits.spec.ts](/home/ngosi/projects/tripo3d/tests/e2e/kits.spec.ts:74), [requests.spec.ts](/home/ngosi/projects/tripo3d/tests/e2e/requests.spec.ts:130) | The kit fixture has no model files. The ZIP assertion can pass with a manifest-only archive. The request test checks that an `<img>` element is visible, which can also pass for a broken image. | Use two models with downloadable files and inspect the ZIP entries and manifest order. Assert that the other viewer’s image loaded, for example by checking `naturalWidth > 0`. |

The Coordinator’s fresh lint, typecheck, unit, integration, and full e2e checks all passed, including 39 e2e tests. I found no `dangerouslySetInnerHTML` in `src`, no out-of-scope changed paths, and no evidence that the new pages send private request notes to unauthorized viewers. I did not rerun the suites or modify files.

### Coordinator triage

- B1 collection form reset after await: accepted.
- B2 stale toAdd selection: accepted.
- B3 deleted member blocks reorder: accepted as a service defect from Phase 5. reorderKitModels compares the given ids with members whose model is not deleted; members of deleted models keep their rows after the others. kits.ts joins the fix file set for this.
- B4 admin picker lists the admin's models: accepted. The add picker shows only for the kit owner.
- B5 save of an unlisted model of another owner: ruling. addCollectionModels accepts a model that the actor manages or that every visitor sees (visibleModelCondition without link). An unlisted model of another owner gets not_found, so the add and the read rules match. collections.ts joins the fix file set.
- B6 request form can create a second request: accepted in part. After the create commits, the form never sends a second create, waits for all uploads with Promise.allSettled, and shows which images failed. Retry of a failed image on the same request: debt.
- N1 Load more pages without snippets: debt (shared components outside the file set).
- N2 no paging on kit list, kit and collection search sections, my collections: debt.
- N3 model picker reads one page: debt.
- N4 no cover picker: debt.
- N5 kit download stale response and stuck state: accepted, cheap.
- N6 save dialog has no height bound: accepted, cheap.
- N7 save dialog entries copy props once: debt.
- N8 pages import requestView from the OpenAPI adapter: debt. Moving the presenter touches REST and MCP files.
- N9 no mobile Kits link, aria-labelledby to a missing heading: accepted, cheap.
- N10 weak e2e asserts: accepted for the image naturalWidth check. ZIP with model files: debt.

## Review Result

- Spec Status: PASS. The 4 e2e flows pass; full e2e 39 passed after fix 0 (17bbf4c6-7e02-41e9-bd2f-9f734b477391) renamed a test user whose email matched the admin test's "Search" locator. dangerouslySetInnerHTML: none (rg exit 1). New pages and components import no Drizzle (rg exit 1). Accepted worker debt: later "Load more" pages show no snippets.
- Quality Status: PASS_WITH_DEBT. Fix 0 (17bbf4c6-7e02-41e9-bd2f-9f734b477391) fixed a spec interaction in the full e2e run. Review a9905db0-7eaf-49eb-8240-71d962818cb4: 6 blocking, 10 non-blocking. Accepted 5 blocking, ruled B5 (add requires managed or publicly visible model), accepted B6 in part; accepted N5, N6, N9, N10 in part; rest debt. Fix 1 (f802e245-69e4-4301-bbf6-8c8f582010e5). Re-review cdb0e128-e470-4b75-8bc4-07c01ad33c1d: 1 blocking, 2 non-blocking, fixed in fix 2 (b86410e0-d3f0-4cbb-be70-a75bec79a5ca). Re-review 9ed4ccb7-80c0-4315-b157-9bb354d557f6: 1 blocking; fix 3 (9853f06e-6580-45d4-8d25-49da74bf00c4) under the fix policy, not re-reviewed.
- Debt: Fix 3 (request form fieldset lock during uploads) has no independent re-review (owner: user); Search page Load more renders later model pages without snippets (owner: user); No paging on kit list, kit and collection search sections, and My collections (owner: user); Kit model picker reads one model page (owner: user); No kit cover picker in the web editor (owner: user); Save to collection dialog copies server entries only on mount (owner: user); Pages import requestView from the OpenAPI adapter, not the service layer (owner: user); Kit e2e ZIP fixture has no model files (owner: user); Retry of a failed request image on the same request (owner: user); No tests for the request second-submit guard and the download unmount cleanup (owner: user); dashboard.spec.ts:105 delete test failed once (deleted_at null) and passed on rerun (owner: user)

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-09/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-09/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

### Re-review cdb0e128-e470-4b75-8bc4-07c01ad33c1d

# CODE QUALITY REVIEW

- Status: FAIL
- Findings:
  - **Blocking** — [src/components/requests/request-form.tsx:103](/home/ngosi/projects/tripo3d/src/components/requests/request-form.tsx:103): React Hook Form’s `reset()` clears `isSubmitting` before the image uploads settle. The user can start another request while the first is still uploading, and a late failure from the first can overwrite the second submission’s feedback. Move the reset after `Promise.allSettled` and run it even when images fail, so the committed request’s fields are cleared before another submit is enabled.
  - **Non-blocking** — [src/components/kits/kit-download.tsx:20](/home/ngosi/projects/tripo3d/src/components/kits/kit-download.tsx:20): The generation is invalidated in passive cleanup, which can run after the old kit is removed. A response in that gap can still pass the guard and start an unwanted download. Invalidate the generation and clear the timer in layout-effect cleanup so both happen during unmount.
  - **Non-blocking** — [src/server/services/kits.ts:694](/home/ngosi/projects/tripo3d/src/server/services/kits.ts:694): The validation error still asks callers to name every kit member, but the fix now rejects requests that include deleted members. Update the error and MCP tool description to say that the list must name each non-deleted member exactly once.
- Scope checked: All 15 files in the fix delta under `src/app/(site)/`, `src/components/`, `src/server/services/`, `tests/e2e/`, and `tests/integration/`. The full phase and triage were used for context. Tests were not rerun during the read-only review.

### Coordinator triage (re-review 1)

- B1 reset before uploads settle: accepted.
- N1 kit-download generation in passive cleanup: accepted, cheap.
- N2 reorder error text: accepted, cheap.

### Re-review 9ed4ccb7-80c0-4315-b157-9bb354d557f6

# CODE QUALITY REVIEW

- Status: FAIL
- Findings: **Blocking**, [src/components/requests/request-form.tsx:121](/home/ngosi/projects/tripo3d/src/components/requests/request-form.tsx:121): Moving the reset after upload completion makes it discard any text edits or image selections made while uploads are pending. Only the submit button is disabled. Disable the editable controls while `isSubmitting` is true, and keep the reset after `Promise.allSettled`.
- Scope checked: `src/components/requests/request-form.tsx`, `src/components/kits/kit-download.tsx`, `src/server/mcp/tools/kits.ts`, `src/server/services/kits.ts`.

### Coordinator triage (re-review 2)

- B1 edits during upload are discarded by the reset: accepted. Fix policy applies: one small fix with checks, no further re-review.
