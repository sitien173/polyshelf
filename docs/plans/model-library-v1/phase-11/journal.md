<!-- refract-shared-version: 4.1.13 -->

# Phase 11 Journal: Model detail page

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T22:09:44+0700
- Finished: 2026-12-16T22:19:09+0700

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 11 / Started 2026-12-16T22:09:44+0700 / Finished 2026-12-16T22:19:09+0700 / Plan dir docs/plans/model-library-v1
## SUMMARY
Built `/models/[slug]` with the 3D viewer, media strip, info panel, sign-in gated Download, Prompt copy, Notes, Model Info, Report dialog, related models, and metadata, plus a no-event `getModelViewUrl` service that the Coordinator approved.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/app/(site)/models/[slug]/page.tsx | Detail page, `generateMetadata`, 404 for missing models |
| Create | src/app/(site)/models/[slug]/actions.ts | `downloadAction`, `reportAction` |
| Create | src/components/models/model-viewer.tsx | Client viewer with dynamic import, reduced motion, fullscreen |
| Create | src/components/models/media-strip.tsx | Switch between 3D view and images |
| Create | src/components/models/download-menu.tsx | Format menu, sign-in gate |
| Create | src/components/models/prompt-block.tsx | Prompt with copy button |
| Create | src/components/models/model-info.tsx | Model Info list and `formatBytes` |
| Create | src/components/models/report-dialog.tsx | Report dialog, sign-in gate |
| Create | src/components/models/related-models.tsx | Related models grid |
| Create | src/types/model-viewer.d.ts | JSX types for `model-viewer` |
| Create | tests/e2e/model-detail.spec.ts | 5 e2e tests |
| Modify | src/server/services/models.ts | Add `getModelViewUrl` (Coordinator approved, outside file set) |
| Create | tests/integration/model-view-url.test.ts | 3 integration tests (Coordinator approved, outside file set) |
| Modify | docs/plans/model-library-v1/phase-11/notes.md | Task 1 to 4 blocks |
| Modify | docs/plans/model-library-v1/phase-11/journal.md | META and this response |
## NOTES
- phase-11/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: `pnpm lint && pnpm typecheck` passed. The Done When e2e command passed 5 of 5 tests. The integration test `model-view-url.test.ts` passed 3 of 3 tests.
## SPEC COMPLIANCE
- Meets Spec? YES: every Done When item passes with RED to GREEN evidence. The reindeer page shows its details and a loaded `model-viewer`, anonymous Download opens the dialog with 0 downloads, signed-in GLB starts with `glTF`, and Report creates 1 `model_report` row.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job a040bbef-a6c3-4d92-9584-903a23cb9f3f

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, plan conflict, src/server/services/models.ts, line 393: getModelViewUrl and tests/integration/model-view-url.test.ts are outside the phase file set. Plan text lists only the page, the actions, the components, src/types/model-viewer.d.ts, and the e2e spec under "Files". notes.md line 17 says the Coordinator approved both through `refract ask`. I cannot confirm that approval from the repository. Fix: the Coordinator confirms the approval. If it is confirmed, no change is needed.
  - non-blocking, plan conflict, src/server/services/models.ts, line 393: the page puts a presigned GLB URL that lasts 900 seconds into the HTML for every visitor, also anonymous visitors. Any visitor can get the GLB with no sign-in, no download_event, and no rate limit. Plan text: "a signed-in user downloads it". Fix: a human accepts this as the cost of the viewer, or the viewer gets a short-lived URL with a rate limit.
  - non-blocking, src/components/models/prompt-block.tsx, line 13: if navigator.clipboard.writeText rejects, the error is not handled and the user sees no message. This occurs without permission or outside a secure context. Fix: wrap the call in try/catch and show "Copy failed".
  - non-blocking, src/components/models/download-menu.tsx, line 84: if a signed-in user opens a model with no ready file, the Download menu opens with no items. Fix: if files is empty, show a disabled button with the text "No files available".
- Scope checked: src/app/(site)/models/[slug]/actions.ts, src/app/(site)/models/[slug]/page.tsx, src/components/models/download-menu.tsx, media-strip.tsx, model-info.tsx, model-viewer.tsx, prompt-block.tsx, related-models.tsx, report-dialog.tsx, src/server/services/models.ts, src/types/model-viewer.d.ts, tests/e2e/model-detail.spec.ts, tests/integration/model-view-url.test.ts, and phase-11 prompt.md, notes.md, and journal.md as claims
```

None of the findings is a code defect that blocks the phase. All 4 acceptance criteria have code and e2e tests, and all coordinator checks exited 0.

**Facts**

- **Download.** `downloadAction` checks the format against `fileKind.enumValues`. It then calls `createDownload` with `getWebActor()`, so the download event records channel `web`. The e2e test checks the `glTF` magic bytes and a `download_event` count that goes up by 1 with channel `web`.
- **Anonymous Download.** For a visitor who is not signed in, the Download button opens `SignInDialog` with `next` set to the model path. The e2e test counts 0 download events in the browser.
- **Report.** `reportAction` rejects an anonymous actor and details longer than 2000 characters. Since Phase 8, `createReport` checks the reason at runtime. The e2e test checks that one `model_report` row is added.
- **Viewer loading.** `ModelViewer` loads `@google/model-viewer` with a dynamic `import()` in `useEffect`. It sets the poster to the thumbnail, uses `environment-image="neutral"`, and has a fullscreen button. It turns auto-rotate off when `prefers-reduced-motion: reduce` is set.
- **Viewer bundle.** Only this page imports the dynamic `import()` call, so other pages do not load `model-viewer`.
- **Hidden and deleted models.** The page calls `getModel` and `getModelViewUrl`. Both use `loadVisibleModel`, so hidden and deleted models give 404 to everyone except the owner and admins.
- **Domain logic.** Pages, actions, and components call service functions and contain no SQL.
- **Info panel.** The page shows tag chips that link to `/tag/[slug]`, reference images, Notes when present, and Model Info with triangle count, license, and created date. `RelatedModels` renders below the main area inside `Suspense`.

**Open questions**

- Can the Coordinator confirm the `refract ask` approval for the changes to `src/server/services/models.ts` and `tests/integration/model-view-url.test.ts`?
- Do you accept that anonymous visitors can get the GLB through the viewer URL with no download event?

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: Anonymous visitors can fetch the GLB through the 15 minute viewer URL with no download_event and no rate limit. This follows from anonymous 3D preview. Decide if a rate limit or a lower resolution preview file is needed (owner user); prompt-block.tsx: wrap navigator.clipboard.writeText in try/catch and show "Copy failed" (owner Phase 12); download-menu.tsx: when no ready file exists, show a disabled button "No files available" (owner Phase 12); tests/e2e/model-detail.spec.ts: remove the console-error filter for "/upload?" once /upload exists (owner Phase 12)
- Triage: 0 blocking. 2 plan-conflict findings: the out-of-set paths were approved by the Coordinator ruling (confirmed); anonymous GLB access through the viewer URL accepted as the cost of anonymous preview, recorded as user debt. 2 UX nits deferred to Phase 12. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-11/base
- Phase implementation ref: refs/plans/model-library-v1/phase-11/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

## Coordinator Ruling

- Worker question 37: the viewer needs a GLB URL without a download_event. Ruling: option B. Add getModelViewUrl in src/server/services/models.ts with getModel visibility rules, 15 minute presign, no download_event. Added both paths to the Phase 11 Files list in PLAN.md. Reason: DESIGN.md confirms anonymous preview, and a browser viewer must fetch the GLB bytes.
