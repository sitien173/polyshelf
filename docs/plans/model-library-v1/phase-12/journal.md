<!-- refract-shared-version: 4.1.13 -->

# Phase 12 Journal: Upload, edit, dashboard, and requests pages

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: <Refract job ID or n/a>
- Review Job: <Refract job ID or n/a>
- Started: 2026-12-16T15:15:00Z
- Finished: 2026-12-16T16:03:00Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 12 / Started 2026-12-16T15:15:00Z / Finished 2026-12-16T16:03:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Built /upload, /models/[slug]/edit, /dashboard, and /requests with server actions, a browser-to-storage uploader, 3 e2e specs, the 9 carried debt items, and 2 approved read-only service functions.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/app/(site)/upload/page.tsx, actions.ts | Upload page and upload server actions |
| Create | src/app/(site)/models/[slug]/edit/page.tsx | Edit page for the owner or an admin |
| Create | src/app/(site)/dashboard/page.tsx, actions.ts | Dashboard tabs and key, delete actions |
| Create | src/app/(site)/requests/page.tsx, actions.ts | Request page and request actions |
| Create | src/components/upload/model-form.tsx, glb-dropzone.tsx, file-uploader.ts, category-combobox.tsx, tag-input.tsx, image-list.tsx | Model form parts and uploadFile |
| Create | src/components/dashboard/api-keys.tsx, my-models.tsx | Key management and model table |
| Create | src/components/requests/request-list.tsx, request-form.tsx | Request list and form |
| Create | tests/e2e/upload.spec.ts, dashboard.spec.ts, requests.spec.ts | 9 e2e tests |
| Create | tests/integration/upload-status.test.ts, my-models.test.ts, seed-demo.test.ts | Tests for the approved services and the seed debt |
| Modify | src/server/services/files.ts | Add getUploadStatus (approved by refract ask) |
| Modify | src/server/services/models.ts | Add listMyModels (approved by refract ask) |
| Modify | src/server/services/tags.ts | Add getTagBySlug |
| Modify | src/app/api/auth/[...all]/route.ts | Return 404 for api-key plugin paths |
| Modify | src/lib/safe-next.ts | Check the normalized result |
| Modify | src/server/db/seed-demo.ts | Update text and tags, delete open GLB rows on re-run |
| Modify | src/app/(site)/tag/[slug]/page.tsx | Use getTagBySlug |
| Modify | src/components/site/header.tsx | One session read |
| Modify | src/components/models/prompt-block.tsx, download-menu.tsx | Copy failed, No files available |
| Modify | tests/e2e/browse.spec.ts, model-detail.spec.ts | Category assertion, console filter removed |
| Modify | tests/integration/auth-route.test.ts, tags.test.ts, tests/unit/safe-next.test.ts | Tests for debt fixes |
| Modify | package.json, pnpm-lock.yaml | Add react-hook-form 7.93.0 |
| Modify | docs/plans/model-library-v1/phase-12/notes.md, journal.md | Phase records |
## NOTES
- phase-12/notes.md (## Task 0, ## Task 1, ## Task 2, ## Task 3, ## Task 4)
- Fresh checks: pnpm lint and pnpm typecheck clean. Done When e2e command: 9 passed. Full pnpm exec playwright test tests/e2e, second consecutive run: 23 passed. pnpm test: 105 passed. Integration subset of 9 files: 88 passed.
- Not run by me: pnpm build alone, pnpm test:integration in full, docker compose config check. The Coordinator runs them.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every Done When criterion passes. The debt is in notes.md: no test for "Copy failed" and "No files available", the user menu still links to /my-models, and the 9 paths outside the Files list are listed in Task 0.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


### Validation fix 1

# EXTERNAL RESPONSE
## META
- Phase 12 validation fix 1 / Started 2026-12-16T16:10:00Z / Finished 2026-12-16T16:40:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Fixed the build failure by awaiting the request headers before the auth lookup in the header, and fixed 2 e2e test bugs that the full run exposed.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/components/site/header.tsx | Await headers() before getAuth() so the page stays dynamic at build time |
| Modify | tests/e2e/upload.spec.ts | New user for each run, so the daily upload cap is not reached |
| Modify | tests/e2e/dashboard.spec.ts | Skip soft-deleted models in the download target query |
| Modify | docs/plans/model-library-v1/phase-12/notes.md | Add "## Validation fix 1" |
| Modify | docs/plans/model-library-v1/phase-12/journal.md | Add this response |
## NOTES
- phase-12/notes.md (## Validation fix 1)
- Fresh checks, each run once: install frozen-lockfile ok, lint clean, typecheck clean, test 105 passed, integration 261 passed, build exit 0, compose config exit 0, e2e:install ok, test:e2e 23 passed.
## SPEC COMPLIANCE
- Meets Spec? YES: every Verification Check passes, and the build failure has a recorded root cause with RED to GREEN evidence.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job 6248179d-a85f-4ca3-b1cd-368bba9389ce

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, plan conflict, src/server/services/files.ts, line 399, and src/server/services/models.ts, line 584: getUploadStatus and listMyModels, with their 2 integration tests, are outside the Files list and outside the debt list. notes.md line 8 and line 9 say `refract ask` approved them. I cannot confirm the approval from the repository. Fix: the Coordinator confirms the approval. If it is confirmed, no change is needed.
  - non-blocking, src/components/upload/model-form.tsx, line 297: in create mode, a second submit after an upload error skips the model update. Field edits that the user makes before the retry are lost. Fix: when created.current is set in create mode, call updateModelAction with the current values before the uploads.
  - non-blocking, src/app/(site)/requests/page.tsx, line 25, and src/app/(site)/dashboard/page.tsx, line 26: listRequests uses the default limit of 24, and neither page has a way to load more. Older requests do not show in the request list or in My requests. Fix: pass nextCursor to the page and add a Load more control, or show a page link.
  - non-blocking, src/app/(site)/upload/actions.ts, line 23: the type ActionResult and the run wrapper are copied in 3 action files: upload, dashboard, and requests. Fix: move them to one shared server module.
- Scope checked: all 41 changed paths outside docs/plans, plus phase-12 prompt.md, notes.md, and journal.md as claims
```

None of the findings blocks the phase. All 4 acceptance criteria have e2e tests, and all coordinator checks exited 0 with 23 e2e tests passed.

**Facts**

- **Debt items.** The 9 debt items in `phase-12/prompt.md` all have a change in this range:
  - `/api/auth/api-key/*` now returns 404.
  - `safeNext` checks the normalized result again.
  - The seed deletes open GLB rows and updates the text of an existing demo model.
  - The browse test checks that every card on `/category/animal` shows "Animal".
  - `getTagBySlug` replaces the scan of the top 500 tags.
  - The header reads the session once.
  - The prompt copy button shows "Copy failed" on error.
  - The Download button shows "No files available" when no ready file exists.
  - The console-error filter for "/upload?" is gone from the model detail test.
- **API key routes.** I checked the router in better-call 1.1.8. It returns 404 for paths that contain "//". It does not decode the path before the route match. So I found no way around the `/api/auth/api-key` block. The server calls `verifyApiKey` directly, not through HTTP, so the block does not break key checks.
- **Direct uploads.** `uploadFile` sends each file with an XHR PUT straight to the presigned URL. The server actions receive only metadata. Files do not pass through the Next.js server.
- **Thumbnail.** In create mode, the form captures a thumbnail with `model-viewer` `toBlob` and uploads it as an image with role `thumbnail`. If the capture fails, the worker renders the thumbnail.
- **API key shown once.** `createApiKeyAction` returns the full key only in the action response. The page lists only `start`. The MCP example uses `<YOUR_API_KEY>`. The e2e test checks that the full key shows once, that only the prefix shows after reload, and that a revoked key gets 401 on download.
- **Sign-in redirect.** `/upload`, `/models/[slug]/edit`, `/dashboard`, and `/requests` redirect anonymous visitors to `/?signin=1&next=<path>`. For a model of another user, the edit page returns 404.
- **Form errors.** The model form validates with `createModelInput` through React Hook Form. Each invalid field gets `aria-invalid` and `aria-describedby`, which point to a readable message.
- **Domain logic.** The actions call service functions and contain no SQL.

**Open questions**

- Can the Coordinator confirm the `refract ask` approval for `getUploadStatus` and `listMyModels`?

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: model-form.tsx line 297: in create mode a retry after an upload error skips updateModelAction, so field edits made before the retry are lost. Call updateModelAction with current values when created.current is set (owner Phase 13); user-menu.tsx links to /my-models, which does not exist. Point it to /dashboard (owner Phase 13); /requests and /dashboard My requests show only the first 24 requests. Add Load more with nextCursor (owner user); ActionResult type and run wrapper are copied in 3 action files. Move them to one shared server module (owner user); An owner cannot remove an existing image or extra file. No service offers it (owner user); listMyModels has no cursor. A user with more than 100 models sees the newest 100 (owner user); No automated test covers the "Copy failed" and "No files available" UI states (owner user)
- Triage: 0 blocking. Plan-conflict finding on getUploadStatus and listMyModels confirmed as Coordinator rulings. model-form retry and the /my-models link deferred to Phase 13. Pagination and ActionResult duplication deferred to user. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-12/base
- Phase implementation ref: refs/plans/model-library-v1/phase-12/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

## Coordinator Ruling

- Worker question 38: the rejected-file validation report had no service. Ruling: add read-only getUploadStatus in files.ts, owner or admin only, no storage key or URL, with tests/integration/upload-status.test.ts.
- Worker question 39: My models needs status and visibility. Ruling: add read-only listMyModels in models.ts, own non-deleted models, limit cap 100, with tests/integration/my-models.test.ts.
- Both paths were added to the Phase 12 Files list in PLAN.md. The reviewer's open question on these approvals is confirmed.
