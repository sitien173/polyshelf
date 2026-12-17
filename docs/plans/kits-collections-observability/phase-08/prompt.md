# Phase 8: Better search for models, kits, and collections

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Search ignores accents, matches partial words and small typos, explains matches, and covers kits and public collections in REST and MCP.
- Phase Request: Implement DESIGN.md "Search": the `unaccent` extension and `polyshelf_simple` configuration, rebuilt `model.search_tsv`, `kit.member_text` and `kit.search_tsv`, `collection.search_tsv`, trigram indexes, the query parser with prefix matching, typo tolerance, snippets with highlight ranges, `search_kits` and `search_collections` tools, and the REST search routes.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-08/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 7 are done. Key facts: `apiRoute` requires a `route` template option. Errors log only through `errorSummary(err)`. Read keys may call `list_*`, `get_*`, `search_*`, `get_upload_status`, and `download_*`. `Page<T> = { items, nextCursor }`, default 24, maximum 60. Phase 5 added `visibleModelCondition` and `managedModelCondition` in `src/server/services/visibility.ts` and the kit tables. Phase 6 added kit MCP tools and REST routes. Phase 7 added collections (`collection_visibility` is `public`, `unlisted`, or `private`) with services in `src/server/services/collections.ts`, tools in `src/server/mcp/tools/collections.ts`, and routes under `src/app/api/v1/collections/`. Latest migration is `drizzle/0004_friendly_robbie_robertson.sql`.
- Code Context: 
  - Today `model.search_tsv` in `src/server/db/schema.ts` line 144 is a generated column with `to_tsvector('simple', ...)` and weights A title, B tags_text, C description, D prompt. Keep the weights. Change only the configuration to `polyshelf_simple`.
  - Today `src/server/services/search.ts` builds `websearch_to_tsquery('simple', q)` (line 109), ranks by `ts_rank_cd`, and merges Voyage results with `rrfMerge` in `searchModels` (line 239). Keep the hybrid merge for models.
  - `src/server/db/migrate.ts` already runs `CREATE EXTENSION IF NOT EXISTS vector` and `pg_trgm` before the migrations. Put `CREATE EXTENSION IF NOT EXISTS unaccent` and the configuration in the new migration SQL, as PLAN.md says.
  - `unaccent(text)` is STABLE, so an index expression cannot call it. Create an IMMUTABLE wrapper, for example `polyshelf_unaccent(text)` that calls `public.unaccent('public.unaccent'::regdictionary, $1)`, and use it in the trigram indexes and in the query expressions that must match those indexes.
  - drizzle-kit may not regenerate a changed generated column correctly. Check the generated SQL and write the drop and add of `model.search_tsv` and its index by hand if needed. The snapshot must match `schema.ts`, so `pnpm db:generate` afterwards reports no changes.
  - `kit.member_text`: hold the titles of the members in position order, but only of members that every visitor sees (public, ready, not deleted), so a hidden model title never appears in kit search or a snippet. Refresh it in the kit member writes in `kits.ts`, and in `enqueueKitRebuilds` in `kits.ts`, which every model change already calls (models.ts lines 259, 276, 313; files.ts lines 446, 550; validate-upload.ts line 275). Read `updateModel` in `src/server/services/models.ts` and confirm that a title change reaches `enqueueKitRebuilds`. If one change path does not, add the call there; `models.ts` joins the file set only for this.
  - Kit search shows only kits that `listKits` shows to the viewer. Collection search returns only `public` collections, for every viewer.
  - `ts_headline` runs only on the rows of the current page. Use delimiter characters that cannot occur in the text, such as `StartSel=\u0002, StopSel=\u0003`, then strip them and convert them to `[start, end)` ranges in JavaScript string indices. `snippet` is plain text.
  - Trigram: `word_similarity` only when the query has 3 or more characters. Rank tsquery matches by `ts_rank_cd` first, then trigram-only matches by similarity.
  - Paging for kit and collection search: copy the cursor style of `searchModels`.
  - Each new REST path goes in the OpenAPI path list test in `tests/integration/rest-requests.test.ts`. Each new MCP tool goes in the tool list test in `tests/integration/mcp.test.ts`.
  - Integration vitest runs need the prefix `PLAYWRIGHT_BROWSERS_PATH=0`.
- Interfaces:
- Creates: `src/server/services/search-query.ts`: `export function parseSearchQuery(q: string): { tsquery: string | null; trigramText: string | null }`, where `tsquery` is a `to_tsquery` string built only from sanitized words, with `:*` on the last word.
- Changes: `searchModels` results gain `snippet: string | null` and `highlights: [number, number][]`.
- Creates: `searchKits(db, storage, viewer, query: SearchQuery): Promise<Page<KitCard & { snippet: string | null; highlights: [number, number][] }>>` in `kits.ts`, and `searchCollections(db, storage, viewer, query): Promise<Page<CollectionCard & { snippet: string | null; highlights: [number, number][] }>>` in `collections.ts`.

## Invariants & Boundaries
- Preserve: Voyage AI hybrid search stays for models only. Query text reaches Postgres only as bound parameters. Private and unlisted collections never appear in search. Snippets are plain text, never HTML.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Modify: `src/server/db/schema.ts`, `drizzle/` (generated migration with hand-written SQL for the extension and configuration, snapshot, and journal)
- Create: `src/server/services/search-query.ts`; Modify: `src/server/services/search.ts`, `src/server/services/kits.ts` (keep `member_text` current), `src/server/services/schemas.ts`
- Modify: `src/server/mcp/tools/models.ts` (`search_models` returns `snippet` and `highlights`), `src/server/mcp/tools/kits.ts` (`search_kits`), `src/server/mcp/tools/collections.ts` (`search_collections`)
- Create: `src/app/api/v1/kits/search/route.ts`, `src/app/api/v1/collections/search/route.ts`; Modify: `src/app/api/v1/models/search/route.ts`, `src/server/api/openapi.ts`
- Create: `tests/unit/search-query.test.ts`; Modify: `tests/integration/search.test.ts`, `tests/integration/mcp.test.ts`
- Modify: `src/server/services/collections.ts` (`searchCollections`), `src/server/services/models.ts` (only if a title change path misses the kit refresh), `tests/integration/rest-requests.test.ts` (only the OpenAPI path list)

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-08/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-08/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing unit tests for `parseSearchQuery`: phrases, exclusions, prefix on the last word, symbols only, and empty input. Write failing integration tests for `cafe` → `Café`, `dron` → `Drone`, `quadcoptor` → `Quadcopter Drone`, kit member titles, public-only collections, snippet ranges, and ranking order.
- task-2: Add the migration: `CREATE EXTENSION IF NOT EXISTS unaccent`, the `polyshelf_simple` configuration, the rebuilt model column, the kit and collection columns, and GIN trigram indexes on unaccented title, `tags_text`, and description.
- task-3: Implement the parser, the ranking (tsquery matches by `ts_rank_cd` first, then trigram matches by similarity, trigram only for 3 or more characters), and `ts_headline` on the current page only with delimiter characters converted to ranges.
- task-4: Add `search_kits`, `search_collections`, the REST routes, and the new fields in `search_models` and `GET /models/search`.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- The 3 example searches in DESIGN.md success criterion 7 return the expected model first.
- A kit is found by the title of one of its members.
- A private collection is never returned by `search_collections`, even for its owner.
- `highlights` ranges point at the matched words inside `snippet`.
- Existing search tests pass, and Voyage hybrid results still merge for models.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm exec vitest run --project unit tests/unit/search-query.test.ts`
  - `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/search.test.ts tests/integration/mcp.test.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- No string concatenation of user input into SQL.
- Generated columns use only immutable expressions.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-08/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-08/journal.md`, then return that block and the matching status line from `erp.md`.
