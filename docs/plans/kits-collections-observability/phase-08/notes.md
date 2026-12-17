<!-- refract-shared-version: 4.1.15 -->

# Phase 8 Decision Notes

## Task 1

### Decisions made
- Tests cover accents, prefix, typo, ranking order, snippet ranges, kit member titles, public-only collections, and the symbols-only page.
- Scaffolding for RED: an inert `parseSearchQuery` and inert `searchKits` and `searchCollections`, so the failures are behavioral.

### Spec deviations
- none

### Tradeoffs accepted
- The first accent, prefix, and typo tests on titles already passed before the change, because the old title similarity matched them. A second test with the match in a description or tag fails before the change and guards the new behavior.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> `Tests 9 failed | 3 passed (12)`, for example `expected null to be 'drone'` and `tsquery: null` instead of `"ab:*"`.
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts` -> `Tests 9 failed | 20 passed (29)`: `expected [ Array(1) ] to include '<id>'` (description match), `expected undefined to be null` (snippet), `expected [] to deeply equal [ Array(1) ]` (kit and collection search).
  - GREEN: see Task 3 and Task 4.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `pnpm db:generate` made `drizzle/0005_lean_shadowcat.sql`. I added by hand: `unaccent`, the `polyshelf_simple` configuration, the IMMUTABLE wrapper `polyshelf_unaccent`, the `model_search_tsv_idx` re-creation (dropping the column dropped the index), and a backfill of `kit.member_text`.
- The model trigram indexes use `polyshelf_unaccent(title)`, `polyshelf_unaccent(tags_text)`, and `polyshelf_unaccent(description)`. `model_title_trgm_idx` keeps its name with the new expression.
- All generated columns use the constant configuration `polyshelf_simple`, so they are immutable.

### Spec deviations
- none

### Tradeoffs accepted
- Kits and collections get a GIN index on `search_tsv` only. DESIGN.md "Typo tolerance" names title, `tags_text`, and description, which exist only on models.

### Assumptions
- The wrapper function is not inlined, because its body calls a STABLE function and Postgres refuses to inline it. The migration ran, so the index creation accepted it.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: the Task 1 integration RED covers the model, kit, and collection columns, because the schema was unchanged.
  - GREEN: `pnpm db:generate` -> `No schema changes, nothing to migrate`. The integration test database applied all migrations, including 0005.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `parseSearchQuery` returns `to_tsquery` text. A phrase becomes `(a <-> b)`, an exclusion `!a`. The last term gets `:*` only when it is a plain word. A query with no positive word gives `tsquery: null`.
- `trigramText` is `null` when the words hold fewer than 3 characters.
- Trigram matching uses `<%` with `pg_trgm.word_similarity_threshold = 0.5` set by `SET LOCAL`, so the GIN indexes apply. The default 0.6 missed `Zepplin` for `zeppelin`.
- Order: tsquery match, then `ts_rank_cd` with normalization flag 1, then trigram similarity, then id. Flag 1 fixed a random tie between `Drone` and `Quadcopter Drone` for `dron`.
- `ts_headline` runs on the page ids only. Delimiters are U+0002 and U+0003. The SQL removes these characters from the text first. JavaScript converts them to `[start, end)` ranges in UTF-16 indices.
- Snippet source order for models: title, description, tags. `prompt` and `notes` never feed a snippet.
- Shared helpers (cursor, headline, rank, limits) live in `search-query.ts`, which avoids an import cycle between `models.ts`, `kits.ts`, and `search.ts`.

### Spec deviations
- none

### Tradeoffs accepted
- A trigram-only match has `snippet: null` and no highlights.
- A query that has only symbols returns an empty page before the Voyage AI call.

### Assumptions
- Update paths for a model title reach `enqueueKitRebuilds`. I read `updateModel`, `deleteModel`, and `setModelHidden` in `models.ts`, and each calls it, so `models.ts` has no change.

### Follow-ups for human
- Review the threshold 0.5 against real library data. The search latency metric shows cost.

### Test evidence
- RED -> GREEN:
  - RED: see Task 1.
  - GREEN: `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> `Tests 12 passed (12)`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts` -> model tests passed, 4 kit and collection tests still failing until Task 4 scope (kits.ts and collections.ts were done in the same step, see final run).
- Root cause (bugfix only): the flaky `dron` ordering came from equal `ts_rank_cd` values with a random id tie-break. A first full run failed once, and 4 later runs passed after flag 1.

## Task 4

### Decisions made
- `searchKits` and `searchCollections` use the offset cursor of `searchModels`, with 50 candidates.
- `kit.member_text` refreshes in `createKit`, in `changeMembers` (add, remove, reorder), and in `enqueueKitRebuilds`. The raw statement leaves `updated_at` alone. Only public, ready, not deleted members count.
- Kit search shows public, not deleted kits to every viewer, as `listKits` does with no owner filter. Collection search shows only `public` collections to every viewer, including the owner.
- `searchPageQuery` (q, limit, cursor) is the input of both new tools and routes.
- The REST search routes use `auth: "public"` and the anonymous `search_anon` rate limit, as `/models/search` does.
- `GET /models/search` needed no route change, because `searchModels` returns the new fields.

### Spec deviations
- `src/app/api/v1/models/search/route.ts` is unchanged. The service adds the fields.

### Tradeoffs accepted
- Kits and collections have no trigram typo match. Prefix and accent matching apply.
- `searchKits` repeats the card queries of `listKits` in `loadKitCards`. I left `listKits` as it was.

### Assumptions
- none

### Follow-ups for human
- No REST route test covers the 2 new routes beyond the OpenAPI path list. The routes only parse input and call the services.

### Test evidence
- RED -> GREEN:
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/mcp.test.ts tests/integration/rest-requests.test.ts` -> `Tests 3 failed | 42 passed (45)`: tool list `expected [ 'add_collection_models', …(37) ] to deeply equal [ …(39) ]`, `Tool search_kits not found`, and OpenAPI `.toHaveProperty() expects to receive a valid object, but got undefined`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts tests/integration/mcp.test.ts` -> `Test Files 2 passed (2)`, `Tests 58 passed (58)`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/rest-requests.test.ts` -> `Tests 16 passed (16)`.
- Root cause (bugfix only): none

## Final checks

- `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> 12 passed.
- `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts tests/integration/mcp.test.ts` -> 58 passed.
- `pnpm lint` -> `Checked 264 files in 341ms. No fixes applied.`
- `pnpm typecheck` -> passed.
- `pnpm db:generate` -> `No schema changes, nothing to migrate`.

## Fix 1

### Decisions made
- Item 1: `searchableKit()` (public, not deleted) now sits in the ranking, card, and snippet queries of `searchKits`. The collection card query also filters `public`. A test wrapper runs an UPDATE between the ranking query and the card query to show the drop.
- Item 2: `parseSearchQuery` now returns `excludedQuery`. A trigram candidate must satisfy `not (search_tsv @@ excludedQuery)`. A quoted token anywhere gives `trigramText: null`. Trigram text holds positive plain words only.
- Item 3: `-toy` gives `!toy`. `or` (any case) between terms starts a new AND group, joined by `|`. A leading, trailing, or doubled `or` is dropped, as `websearch_to_tsquery` does. A quoted `"or"` stays a word.
- Item 4: `headlineQuery` holds positive terms only. Kit, collection, and model snippets use it. With no positive term, the snippet is `null`.
- Item 5: the parser calls `normalize("NFC")` first. `WORD` now also accepts `\p{M}`, so a letter with no composed form stays in one word.
- Item 6: `searchQuery.q` is `trim().max(200)`. Missing `q` still fails. Empty and blank `q` return an empty page in REST and MCP.

### Spec deviations
- none

### Tradeoffs accepted
- A query with OR gets no typo matching, like a quoted phrase. The trigram text of an OR query would join words of different branches.
- A query with only exclusions skips the Voyage AI call. An embedding of `-toy` has no meaning, and vector candidates cannot honor an exclusion.
- Prefix matching still applies only when the last term is a plain positive word. `dron -toy` has no prefix.

### Assumptions
- none

### Follow-ups for human
- Debt kept as instructed: `member_text` refresh location, phrase matching across fields, semantic candidate filtering, and typo-only snippets.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> `Tests 6 failed | 11 passed (17)` (exclusion-only, OR, trigram with quote or OR, `excludedQuery`, `headlineQuery`, decomposed letter).
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts` -> `Tests 9 failed | 32 passed (41)`: `expected [ …(4) ] to not include '<id>'` (drone -toy), `expected [ …(2) ] to not include '<id>'` (phrase), `expected [] to include '<id>'` (exclusion-only and OR), `expected [ [ +0, 9 ], [ 10, 13 ] ] to deeply equal [ [ +0, 9 ] ]` (excluded word marked), `expected [] to deeply equal [ [ +0, 6 ] ]` (decomposed), and 3 `expected [ { …(8) } ] to deeply equal []` (kit and collection race).
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/mcp.test.ts tests/integration/rest-requests.test.ts` -> `Tests 2 failed | 46 passed (48)`: `/api/v1/models/search q=: expected 400 to be 200` and an MCP validation error for empty `q`.
  - GREEN: `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> `Tests 17 passed (17)`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts tests/integration/mcp.test.ts tests/integration/rest-requests.test.ts` -> `Test Files 3 passed (3)`, `Tests 89 passed (89)`.
  - GREEN: `pnpm lint` -> `Checked 264 files in 455ms. No fixes applied.` `pnpm typecheck` -> passed.
- Root cause (bugfix only): the first GREEN run of the exclusion-only and OR tests failed with Postgres error 42P10. The similarity expression `the literal 0` was rendered as `order by ... 0 desc`, which Postgres reads as a column position. It was a latent fault for any query with fewer than 3 trigram characters. The fix is `0::real`.

## Fix 2

### Decisions made
- Item 1: `loadCards` and `loadHighlights` in `search.ts` take the visibility conditions and add them to the id filter. `searchModels` passes `visibleConditions(viewer)`. `relatedModels` passes its own conditions. Category and tag filters are not repeated, because they are not visibility rules.
- Item 2: a word is `[\p{L}\p{N}][\p{L}\p{M}\p{N}]*`. A mark stays attached to its base. A lone mark is skipped.
- The race wrapper gets a `gateAt` argument. Model ranking runs in a transaction that the wrapper does not count, so the model test gates the first counted select.

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> `Tests 1 failed | 17 passed (18)` (combining marks gave a non-null tsquery).
  - RED: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts` -> `Tests 2 failed | 41 passed (43)`: `expected [ …(3) ] to deeply equal [ Array(1) ]` (hidden and unlisted models returned) and `expected "vi.fn()" to not be called at all, but actually been called 1 times` (Voyage call for combining marks).
  - GREEN: `pnpm exec vitest run --project unit tests/unit/search-query.test.ts` -> `Tests 18 passed (18)`.
  - GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts tests/integration/mcp.test.ts` -> `Test Files 2 passed (2)`, `Tests 73 passed (73)`.
  - GREEN: `pnpm lint` -> `Checked 264 files in 356ms. No fixes applied.` `pnpm typecheck` -> passed.
- Root cause (bugfix only): item 1: the card and snippet loads filtered by id only, so a row that changed after ranking still loaded. Item 2: the word pattern accepted a mark as its first character.
