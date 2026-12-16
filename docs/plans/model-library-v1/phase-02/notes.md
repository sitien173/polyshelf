<!-- refract-shared-version: 4.1.13 -->

# Phase 2 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- Installed `better-auth` 1.7.30 and `@better-auth/api-key` 1.7.30 as dependencies. Generated `auth-schema.ts` with `npx auth@1.7.30 generate` (the `auth` CLI at the same version) and a temporary config that I deleted afterward. The older `@better-auth/cli` was installed, found deprecated at 1.4.21, and removed. I reverted the `pnpm-workspace.yaml` placeholders it added.
- `schema.ts` re-exports `auth-schema.ts`, so drizzle-kit reads one schema entry.
- Foreign keys to `user.id` use `text`, because Better Auth ids are text. `api_key_id` columns are plain `text` without a foreign key, because the plugin table `apikey` can lose rows while the audit and event history must stay.
- Text columns `description`, `prompt`, `notes` default to the empty string. `license` defaults to `all-rights-reserved`. `visibility` defaults to `public`. `status` defaults to `draft`.
- Extra indexes beyond DESIGN.md: owner, category, status plus visibility, and created_at on `model`. Plus tag, model, status, and target lookups on the link, request, report, event, and audit tables.

### Spec deviations
- none

### Tradeoffs accepted
- The generated `user.role` column is nullable text from Better Auth. The Phase 3 auth config must set the default role `user`.

### Assumptions
- The `apikey` table shape comes from `@better-auth/api-key` 1.7.30, which uses `reference_id` and a `config_id` column.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/schema.test.ts` with an inert `runMigrations` and `seedCategories` -> 6 failed. Examples: `AssertionError: expected [] to include 'user'`, `expected [ 'plpgsql' ] to include 'vector'`.
  - GREEN: same command after Task 2 implemented the scripts -> 6 passed after one test fix (tsvector text prints weight D without a label, so the assertion changed to `/'delta':4( |$)/`).
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `runMigrations` resolves the folder `drizzle/` from `import.meta.dirname`. It creates both extensions before it calls the migrator.
- The test helper is `setupTestDb()`. Biome flags a name that starts with `use` outside a component, so I used another name.
- The helper creates a database `test_<random>` and drops it with `WITH (FORCE)` after the file. After the run no `test_*` database remained.
- `seedCategories` uses slug `name.toLowerCase()` and `ON CONFLICT DO NOTHING` on `slug`.

### Spec deviations
- none

### Tradeoffs accepted
- `getDb()` caches one pool for the process.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/schema.test.ts` -> `Tests  6 failed` (see Task 1).
  - GREEN: `pnpm vitest run --project integration tests/integration/schema.test.ts` -> `Tests  6 passed (6)`.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `toSlug` maps `đ` to `d` before it strips marks, because NFKD does not decompose `đ`.
- `ensureCategory` follows `merged_into_id` one level, so a merged slug returns the target category.
- `mergeCategories` also moves `model_request.category_id`, repoints categories that already merged into the source, rejects equal ids with `invalid_input`, and rejects a merged target with `conflict`. It writes audit action `category.merge`. All steps run in one transaction.
- `listCategories` hides merged categories. `modelCount` counts public, ready, not deleted models.
- `normalizeTags` skips blank entries, keeps the first spelling per slug, and throws `invalid_input` for a name over 40 characters or more than 20 tags after dedupe. It does not truncate.
- `setModelTags` replaces the full tag set. `tags_text` holds tag names joined by one space. It throws `not_found` for an unknown model.
- `listTags` returns only tags with at least one public, ready, not deleted model, ordered by count then name.

### Spec deviations
- none

### Tradeoffs accepted
- `audit` takes `Db`. The merge passes the transaction handle with a type cast so the audit row commits with the merge.

### Assumptions
- Over-length tags and over-count lists are errors, not silent truncation. The prompt says "max" without a rule.

### Follow-ups for human
- Confirm that errors, not truncation, match the intended API behavior for tags.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project unit tests/unit/slug.test.ts` -> `Tests 4 failed | 1 passed`, for example `expected 'Xe Hơi Đẹp' to be 'xe-hoi-dep'`.
  - RED: `pnpm vitest run --project integration tests/integration/categories.test.ts tests/integration/tags.test.ts` with inert services -> `Tests  19 failed | 1 passed`, for example `expected '' to be 'Low Poly Sci-Fi'`.
  - GREEN: `pnpm vitest run --project unit tests/unit/slug.test.ts` -> `Tests  5 passed (5)`.
  - GREEN: `pnpm vitest run --project integration tests/integration/categories.test.ts tests/integration/tags.test.ts` -> `Tests  20 passed (20)`.
  - Final: both Done When commands passed once: unit 5 passed, integration 3 files and 26 tests passed.
- Root cause (bugfix only): none

## Validation fix 1

### Decisions made
- Root cause: `biome check .` also checks the generated files `drizzle/meta/*.json`. drizzle-kit writes them in its own layout, so Biome reported format errors. I ran `pnpm biome check --write drizzle`, which formatted 2 JSON files. `drizzle/0000_naive_gorgon.sql` is unchanged. `pnpm db:generate` afterward reports "No schema changes, nothing to migrate".

### Spec deviations
- none

### Tradeoffs accepted
- The next `pnpm db:generate` writes the JSON files in drizzle-kit layout again, and `pnpm lint` fails again until someone formats them or adds `drizzle` to the Biome ignore list. `biome.json` is outside the Phase 2 file set, so I did not edit it.

### Assumptions
- none

### Follow-ups for human
- Add `drizzle/meta` to the `biome.json` ignore list in a later phase that may edit `biome.json`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm lint` -> exit 1, `drizzle/meta/_journal.json format` and one snapshot JSON format errors (2 errors).
  - GREEN: `pnpm lint` -> `Checked 38 files in 15ms. No fixes applied.`
- Fresh Verification Checks, once each: `pnpm install --frozen-lockfile` Already up to date. `pnpm lint` pass. `pnpm typecheck` pass. `pnpm test` 2 files, 12 tests passed. `docker compose -f compose.test.yaml up -d --wait` both containers Healthy. `pnpm test:integration` 4 files, 28 tests passed. `pnpm build` Compiled successfully. `docker compose --env-file .env.example config --quiet` no output.
- Root cause (bugfix only): Biome lints generated drizzle JSON that drizzle-kit does not format.

## Fix 1

### Decisions made
- Changed the `model.license` default in `src/server/db/schema.ts` from `all-rights-reserved` to `cc-by-4.0`, as DESIGN.md requires.
- Deleted `drizzle/` and ran `pnpm db:generate`. The new migration is `drizzle/0000_nosy_mathemanic.sql`. Line 49 reads `"license" "model_license" DEFAULT 'cc-by-4.0' NOT NULL`. I did not edit the SQL.
- Added `!drizzle/meta` to `files.includes` in `biome.json`. Biome formatted that file once. `pnpm lint` passes after regeneration.

### Spec deviations
- none

### Tradeoffs accepted
- Biome no longer checks `drizzle/meta/*.json`. Biome still checks the migration SQL path, which it does not parse.

### Assumptions
- No database is deployed, so replacing the initial migration is safe, as the finding states.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/schema.test.ts` -> `AssertionError: expected 'all-rights-reserved' to be 'cc-by-4.0'`, `Tests  1 failed | 6 passed (7)`.
  - GREEN: `pnpm test:integration` -> `Test Files  4 passed (4)`, `Tests  29 passed (29)`.
- Other checks, once each: `pnpm lint` pass, `pnpm typecheck` pass, `pnpm test` 12 passed, `pnpm db:generate` after regeneration -> "No schema changes, nothing to migrate".
- Root cause (bugfix only): the schema default did not match DESIGN.md, and Biome checked drizzle-kit JSON output.
