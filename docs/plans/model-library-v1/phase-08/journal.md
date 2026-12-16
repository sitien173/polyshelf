<!-- refract-shared-version: 4.1.13 -->

# Phase 8 Journal: REST API v1 and OpenAPI

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T14:26:59Z
- Finished: 2026-12-16T14:39:00Z (Fix 1)

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 8 / Started 2026-12-16T14:26:59Z / Finished 2026-12-16T14:33:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Phase 8 delivers `apiRoute`, `errorResponse`, `buildOpenApi`, 16 REST v1 route files, 3 integration test files, and the 7 carried debt fixes, with 49 integration tests passing.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/api/handler.ts | `apiRoute` and `errorResponse` |
| Create | src/server/api/openapi.ts | REST input schemas, `requestView`, `buildOpenApi` |
| Create | src/app/api/v1/models/route.ts, models/search/route.ts, models/[id]/route.ts, models/[id]/files/route.ts, models/[id]/files/[fileId]/complete/route.ts, models/[id]/download/route.ts, models/[id]/related/route.ts, models/[id]/reports/route.ts | Model routes |
| Create | src/app/api/v1/categories/route.ts, tags/route.ts, requests/route.ts, requests/[id]/route.ts, requests/[id]/claim/route.ts, requests/[id]/fulfill/route.ts, requests/[id]/cancel/route.ts, openapi.json/route.ts | Category, tag, request, and OpenAPI routes |
| Create | tests/integration/helpers/http.ts | `call` helper that invokes a route handler with a `Request` |
| Create | tests/integration/rest-errors.test.ts, rest-models.test.ts, rest-requests.test.ts | 17, 22, and 10 tests |
| Modify | src/server/auth/auth.ts | `has` trap on the `auth` Proxy |
| Modify | src/server/services/models.ts | Download cursor capped at 2147483647 |
| Modify | src/server/services/files.ts | Advisory lock, daily count, and audit insert in one transaction. Per-key rate limit. |
| Modify | src/server/services/search.ts | `relatedModels` limit clamped to 1..24 |
| Modify | src/worker/jobs/render-thumbnail.ts | `getBuffer` receives `MAX_GLB_BYTES` |
| Modify | src/server/services/requests.ts, reports.ts, downloads.ts | Per-key rate limit. `createReport` validates `reason`. |
| Modify | docs/plans/model-library-v1/phase-08/notes.md | Task 1 to 3 blocks and final checks |
| Modify | docs/plans/model-library-v1/phase-08/journal.md | META and this response |
## NOTES
- phase-08/notes.md (## Task 1, ## Task 2, ## Task 3, ## Final checks)
- Fresh check: the `Done When` command gave `Test Files 3 passed (3)` and `Tests 49 passed (49)`.
- Open item in Task 1 follow-ups: the host shell holds a real `VOYAGE_API_KEY`. One earlier run of `rest-models.test.ts` reached Voyage AI with about 32 search queries (text `reindeer`) before the test stubbed the key.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every `Done When` criterion passes with RED to GREEN evidence. The non-blocking follow-up is the host `VOYAGE_API_KEY` exposure in integration tests, recorded in notes.md Task 1.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 8 FIX 1 / Started 2026-12-16T14:34:00Z / Finished 2026-12-16T14:39:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Fix 1 keeps a host Voyage key out of unit and integration tests and removes session-cookie access from read and write REST routes.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | .env.test | Added `VOYAGE_API_KEY=` |
| Modify | vitest.config.ts | Unit project env sets `VOYAGE_API_KEY` to empty |
| Modify | src/server/api/handler.ts | `allowSession` only for `public` routes |
| Modify | tests/integration/rest-models.test.ts | Removed the redundant key stub |
| Modify | tests/integration/rest-errors.test.ts | Session cookie gets 401 on `POST /models`, on download, and on read and write routes |
| Modify | tests/integration/smoke.test.ts | Asserts `VOYAGE_API_KEY` is empty |
| Modify | tests/unit/env.test.ts | Asserts `VOYAGE_API_KEY` is empty |
| Modify | docs/plans/model-library-v1/phase-08/notes.md | `## Fix 1` |
| Modify | docs/plans/model-library-v1/phase-08/journal.md | This response |
## NOTES
- phase-08/notes.md (## Fix 1)
- Fresh checks: `pnpm lint` clean, `pnpm typecheck` clean, `VOYAGE_API_KEY=fake-host-key pnpm test` 84 passed, `pnpm test:integration` 235 passed, `VOYAGE_API_KEY=fake-host-key pnpm test:integration` 235 passed, `pnpm build` completed.
- `playwright.config.ts` needed no edit. Its web server env already merges `loadTestEnv()`. I did not run Playwright.
## SPEC COMPLIANCE
- Meets Spec? YES: both fixes have RED to GREEN evidence and every listed check passes.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job 2f6e54f5-37b7-4836-bbcc-11ea46b80b5c

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, src/server/services/downloads.ts, line 29, also files.ts line 99, requests.ts line 26, reports.ts line 49: the per-key rate limit can never trigger before the per-user limit. Fix: give the key buckets a lower limit than the user buckets, or remove the per-key calls and record that the per-user limit covers DESIGN.md.
  - non-blocking, tests/integration/rest-models.test.ts, line 63: a worker test run sent real requests to Voyage AI. The local stub protects only this file. Fix: set an empty VOYAGE_API_KEY for the whole integration project in vitest.config.ts or .env.test. A human must approve that edit.
  - non-blocking, plan conflict, src/server/api/handler.ts, line 51: a session cookie is enough for download and write routes. DESIGN.md line 155 says a key is required. Fix: a human decides which text wins. If DESIGN.md wins, use allowSession: false when auth is not "public".
  - non-blocking, src/server/api/handler.ts, line 21: every SyntaxError becomes 400 "Malformed JSON body.". Fix: catch the req.json() error in one helper, throw AppError("invalid_input"), and remove the SyntaxError branch.
  - non-blocking, tests/integration/rest-errors.test.ts, line 225: the per-key limit test sends 30 calls from 30 different users on one key. Real use cannot produce this case. Fix: change the test after the limit design in finding 1 is fixed.
  - non-blocking, plan conflict, src/server/api/openapi.ts, line 13: 7 new route input schemas are in openapi.ts, not in the Phase 4 schema module. Fix: move them to src/server/services/schemas.ts in a later phase.
- Scope checked: src/server/api/handler.ts, src/server/api/openapi.ts, all 16 src/app/api/v1 route files, src/server/auth/auth.ts, the 6 changed files in src/server/services, src/worker/jobs/render-thumbnail.ts, tests/integration/helpers/http.ts, the 3 tests/integration/rest-*.test.ts files, and the phase-08 journal.md, notes.md, and prompt.md as claims
```

There is no blocking finding. All 6 acceptance criteria have matching code and tests, and the coordinator's checks all exited 0.

**Facts**

- The 8 changed files outside the Files list match the "Debt to resolve in this phase" section in `phase-08/prompt.md`. That section allows these edits, so no change is outside the allowed paths.
- Every write route uses `auth: "write"`. Download uses `auth: "read"`. The search route and the GET /requests route use `auth: "public"`.
- Route files contain no SQL. Each route parses its input with Zod and calls one service function.
- An unknown error returns `internal` with the fixed text "Internal server error.". The server log gets only `err.message`. Test line 59 checks that the body has no stack trace and no SQL text.
- `bearerToken` in `src/server/auth/actor.ts` reads only the `Authorization` header. Tests at rest-errors.test.ts line 121 and rest-models.test.ts lines 153 and 314 check that `?api_key=` is ignored.
- `createDownload` writes `channel: actor.channel`. `apiRoute` sets the channel to `rest` by default.
- The search route calls `checkRateLimit("search_anon", hashIp(req.headers))` only when the actor is null.
- `requestView` removes `apiKeyId` from all request responses.
- `files.ts` now does the daily count and the `upload.create` audit insert in one transaction, under `pg_advisory_xact_lock`.

**Finding details**

- **Finding 1, per-key rate limit.** Each key belongs to one user, and the key bucket uses the same limit as the user bucket. Each call through a key also adds to the owner's user bucket, and the user bucket is checked first. So the key bucket never reaches its limit before the user bucket.
- **Finding 2, Voyage AI calls.** `journal.md` says one earlier run "reached Voyage AI with about 32 search queries (text `reindeer`)". This breaks the invariant "Tests never call the real Voyage AI API." The journal does not say that notes were sent. 4 integration test files use search or embedding code with no stub that I found: `queue.test.ts`, `schema.test.ts`, `worker-validate.test.ts`, and `models.test.ts`. They are outside the review range. I did not check if they can reach Voyage AI.
- **Finding 3, session access.** DESIGN.md line 155 says: "Download and all write endpoints need a key." The plan says: "resolve the actor with `actorFromHeaders(headers, "rest", { allowSession: true })`." The code follows the plan.

**Open questions**

- Must REST download and write routes accept a session cookie? DESIGN.md and the plan text disagree.
- Do you approve an edit to `vitest.config.ts` or `.env.test` to block real Voyage AI calls in all integration tests?

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: Per-key rate limits use the same limits as per-user limits, so they never trigger first; choose lower key limits or drop them (owner user); handler.ts: map only req.json() parse errors to invalid_input instead of every SyntaxError (owner Phase 9); openapi.ts holds 7 REST input schemas; move them to src/server/services/schemas.ts so MCP tools can reuse them (owner Phase 9)
- Triage: 0 blocking from reviewer; Coordinator raised the Voyage key leak to blocking (invariant breach); 2 plan conflicts ruled (session cookie: DESIGN wins and fixed; schema location: deferred); 3 non-blocking deferred. Re-review PASS. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-08/base
- Phase implementation ref: refs/plans/model-library-v1/phase-08/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

## Coordinator Rulings

- Invariant breach: host VOYAGE_API_KEY leaked into integration tests; one worker run sent about 32 search queries ("reindeer") to Voyage AI. Fix: .env.test sets VOYAGE_API_KEY= (empty = unset) for every test project.
- Plan conflict (session cookie on REST download/write vs DESIGN.md key requirement): DESIGN.md wins; REST read/write routes accept API keys only. PLAN.md Phase 8 text updated.
- Per-key limit equal to per-user limit is ineffective: deferred to user.

### Re-review job e9f5e8b5-27d7-4020-8e16-6e389d35acf7

```text
# CODE QUALITY REVIEW
- Status: PASS
- Findings: none
- Scope checked: .env.test, vitest.config.ts, src/server/api/handler.ts, tests/integration/rest-errors.test.ts, tests/integration/rest-models.test.ts, tests/integration/smoke.test.ts, tests/unit/env.test.ts. Also read without changes: playwright.config.ts, env-test.ts, src/server/auth/actor.ts, src/server/services/embeddings.ts, and the phase-08 notes.md and journal.md as claims.
```

The delta fixes both findings, and I found no regression.

**Finding 1: host Voyage key in tests.**
- `.env.test` now has the line `VOYAGE_API_KEY=`. `loadTestEnv` in `env-test.ts` keeps empty values and drops only undefined ones, so the integration project gets `VOYAGE_API_KEY` set to "".
- The unit project does not read `.env.test`. It gets the empty value from `env: { VOYAGE_API_KEY: "" }` in `vitest.config.ts`.
- `embeddings.ts` line 36 returns `process.env.VOYAGE_API_KEY || null`, so an empty string counts as no key.
- `smoke.test.ts` and `tests/unit/env.test.ts` now check that the value is "". Both test runs passed with `VOYAGE_API_KEY=fake-host-key` set in the shell, so the override works in unit and integration.
- In `playwright.config.ts`, the web server env applies `loadTestEnv()` after `process.env`, so the empty value from `.env.test` wins. The journal says the worker did not run Playwright. I confirmed this path only by reading the config.

**Finding 2: session cookie only on public routes.**
- `handler.ts` line 51 now passes `allowSession: channel === "rest" && opts.auth === "public"`.
- A new test in `rest-errors.test.ts` logs in through the test login route. It checks that the session cookie works on a public route and returns 401 on `POST /models`, on download, and on the generic read and write routes.
- No UI code in `src` calls `/api/v1` with a cookie, so the change does not break a web caller. The OpenAPI document already shows only Bearer auth.
- `rest-models.test.ts` drops its local Voyage key stub. The project-level settings now do that job.
