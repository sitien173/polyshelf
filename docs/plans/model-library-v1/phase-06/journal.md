<!-- refract-shared-version: 4.1.13 -->

# Phase 6 Journal: Embeddings, hybrid search, related models, and demo seed

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T14:07:29Z
- Finished: 2026-12-16T14:20:00Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 6 / Started 2026-12-16T14:07:29Z / Finished 2026-12-16T14:20:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Phase 6 delivers Voyage AI embeddings, the embed job with hash skip and retry, hybrid RRF search with lexical fallback, related models, the demo seed, and the 8 Phase 5 debt fixes.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/services/embeddings.ts | Voyage client, text builder, hash, LRU query cache, breaker |
| Create | src/server/services/search.ts | rrfMerge, searchModels, relatedModels |
| Create | src/server/db/seed-demo.ts | seedDemo with 6 demo models, inline validation |
| Modify | src/worker/jobs/embed-model.ts | Embed job with content hash skip and upsert |
| Modify | package.json | Script db:seed:demo |
| Modify | src/server/queue/boss.ts | queueOptions with policy and retry options (approved by refract ask) |
| Modify | src/worker/index.ts | Use queueOptions, pass db to embedModel, includeMetadata for validate-upload (approved by refract ask) |
| Modify | src/server/storage/s3.ts | getBuffer maxBytes with Range, ObjectTooLargeError (debt) |
| Modify | src/worker/jobs/validate-upload.ts | Retry rethrow, capped read, thumbnail link, sniff size (debt) |
| Modify | src/worker/jobs/cleanup.ts | Reject pending rows of removed staging objects (debt) |
| Modify | src/worker/images.ts | Magic bytes check, 8192*8192 pixel limit (debt) |
| Modify | src/worker/files/sniff.ts | Binary STL length check (debt) |
| Modify | src/worker/glb/validate.ts | No buffer copy (debt) |
| Modify | src/server/services/files.ts | Fresh file id for each upload (debt) |
| Create | tests/unit/embeddings.test.ts | 14 tests |
| Create | tests/unit/rrf.test.ts | 4 tests |
| Create | tests/integration/search.test.ts | 16 tests including seedDemo |
| Create | tests/integration/embed-job.test.ts | 6 tests |
| Modify | tests/unit/sniff.test.ts, tests/unit/images.test.ts, tests/unit/glb-validate.test.ts | Debt tests |
| Modify | tests/integration/files.test.ts, tests/integration/worker-validate.test.ts | New row id behavior, debt tests |
| Modify | docs/plans/model-library-v1/phase-06/notes.md | Task 1 to 5 blocks |
| Modify | docs/plans/model-library-v1/phase-06/journal.md | META and this response |
## NOTES
- phase-06/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4, ## Task 5: Phase 5 debt)
- Fresh checks: `pnpm vitest run --project unit tests/unit/embeddings.test.ts tests/unit/rrf.test.ts` -> 18 passed. `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/search.test.ts tests/integration/embed-job.test.ts` -> 22 passed.
- Other runs: `pnpm test` 83 passed. files.test.ts and worker-validate.test.ts 39 passed with PLAYWRIGHT_BROWSERS_PATH=0. `pnpm typecheck` passed. I did not run the full Coordinator checks.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every Done When item passes. Follow-ups in notes.md: DESIGN.md has no reindeer description, so I wrote it. `render-thumbnail.ts` reads the GLB without a cap. Queue options apply only to new queues. `db:seed:demo` was not run against a real database.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job 71dfdf3d-828b-4586-90e8-a6051992bbd3

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, src/server/db/seed-demo.ts:104-108: `fixture()` reads files from `tests/fixtures`. `.dockerignore` excludes `tests`, so `pnpm db:seed:demo` fails inside the `app` or `worker` container with ENOENT. Fix: move the two GLB fixtures that the seed uses to a path that the image includes, such as `src/server/db/demo-assets/`. Another option is to add `!tests/fixtures` to `.dockerignore` and copy that folder in the runtime stage.
  - non-blocking, src/server/db/seed-demo.ts:110-121,146-149: idempotency depends only on owner and title. If inline validation fails on the first run, for example because SeaweedFS is not reachable, the demo model stays `draft` or `failed`. Each later run skips it because the title already exists. Fix: skip a demo only when it has a ready GLB. Otherwise create a new upload for the existing model and validate it again.
  - non-blocking, src/server/services/search.ts:701-721: `relatedModels` passes the caller's `limit` to the vector query and the category query with no upper bound. A route that forwards a user value can ask for very many rows. Fix: clamp `limit` to 1 to 24 in `relatedModels`.
- Scope checked: package.json, src/server/db/seed-demo.ts, src/server/queue/boss.ts, src/server/services/embeddings.ts, src/server/services/files.ts, src/server/services/search.ts, src/server/storage/s3.ts, src/worker/files/sniff.ts, src/worker/glb/validate.ts, src/worker/images.ts, src/worker/index.ts, src/worker/jobs/cleanup.ts, src/worker/jobs/embed-model.ts, src/worker/jobs/validate-upload.ts, docs/plans/model-library-v1/phase-06/notes.md and prompt.md (claims and debt list only), list of changed test files
```

I found no blocking defect. The three findings are debt for later phases.

**Facts:**
- **Embedding text:** `buildEmbeddingText` joins only title, description, tags, and prompt. The `embed-model` job selects `title`, `description`, `prompt`, and the tag names. It never selects `notes`.
- **Voyage request:** the body is `{ input, model: "voyage-4", input_type, output_dimension: 1024 }`. The query path uses `AbortSignal.timeout(2000)`. Error messages hold only the HTTP status, and the query path logs only `error.name`, so the key never reaches a log or an error.
- **Breaker and cache:** the breaker opens for 60 s after 3 failures in a row. The LRU cache holds 500 entries of normalized query text. `getQueryEmbedding` returns `null` when the key is missing or when Voyage fails.
- **Search filters:** visibility, category with its merge target, and every tag are in both the lexical query and the vector query, before `limit 50`. The vector query runs `SET LOCAL hnsw.iterative_scan = relaxed_order` in a transaction. If the vector query fails, search falls back to `mode: "lexical"`.
- **RRF:** `rrfMerge` gives each id 1 / (k + rank) with k = 60, using ranks that start at 1. The sort is stable.
- **Embed job:** the job skips the Voyage call when both `content_hash` and `embed_model` match. A Voyage failure throws. `queueOptions("embed-model")` sets `retryLimit: 5`, `retryDelay: 30`, and `retryBackoff: true`.
- **Edits outside the Files list:** the edits outside the phase Files list match the "Debt to resolve in this phase" list in `prompt.md` or the approvals that `notes.md` records. Each of the 8 debt items has a matching code change:
  - `getBuffer` sends a Range request and throws `ObjectTooLargeError`.
  - A transient error is rethrown until the last retry.
  - Cleanup marks pending rows `rejected`.
  - `images.ts` checks the raster magic bytes and sets `8192 * 8192` as the pixel limit.
  - The binary STL length check is in `sniff.ts`.
  - `validate.ts` passes the GLB without a copy.
  - A ready media row with role `thumbnail` sets `thumbnailMediaId`.
  - `createUpload` uses a fresh file id.
- **DESIGN.md:** DESIGN.md gives only the title "Cute Reindeer with Red Scarf". It has no example description, tags, or prompt. This confirms the worker's claim, so the worker wrote that text.
- **Checks:** the coordinator ran every Verification Check, and each exited 0. `pnpm test:integration` reported 157 passed tests.

**Inferences:**
- **Thumbnail job cap:** `render-thumbnail.ts` still calls `getBuffer` without a byte cap. The file is outside this range, and the debt list did not include it. A later phase should pass `MAX_GLB_BYTES` there.
- **Queue options:** these apply only when a queue is first created. That has no effect now, because no deployed database exists.

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: seed-demo.ts reads tests/fixtures, which .dockerignore excludes; move the demo GLBs to src/server/db/demo-assets/ so db:seed:demo works in the container (owner Phase 10); seed-demo.ts idempotency: skip a demo model only when it has a ready GLB; otherwise re-upload and re-validate (owner Phase 10); seed-demo.ts reindeer text: use the user example verbatim except the brand phrase. Description "A cute reindeer figurine wearing a cozy red scarf with a golden bell, standing on a snowy base with pinecones and holly. Warm Christmas character with detailed fur texture." Tags: creatures & animals, rendering_realistic, reindeer, christmas, cuteanimal. Prompt "A small brown reindeer with large antlers wearing a thick red knitted scarf with a gold bell attached, standing on a snowy ground decorated with pine branches and pinecones." (owner Phase 10); search.ts relatedModels: clamp limit to 1..24 (owner Phase 8); render-thumbnail.ts: pass MAX_GLB_BYTES to getBuffer (owner Phase 8)
- Triage: 0 blocking; 3 non-blocking accepted as debt plus 1 reviewer inference (thumbnail byte cap) and 1 Coordinator finding (reindeer example text should follow the user request) recorded as debt. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-06/base
- Phase implementation ref: refs/plans/model-library-v1/phase-06/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.
