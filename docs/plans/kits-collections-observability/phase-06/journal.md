<!-- refract-shared-version: 4.1.15 -->

# Phase 6 Journal: Kits in the REST API and the MCP server

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: <name, default, or n/a>
- Review Profile: openai
- Implementation Job: 84ed45b2-8883-4a42-a598-ef0ba2b41e2d
- Review Job: def626e4-d1cf-4949-a9a2-d43e539a0122, re-review 9a23488d-e8d2-43a6-b17d-8f798431f347
- Started: 2026-12-17T14:40:00Z
- Finished: 2026-12-17T14:55:00Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 6 / Started 2026-12-17T14:40:00Z / Finished 2026-12-17T14:55:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Kits are now available through 9 MCP tools and the `/api/v1/kits` REST routes, with OpenAPI entries and the `kitWrite` rate limit.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/mcp/tools/kits.ts | 9 kit tools |
| Modify | src/server/mcp/server.ts | Register `registerKitTools` |
| Create | src/app/api/v1/kits/route.ts | GET list, POST create |
| Create | src/app/api/v1/kits/[id]/route.ts | GET, PATCH, DELETE |
| Create | src/app/api/v1/kits/[id]/models/route.ts | POST add, DELETE remove, PUT order |
| Create | src/app/api/v1/kits/[id]/download/route.ts | 202 with Retry-After, 200, 409 on failed |
| Modify | src/server/api/openapi.ts | 9 kit route entries |
| Modify | src/server/auth/rate-limit.ts | Bucket `kitWrite` |
| Modify | src/server/services/kits.ts | `checkKitWrite` in `createKit` and `loadManagedKit` |
| Modify | src/server/services/schemas.ts | `kitModelsInput`, `listKitsQuery` |
| Create | tests/integration/rest-kits.test.ts | REST tests |
| Modify | tests/integration/mcp.test.ts | Kit tool tests |
| Modify | tests/integration/rest-requests.test.ts | OpenAPI path list |
| Modify | docs/plans/kits-collections-observability/phase-06/notes.md | Task 1 and Task 2 |
| Modify | docs/plans/kits-collections-observability/phase-06/journal.md | META and this response |
## NOTES
- phase-06/notes.md (## Task 1, ## Task 2). Fresh checks: vitest 3 files, 42 tests passed. `pnpm lint` passed. `pnpm typecheck` passed.
## SPEC COMPLIANCE
- Meets Spec? YES: each criterion has a passing test, and the 3 Done When commands pass. The 409 choice for `failed` is recorded in notes.md.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase 6 FIX 1 / Started 2026-12-17T15:10:00Z / Finished 2026-12-17T15:35:00Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
All 5 review findings are fixed with failing tests first, and the 3 checks pass.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/mcp/tools/kits.ts | `update_kit` returns `invalid_input` for no field. `reorder_kit_models` uses `reorderKitModelsInput` |
| Modify | src/server/services/schemas.ts | `updateKitFields`, `reorderKitModelsInput` |
| Modify | src/app/api/v1/kits/[id]/models/route.ts | PUT uses `reorderKitModelsInput` |
| Modify | src/server/api/openapi.ts | 202 and 409 download answers, PUT body schema |
| Modify | tests/integration/rest-kits.test.ts | Reorder, visibility, and OpenAPI tests |
| Modify | tests/integration/mcp.test.ts | Owner read key, update, reorder, and visibility tests |
| Modify | docs/plans/kits-collections-observability/phase-06/notes.md | `## Fix 1` |
| Modify | docs/plans/kits-collections-observability/phase-06/journal.md | This response |
## NOTES
- phase-06/notes.md (## Fix 1). Fresh checks: vitest 3 files, 48 tests passed. `pnpm lint` passed. `pnpm typecheck` passed.
- Deviation: `safeExtend` does not fix finding 1, because `kit` counts as a field. The handler checks with `updateKitInput.safeParse`.
- Follow-up: the kit visibility enum has no private value. Finding 3 uses an unknown id for the `not_found` case.
## SPEC COMPLIANCE
- Meets Spec? YES: each fix has a passing test and the 3 checks pass.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

Review job def626e4-d1cf-4949-a9a2-d43e539a0122 (profile openai):

# CODE QUALITY REVIEW
- Status: FAIL
- Findings: 3 blocking, 2 non-blocking.
- Scope checked: All 13 changed files in `refs/plans/kits-collections-observability/phase-06/base..HEAD` outside `docs/plans/`: the REST kit routes, MCP registration and tools, OpenAPI, rate limiting, kit services and schemas, and integration tests.

## Blocking

- [src/server/mcp/tools/kits.ts](/home/ngosi/projects/tripo3d/src/server/mcp/tools/kits.ts:39) — `update_kit` drops the shared schema’s requirement to supply at least one update field. A call with only `kit` passes MCP validation and reaches Drizzle with no values to set, producing `internal` instead of a validation error. Extend the refined schema with `updateKitInput.safeExtend(kitRef.shape)` and add a regression test for a kit-only call.
- [src/server/services/schemas.ts](/home/ngosi/projects/tripo3d/src/server/services/schemas.ts:80) — The shared mutation schema rejects `models: []` in both REST and MCP. An empty list is the exact member set of a newly created empty kit, and the Phase 5 reorder service accepts it. Give reorder its own schema that allows an empty list. Test that it succeeds for an empty kit and returns `invalid_input` without changing a nonempty kit.
- [src/app/api/v1/kits/[id]/download/route.ts](/home/ngosi/projects/tripo3d/src/app/api/v1/kits/%5Bid%5D/download/route.ts:9) — **Plan conflict.** Phase 6 says, “Each kit tool and route works for the owner and fails with `forbidden` for another user and for a read key on writes.” An authenticated non-owner can download a ready kit, fetch kit details, and list public kits in REST and MCP. That matches the design’s stated goal that “Visitors download the whole kit as one ZIP,” but fails the literal acceptance criterion. Amend the criterion to distinguish public or link-based reads from owner-only writes, then test those cases in both adapters. If owner-only reads are intended instead, enforce them in the shared services.

## Non-blocking

- [src/server/api/openapi.ts](/home/ngosi/projects/tripo3d/src/server/api/openapi.ts:371) — The kit download operation mentions `202` and `409` in prose but declares only `200`. Both actual responses fall under the default error schema, which matches neither body. Declare `202` with its `Retry-After` header and building body, and `409` with its failed body.
- [tests/integration/mcp.test.ts](/home/ngosi/projects/tripo3d/tests/integration/mcp.test.ts:721) — The read key belongs to a different user from the kit owner. For existing-kit mutations, the ownership check alone can make these assertions pass even if the read-only permission check regresses. Issue a read key to the kit owner and keep the separate non-owner write-key checks.

The Coordinator’s lint, typecheck, unit, integration, and e2e checks all passed at HEAD. A read-only probe reproduced the schema failures. No files were changed.

### Coordinator triage

- B1 update_kit with only `kit`: accepted. Fix in MCP schema, add regression test.
- B2 reorder rejects `models: []`: accepted. Reorder gets its own schema that allows an empty list.
- B3 plan conflict: ruling. DESIGN.md says visitors download the whole kit, so reads follow kit visibility. The criterion applies to writes. PLAN.md Phase 6 criterion amended. Fix adds tests: another user reads a public kit and cannot read a private kit, in REST and MCP.
- N1 OpenAPI 202 and 409: accepted, cheap. Declare both responses.
- N2 read key of another user: accepted, cheap. Use a read key of the kit owner for write denial tests.
- Correction after fix 1: kit visibility is `public` or `unlisted`, no private value. The criterion now reads: another user can read a public or unlisted kit by id, and an unlisted kit stays out of another user's kit list.

## Review Result

- Spec Status: PASS. Every Done When criterion has a test. File set matches. Kit adapters hold no SQL (rg exit 1). Coordinator ruling: the "hold no SQL" test list stays as is; the rg check covers the kit routes.
- Quality Status: PASS. Review def626e4-d1cf-4949-a9a2-d43e539a0122: 3 blocking (update_kit empty, reorder empty list, plan conflict on reads) and 2 non-blocking, all fixed in fix 1 (2f351176-3b3c-4ffc-9181-9df5283619d3). Re-review 9a23488d-e8d2-43a6-b17d-8f798431f347: PASS, no findings.
- Debt: none

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-06/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-06/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

### Re-review 9a23488d-e8d2-43a6-b17d-8f798431f347

# CODE QUALITY REVIEW

- Status: PASS
- Findings: None.
- Scope checked: `src/app/api/v1/kits/[id]/models/route.ts`, `src/server/api/openapi.ts`, `src/server/mcp/tools/kits.ts`, `src/server/services/schemas.ts`, `tests/integration/mcp.test.ts`, and `tests/integration/rest-kits.test.ts`. Reviewed Phase 6 context without treating it as part of the fix delta.
