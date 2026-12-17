<!-- refract-shared-version: 4.1.15 -->

# Phase 7 Journal: Collections

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: <name, default, or n/a>
- Review Profile: openai
- Implementation Job: 15c2f3d1-afd2-4a18-9f6e-ff39cb4bf803
- Review Job: 27cdaade-e4fa-4fa1-bb5d-b90acfc5d79f, cdfb1b47-e670-4322-afa5-29eb60874c0c, 35f9cdd3-ef94-4a2c-ad21-b04b303d7109
- Started: n/a
- Finished: 2026-12-17T08:12:52Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 7 / Started: n/a / Finished: 2026-12-17T08:12:52Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
Collections ship with the schema, migration, 8 service functions, 7 MCP tools, 3 REST route files, OpenAPI entries, and the `collectionWrite` bucket.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/db/schema.ts | enum `collection_visibility`, tables `collection` and `collection_item` |
| Create | drizzle/0004_friendly_robbie_robertson.sql | generated migration |
| Create | drizzle/meta/0004_snapshot.json | generated snapshot |
| Modify | drizzle/meta/_journal.json | generated journal entry |
| Modify | src/server/services/schemas.ts | collection input and query schemas |
| Modify | src/server/auth/rate-limit.ts | bucket `collectionWrite`, 120 per hour |
| Create | src/server/services/collections.ts | collection services |
| Create | src/server/mcp/tools/collections.ts | 7 MCP tools |
| Modify | src/server/mcp/server.ts | register `registerCollectionTools` |
| Create | src/app/api/v1/collections/route.ts | GET list, POST create |
| Create | src/app/api/v1/collections/[id]/route.ts | GET, PATCH, DELETE |
| Create | src/app/api/v1/collections/[id]/models/route.ts | POST add, DELETE remove |
| Modify | src/server/api/openapi.ts | 7 collection entries |
| Create | tests/integration/collections.test.ts | 19 service tests |
| Create | tests/integration/rest-collections.test.ts | 8 route tests |
| Modify | tests/integration/mcp.test.ts | tool list and 4 collection tests |
| Modify | tests/integration/rest-requests.test.ts | 7 paths in the OpenAPI list |
| Modify | docs/plans/kits-collections-observability/phase-07/notes.md | Task 1 to 3 blocks |
| Modify | docs/plans/kits-collections-observability/phase-07/journal.md | this response |
## NOTES
- phase-07/notes.md  (## Task 1, ## Task 2, ## Task 3, ## Final checks)
- Fresh checks: vitest 3 files, 55 passed. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? YES: each Done When item has a passing test, and the 3 listed commands pass.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase 7 FIX batch 1 / Started: n/a / Finished: 2026-12-17T08:23:06Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
All 7 review items are fixed in `collections.ts`, with 5 new failing tests turned green and 1 added coverage test.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/collections.ts | snapshot read, insert-result check, row lock, UUID normalization, empty-update check, visible `contains` |
| Modify | tests/integration/collections.test.ts | 5 new tests, plus audit helper |
| Modify | docs/plans/kits-collections-observability/phase-07/notes.md | `## Fix 1` block |
| Modify | docs/plans/kits-collections-observability/phase-07/journal.md | this response |
## NOTES
- phase-07/notes.md  (## Fix 1)
- Fresh checks: vitest 3 files, 60 passed. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: items 1 and 3 are races with no failing test, and item 7 passed before the fix. Both are in notes.md.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 7 FIX batch 2 / Started: n/a / Finished: 2026-12-17T08:30:47Z / Plan dir: docs/plans/kits-collections-observability
## SUMMARY
The 3 re-review items are fixed in `collections.ts`. The new guard test failed before the fix and passes now.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/collections.ts | locked delete, single `exists` query for `contains`, guard on 3 named fields |
| Modify | tests/integration/collections.test.ts | 1 new guard test |
| Modify | docs/plans/kits-collections-observability/phase-07/notes.md | `## Fix 2` block |
| Modify | docs/plans/kits-collections-observability/phase-07/journal.md | this response |
## NOTES
- phase-07/notes.md  (## Fix 2)
- Fresh checks: vitest 3 files, 61 passed. `pnpm lint` clean. `pnpm typecheck` clean.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: items 1 and 2 are races, so no test failed before the fix. Notes.md records this.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

Review job 27cdaade-e4fa-4fa1-bb5d-b90acfc5d79f (profile openai):

# CODE QUALITY REVIEW
- Status: FAIL
- Findings: 5 blocking, 6 non-blocking. Evidence and fixes below.
- Scope checked: All 17 non-plan files in `refs/plans/kits-collections-observability/phase-07/base..HEAD`: Drizzle migration and metadata, collection REST routes, server schema and services, MCP registration and tools, OpenAPI, rate limiting, and integration tests. All changed paths are allowed.

## Blocking

1. [src/server/services/collections.ts:264](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:264) **Collection authorization and member reads use different snapshots.** The first query can authorize a public collection. The owner can then make it private and add members before the member query at line 282. That query checks the collection ID but not its visibility, so the original viewer can receive members added after the collection became private. Read authorization, metadata, and members in one statement or one repeatable-read transaction.

2. [src/app/api/v1/collections/[id]/route.ts:22](</home/ngosi/projects/tripo3d/src/app/api/v1/collections/[id]/route.ts:22>) **Viewer-specific GET responses lack a cache policy.** The same URL can return a private collection for an owner session cookie and a 404 for a visitor, or different members for different viewers. The handler returns cacheable JSON without marking it private or non-storable. Set `Cache-Control: private, no-store` on collection GET responses, including visibility-dependent errors, and verify the header through the REST route.

3. [src/server/services/collections.ts:107](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:107) **Plan conflict: the managed-member exception is broader than the phase prompt.** The prompt says, “Member reads: show a member to a viewer only through `visibleModelCondition(viewer, ...)` or `managedModelCondition(viewer)` for the collection owner's own models, as `getKit` does.” The service applies the managed predicate without checking whether the model belongs to the collection owner. The [test at line 162](/home/ngosi/projects/tripo3d/tests/integration/collections.test.ts:162) expressly requires the broader behavior. DESIGN.md says, “The owner and admins see more, as in v1,” but does not resolve which owner controls this exception. Scope the exception to collection-owned models and update the test, or amend the phase prompt to authorize the broader rule.

4. [src/server/services/collections.ts:433](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:433) **Duplicate adds still change the collection.** `ON CONFLICT DO NOTHING` protects the item row, but `changeMembers` always changes `updatedAt` and records a mutation. DESIGN.md says, “Adding a model that is already in a kit or collection is a no-op.” Use the insert’s returned rows to determine whether membership changed, then touch and audit only on a change. Extend the duplicate test to assert that a no-op leaves `updatedAt` unchanged.

5. [src/server/services/collections.ts:430](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:430) **Permanent deletion can race with writes, and a committed write can return an error.** A delete between the managed lookup and the transaction can cause an add to fail on a foreign key, or an update at line 229 to return no row and throw after recording an audit entry. The post-commit detail read at line 436 can also fail after a successful membership change if the collection is deleted or thumbnail signing fails. Lock and recheck the collection in the write transaction, and build the response from that transaction’s state without making success depend on post-commit storage work.

## Non-blocking

1. [src/server/services/collections.ts:178](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:178) **Uppercase UUIDs fail on add.** PostgreSQL matches an uppercase UUID but returns it in lowercase. The case-sensitive JavaScript lookup then reports `not_found`. Normalize UUID references before matching and deduplicating. Leave slugs unchanged.

2. [src/server/services/collections.ts:276](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:276) **Plan conflict: the prescribed cursor helper accepts timestamps that PostgreSQL rejects.** The prompt says, “Reuse the same cursor helpers that `listKits` uses.” The decoder accepts `2025-02-30` because JavaScript normalizes it, but the SQL cast in both collection paging queries rejects it. Keep the shared cursor format and validate the decoded timestamp before passing it to SQL. Return `invalid_input` for malformed dates.

3. [src/server/mcp/tools/collections.ts:41](/home/ngosi/projects/tripo3d/src/server/mcp/tools/collections.ts:41) **Plan conflict: update validation lives in the adapters, not the service.** The prompt says, “MCP: copy `src/server/mcp/tools/kits.ts`,” and also says, “Business rules, permission checks, and validation live in the service.” The copied refinement protects MCP, and REST parses the same schema, but a direct `updateCollection(..., {})` call can still touch and audit the collection. Put the non-empty update check in the service and keep the adapters responsible for parsing transport input.

4. [src/server/services/collections.ts:412](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:412) **The future UI helper exposes hidden membership.** `listCollectionsForModel` returns `contains: true` for a hidden model from another owner because it checks the retained item row without applying member visibility. No REST route or MCP tool exposes this helper in Phase 7. Apply the shared member visibility rule to the flag and test that the item remains stored while the flag is suppressed.

5. [src/server/services/collections.ts:311](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:311) **Presigned collection thumbnails omit expiry metadata.** DESIGN.md calls for “presigned objects with `expiresAt`,” but the MCP detail response returns a bare thumbnail URL. Return the URL with its expiry, calculated from the same TTL used for signing.

6. [tests/integration/collections.test.ts:148](/home/ngosi/projects/tripo3d/tests/integration/collections.test.ts:148) **The test named for deleted and unready members only exercises deletion.** Add a member that becomes unready after insertion and assert that another viewer no longer sees it, or rename the test to match its coverage.

The Coordinator’s fresh lint, typecheck, unit, integration, and E2E checks all passed. No additional tests were run and no files were changed.

### Coordinator triage

- B1 snapshot between authorization and members: accepted. Read collection and members in one repeatable-read transaction.
- B2 no Cache-Control on viewer-aware GET: downgraded to debt. No REST route sets Cache-Control today (rg found none), so model and kit GET routes have the same gap. A fix belongs in apiRoute for all routes, outside this phase.
- B3 managed exception broader than the prompt: rejected. managedModelCondition(viewer) shows only models that the viewer owns, or all models to an admin. The viewer can already see those models, so nothing leaks. getKit uses the same rule. The prompt wording was imprecise; the getKit rule governs.
- B4 duplicate add touches updatedAt and audit: accepted.
- B5 delete race in writes: accepted for the lock and recheck inside the write transaction. The post-commit detail read is downgraded to debt, as kits do the same.
- N1 uppercase UUIDs on add: accepted.
- N2 cursor timestamp validation: downgraded to debt. The helper is shared with listKits.
- N3 non-empty update check in the service: accepted.
- N4 listCollectionsForModel shows hidden membership: accepted.
- N5 thumbnail expiresAt: downgraded to debt. getKit returns a bare thumbnailUrl too.
- N6 test name for unready members: accepted.

## Review Result

- Spec Status: PASS. Every acceptance criterion has a test. File set matches. Collection adapters hold no SQL (rg exit 1). Members use visibleModelCondition or managedModelCondition.
- Quality Status: PASS_WITH_DEBT. Review 27cdaade-e4fa-4fa1-bb5d-b90acfc5d79f: 5 blocking, 6 non-blocking. Accepted 3 blocking and 4 non-blocking, fixed in fix 1 (6f3ce3e3-c694-43b4-9e6d-ea32873d0c2f). Rejected B3 (managed rule matches getKit, no leak). Downgraded B2, B5 post-commit part, N2, N5 to debt. Re-review cdfb1b47-e670-4322-afa5-29eb60874c0c: 1 blocking, 2 non-blocking, fixed in fix 2 (de77d6cb-642b-4427-bc12-cb325e350afd). Re-review 35f9cdd3-ef94-4a2c-ad21-b04b303d7109: PASS.
- Debt: Viewer-aware REST GET responses set no Cache-Control (all routes, belongs in apiRoute) (owner: user); Collection write returns an error if the post-commit detail read fails (owner: user); Shared cursor decoder accepts dates that the SQL cast rejects (listKits and collections) (owner: user); Collection and kit thumbnail URLs omit expiresAt (owner: user)

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-07/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-07/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

### Re-review cdfb1b47-e670-4322-afa5-29eb60874c0c

# CODE QUALITY REVIEW

- Status: FAIL
- Findings:
  - **Blocking** — [src/server/services/collections.ts:290](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:290): `deleteCollection` still skips the in-transaction lock and recheck. If another transaction deletes the row after the initial lookup, this call reports success and writes an audit entry for a deletion it did not perform. Call `lockManagedCollection` before deleting so a missing row returns `not_found` without an audit entry.
  - **Non-blocking** — [src/server/services/collections.ts:458](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:458): `listCollectionsForModel` reads visibility and membership in separate snapshots. If an admin hides a visible model and then adds it to the collection between those reads, the helper can return `contains: true` even though the member was never visible. Compute `contains` with one `EXISTS` query that joins the model and applies the member visibility predicate.
  - **Non-blocking** — [src/server/services/collections.ts:261](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:261): The empty-update guard counts fields the service does not write. A direct caller can pass a variable with `name: undefined` and a defined extra property. The guard accepts it, then Drizzle throws `No values to set` instead of returning `invalid_input`. Check only `name`, `description`, and `visibility`.
- Scope checked: `src/server/services/collections.ts` and `tests/integration/collections.test.ts` in the fix delta.

### Coordinator triage (re-review 1)

- B1 deleteCollection skips the lock and recheck: accepted.
- N1 listCollectionsForModel separate snapshots: accepted, cheap. One EXISTS query.
- N2 empty-update guard counts unknown fields: accepted, cheap.
