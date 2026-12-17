<!-- refract-shared-version: 4.1.15 -->

# Phase 8 Journal: Better search for models, kits, and collections

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/kits-collections-observability/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: openai
- Implementation Job: 8b2f5781-7729-4001-a1d0-8b45b89aa4b0
- Review Job: n/a
- Started: 2026-12-17T07:51:51Z
- Finished: 2026-12-17T08:46:51Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 8 / Started 2026-12-17T07:51:51Z / Finished 2026-12-17T08:46:51Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Search now ignores accents, matches partial words and small typos, returns snippets with highlight ranges, and covers kits and public collections in REST and MCP.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/db/schema.ts | polyshelf_simple model tsvector, kit member_text and search_tsv, collection search_tsv, unaccented trigram indexes |
| Create | drizzle/0005_lean_shadowcat.sql | Extension, configuration, IMMUTABLE wrapper, columns, indexes, member_text backfill |
| Modify | drizzle/meta/_journal.json | Journal entry for 0005 |
| Create | drizzle/meta/0005_snapshot.json | Snapshot for 0005 |
| Create | src/server/services/search-query.ts | parseSearchQuery, cursor, rank, headline, and highlight helpers |
| Modify | src/server/services/search.ts | New lexical ranking, trigram match, snippet and highlights |
| Modify | src/server/services/kits.ts | member_text refresh, searchKits |
| Modify | src/server/services/collections.ts | searchCollections |
| Modify | src/server/services/schemas.ts | searchPageQuery |
| Modify | src/server/mcp/tools/models.ts | search_models description |
| Modify | src/server/mcp/tools/kits.ts | search_kits |
| Modify | src/server/mcp/tools/collections.ts | search_collections |
| Create | src/app/api/v1/kits/search/route.ts | GET /kits/search |
| Create | src/app/api/v1/collections/search/route.ts | GET /collections/search |
| Modify | src/server/api/openapi.ts | Two new paths, search summary |
| Create | tests/unit/search-query.test.ts | Parser tests |
| Modify | tests/integration/search.test.ts | Accent, prefix, typo, ranking, snippet, kit, collection tests |
| Modify | tests/integration/mcp.test.ts | Tool list, snippet fields, search tools test |
| Modify | tests/integration/rest-requests.test.ts | OpenAPI path list |
| Modify | docs/plans/kits-collections-observability/phase-08/notes.md | Task 1 to 4 blocks |
| Modify | docs/plans/kits-collections-observability/phase-08/journal.md | META and this response |
## NOTES
- phase-08/notes.md (## Task 1, ## Task 2, ## Task 3, ## Task 4, ## Final checks)
- Fresh checks: unit 12 passed. Integration search and mcp 58 passed. rest-requests 16 passed. lint, typecheck, and db:generate clean.
## SPEC COMPLIANCE
- Meets Spec? YES: every Done When item passes. Kits and collections have no trigram typo match, which DESIGN.md names for model fields only.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE


# EXTERNAL RESPONSE
## META
- Phase 8 Fix 1 / Started 2026-12-17T08:20:22Z / Finished 2026-12-17T09:00:22Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Search now applies the visibility predicate to card and snippet queries, honors exclusions, phrases, and OR in typo matching and highlights, normalizes input to NFC, and returns an empty page for an empty or blank q in REST and MCP.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/search-query.ts | Rewrote the parser: OR groups, exclusion-only, `headlineQuery`, `excludedQuery`, no trigram with a quote or OR, NFC |
| Modify | src/server/services/search.ts | Excluded-term filter on trigram candidates, headline from positive terms, no vector call without a positive term, `0::real` order fix |
| Modify | src/server/services/kits.ts | `searchableKit()` predicate in all search queries, headline query |
| Modify | src/server/services/collections.ts | Public predicate in the card query, headline query |
| Modify | src/server/services/schemas.ts | `q` may be empty, maximum 200 kept |
| Modify | tests/unit/search-query.test.ts | Parser tests for the new rules |
| Modify | tests/integration/search.test.ts | Service tests and a race wrapper |
| Modify | tests/integration/mcp.test.ts | Empty q and 201 characters |
| Modify | tests/integration/rest-requests.test.ts | Empty q and 201 characters for 3 routes |
| Modify | docs/plans/kits-collections-observability/phase-08/notes.md | Fix 1 block |
| Modify | docs/plans/kits-collections-observability/phase-08/journal.md | This response |
## NOTES
- phase-08/notes.md (## Fix 1)
- Fresh checks: unit 17 passed. Integration (search, mcp, rest-requests) 89 passed. lint and typecheck clean.
- The route and tool files needed no change, because the schema change reaches them.
## SPEC COMPLIANCE
- Meets Spec? YES: items 1 to 6 each have a failing test first and a passing test now. Recorded debt is unchanged.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

# EXTERNAL RESPONSE
## META
- Phase 8 Fix 2 / Started 2026-12-17T08:53:35Z / Finished 2026-12-17T09:08:35Z / Plan dir docs/plans/kits-collections-observability
## SUMMARY
Model search now applies the visibility conditions to its card and snippet loads, and a lone combining mark no longer counts as a word.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/server/services/search.ts | Visibility conditions in `loadCards` and `loadHighlights` |
| Modify | src/server/services/search-query.ts | Word pattern starts with a letter or digit |
| Modify | tests/unit/search-query.test.ts | Combining-mark test |
| Modify | tests/integration/search.test.ts | Model race test, combining-mark service test, `gateAt` in the wrapper |
| Modify | docs/plans/kits-collections-observability/phase-08/notes.md | Fix 2 block |
| Modify | docs/plans/kits-collections-observability/phase-08/journal.md | This response |
## NOTES
- phase-08/notes.md (## Fix 2)
- Fresh checks:
  - Unit test: 18 passed.
  - Integration `search.test.ts` and `mcp.test.ts`: 73 passed.
  - `pnpm lint` and `pnpm typecheck`: clean.
- Both items have a failing test first. The RED outputs are in notes.md.
## SPEC COMPLIANCE
- Meets Spec? YES: both items have a failing test first and a passing test now.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

Review job 8f4b4a3c-b98d-4981-a1e5-ef98bc451431 (profile openai):

# CODE QUALITY REVIEW
- Status: FAIL
- Findings: 8 blocking, 1 non-blocking. Evidence and fixes below.
- Scope checked: All 19 changed files in `refs/plans/kits-collections-observability/phase-08/base..HEAD`, excluding `docs/plans/`. This covers the migration and metadata, schema, services, REST and OpenAPI, MCP, and tests.

## Blocking

1. [collections.ts:593](/home/ngosi/projects/tripo3d/src/server/services/collections.ts:593) and [kits.ts:785](/home/ngosi/projects/tripo3d/src/server/services/kits.ts:785): **Search can return content after it becomes nonpublic.** The ranking queries check visibility, but the queries that load cards and snippets filter only by ID. If a collection becomes private after ranking and before loading, the response can include the private row, its description, and a snippet. Kit card and snippet loading has the same gap when a kit becomes unlisted or is deleted. Apply visibility predicates where the response rows are read, or rank and load the page in a single statement.

2. [kits.ts:238](/home/ngosi/projects/tripo3d/src/server/services/kits.ts:238): **plan conflict. Hidden member titles can remain searchable.** The phase prompt says, “Refresh it in the kit member writes in `kits.ts`, and in `enqueueKitRebuilds` in `kits.ts`.” That hook runs after the model change can commit and catches refresh failures. A concurrent search can read the old `member_text`; if the refresh fails, that stale title can remain searchable and appear in snippets. Maintain the index text in the same transaction as changes to title or public eligibility. Serialize refreshes per kit and leave ZIP enqueueing after commit.

3. [search.ts:151](/home/ngosi/projects/tripo3d/src/server/services/search.ts:151): **plan conflict. Fuzzy matching bypasses phrases and exclusions.** The design says trigram matching “adds results that the tsquery misses,” but also says the parser “keeps `websearch_to_tsquery` behaviour for quoted phrases and `-` exclusions.” A read-only PostgreSQL probe confirmed that `Drone Toy` fails `drone & !toy` but passes the new trigram fallback at the configured threshold. `Truck Fire` also passes fuzzy matching for `"fire truck"`. Treat phrases and exclusions as hard filters, including for semantic candidates, and apply typo expansion only to eligible positive terms.

4. [search-query.ts:46](/home/ngosi/projects/tripo3d/src/server/services/search-query.ts:46): **The parser regresses existing Boolean queries.** The new parser returns no candidates for `-toy` and treats `OR` as a required literal in `castle OR drone`. The prior PostgreSQL parser produces `!'toy'` and `'castle' | 'drone'`, respectively. Preserve those operators when building the sanitized query. Add service tests that distinguish Boolean matching from trigram fallback.

5. [search-query.ts:115](/home/ngosi/projects/tripo3d/src/server/services/search-query.ts:115): **Highlights can mark words that did not match.** A PostgreSQL probe confirmed that `drone -"toy car"` matches `Drone toy truck`, but `ts_headline` marks both `Drone` and `toy`. The service turns both markers into highlight ranges. Build a separate highlight query from positive terms and verify phrase occurrences before emitting their ranges.

6. [search-query.ts:12](/home/ngosi/projects/tripo3d/src/server/services/search-query.ts:12): **Combining marks split words in accent-insensitive queries.** A decomposed `café` inside `caféteria` becomes two query terms, `cafe & teria:*`, although PostgreSQL tokenizes that spelling as one word. Normalize query text before tokenization and keep combining marks attached to their base characters. Test composed and decomposed input against the same indexed text.

7. [schemas.ts:165](/home/ngosi/projects/tripo3d/src/server/services/schemas.ts:165): **The new REST and MCP searches reject empty input and accept 200 characters.** The picked schema inherits `.trim().min(1).max(200)`, so empty or whitespace-only input never reaches the service’s empty-page branch. The design requires an empty page for empty input and rejection at 200 characters. Align the search schema with those boundaries and test them through the adapters.

8. [schema.ts:192](/home/ngosi/projects/tripo3d/src/server/db/schema.ts:192) and [schema.ts:259](/home/ngosi/projects/tripo3d/src/server/db/schema.ts:259): **Quoted phrases can match across unrelated fields.** PostgreSQL concatenates the vectors without a positional gap. A kit titled `Fire` with a description starting with `Truck` can match `"fire truck"` even though neither field contains the phrase. The new collection vector has the same behavior. Add a positional gap at field boundaries or verify phrase matches within individual fields before accepting a candidate.

## Non-blocking

1. [search.ts:175](/home/ngosi/projects/tripo3d/src/server/services/search.ts:175): **Typo-only results do not explain why they matched.** The headline uses the original misspelling, and the new integration test explicitly expects a null snippet for `pterodactil` → `Pterodactyl`. Keep the nullable response contract, but return an excerpt from the field that won the trigram match and highlight the matching span when it can be identified reliably.

The Coordinator reported all five check suites passing. The diff uses bound parameters for query text and immutable expressions for generated columns. I ran read-only PostgreSQL probes for the disputed matching and highlighting behavior. No files or Git state were changed.

### Coordinator triage

- B1 card and snippet loads skip visibility: accepted.
- B2 member_text refresh after commit: downgraded to debt. The stale window lasts from the model commit to the refresh in the same request, and a refresh failure only logs. A same-transaction refresh needs changes in models.ts, files.ts, and validate-upload.ts.
- B3 trigram bypasses phrases and exclusions: accepted for trigram candidates. Trigram candidates must not match an excluded term, and trigram matching is off when the query has a phrase. Semantic candidates that ignore exclusions are pre-existing v1 behavior: debt.
- B4 parser drops a lone exclusion and OR: accepted.
- B5 highlights mark excluded words: accepted. Build the headline query from positive terms only.
- B6 combining marks split words: accepted. Normalize to NFC before tokenizing.
- B7 search input bounds: ruling. An empty or whitespace-only q returns an empty page in all three searches (DESIGN.md Errors). The maximum stays max(200), as in v1; DESIGN.md says "as in v1".
- B8 phrase across field boundaries: downgraded to debt. model.search_tsv has had the same concatenation since v1. This is match quality, not correctness of visibility.
- N1 typo-only results have no snippet: debt.

## Review Result

- Spec Status: PASS. Every acceptance criterion has a test. File set matches; models.ts and the models search route needed no change. The only sql.raw interpolates a numeric constant. Snippets never use prompt or notes.
- Quality Status: PASS_WITH_DEBT. Review 8f4b4a3c-b98d-4981-a1e5-ef98bc451431: 8 blocking, 1 non-blocking. Accepted B1, B3 (trigram part), B4, B5, B6; ruled B7 (empty q gives empty page, max 200 kept); downgraded B2, B8, N1, semantic exclusions to debt. Fix 1 (18b478d7-5f1d-48d2-83e4-8734f5667bd1). Re-review ef53a5f4-5cc0-4e8f-97f0-3e269b4ecca0: 2 blocking fixed in fix 2 (3728fa5d-e64c-4d3e-bdb1-b467c1d7a428). Re-review da2a1c79-6d15-4d57-aec0-e58d37b65679: PASS.
- Debt: kit.member_text refresh runs after the model commit; a stale hidden title can match until refresh, and a refresh failure only logs (owner: user); Semantic model candidates ignore query exclusions (v1 behavior) (owner: user); Quoted phrases can match across field boundaries in search_tsv (v1 behavior for models) (owner: user); Typo-only matches return no snippet (owner: user); Trigram threshold 0.5 needs review against real library data (owner: user)

## Final Checkpoint

- Phase base ref: refs/plans/kits-collections-observability/phase-08/base
- Phase implementation ref: refs/plans/kits-collections-observability/phase-08/impl
- Plan commit ref: refs/plans/kits-collections-observability/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

### Re-review ef53a5f4-5cc0-4e8f-97f0-3e269b4ecca0

# CODE QUALITY REVIEW

- Status: FAIL
- Findings:
  - **Blocking:** [search.ts:330](/home/ngosi/projects/tripo3d/src/server/services/search.ts:330) — Model search still loads cards and snippets by ID without rechecking visibility. A model made unlisted, hidden from the viewer, or deleted after ranking can still appear in the response. Apply `visibleConditions(viewer)` to both loads and add a regression test that changes visibility between ranking and loading.
  - **Blocking:** [search-query.ts:24](/home/ngosi/projects/tripo3d/src/server/services/search-query.ts:24) — The new tokenizer accepts standalone combining marks as words. Three standalone acute accents produce a headline query and trigram text, so model search can call Voyage and return semantic results instead of an empty page. Require each word to start with a letter or digit while keeping attached marks, and add a marks-only regression test.
- Scope checked: Fix delta `6fc210ee73ddc55e57d6e36a895c2876dd2e7c94..HEAD`, excluding `docs/plans/`: `src/server/services/{collections,kits,schemas,search-query,search}.ts`, `tests/integration/{mcp,rest-requests,search}.test.ts`, and `tests/unit/search-query.test.ts`.

### Coordinator triage (re-review 1)

- B1 model card and snippet loads skip visibility: accepted, cheap.
- B2 standalone combining marks form words: accepted, cheap.
