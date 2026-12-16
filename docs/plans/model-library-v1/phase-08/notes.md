<!-- refract-shared-version: 4.1.13 -->

# Phase 8 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- `apiRoute` returns a `Response` from the route function unchanged. Any other value becomes a 200 JSON body. This lets routes return 201 and 204.
- A bad or missing Bearer key on a `public` route leaves the actor `null`. The route then runs as anonymous.
- Unknown errors log only `err.message` and return `{ error: { code: "internal", message: "Internal server error." } }`. A `ZodError` and a JSON `SyntaxError` map to `invalid_input`.
- Per-key rate limit uses the bucket key `key:<apiKeyId>`, so a key id never collides with a user id.
- The daily upload count, the advisory lock (`pg_advisory_xact_lock(hashtext('upload:<userId>'))`), and the `upload.create` audit insert now run in one transaction. The audit insert moved inside the transaction because the cap counts audit rows. A later audit insert would leave a window.
- Debt items from Phases 3, 4, 6, and 7 are tested in `tests/integration/rest-errors.test.ts` under `carried debt`.

### Spec deviations
- none

### Tradeoffs accepted
- `src/server/api/openapi.ts` also holds the REST-only input schemas (search, related, report, category, tag, request) and `requestView`. `schemas.ts` is outside the Files list, so these schemas live next to `buildOpenApi`.

### Assumptions
- A deleted model stays visible to its owner and admins (service behavior), so `GET` after `DELETE` returns 200 for the owner.

### Follow-ups for human
- The host shell exports a real `VOYAGE_API_KEY`. `.env.test` has none, so a test that searches reads the host key. During this phase one run of `rest-models.test.ts` reached Voyage AI before I stubbed the key (about 32 search calls with the query text `reindeer`, no notes). The test now stubs `VOYAGE_API_KEY` to an empty string. Other integration tests that call search or embeddings may read the host key too. A fix belongs in `vitest.config.ts` or `.env.test`, which this phase may not edit.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/rest-errors.test.ts` (inert `handler.ts` returning 501, old services) -> `Tests 16 failed | 1 passed (17)`. Examples: `expected 501 to be 404`; `expected false to be true` (auth `in` operator); `Failed query ... pg_strtoint32_safe` (download cursor 2147483648); `expected null to be 'invalid_input'` (report reason); `expected null to be 'rate_limited'` (key limit); `expected [ null x5 ] to have a length of 2` (concurrent upload cap); `expected [ undefined ] to deeply equal [ 209715200 ]` (getBuffer cap). The `relatedModels` limit test was tightened to `expected [] to have a length of 1` before the fix.
  - GREEN: `pnpm vitest run --project integration tests/integration/rest-errors.test.ts` -> `Tests 17 passed (17)`.
- Root cause (bugfix only): Phase 4 cursor: `decodeCursor` accepted up to 10 digits, and Postgres rejected values above int32 with `22003`, which surfaced as `internal`. The fix caps the value at 2147483647. Upload cap: the count ran outside the transaction and the audit row was written after it, so concurrent calls all read the same count.

## Task 2

### Decisions made
- Every write route uses `auth: "write"`. Download uses `auth: "read"`. Search applies `checkRateLimit("search_anon", hashIp(req.headers))` only when the actor is `null`.
- `DELETE /models/{id}` returns 204. `POST /models`, `/files`, and `/reports` return 201. `complete` returns the service result `{ status: "processing" }` with 200.
- `GET /models/search` accepts `tags` as a comma-separated string. `GET /models/{id}/related` takes `limit` from 1 to 24, default 12, and returns `{ items }`.
- `POST /models/{id}/reports` returns `{ ok: true }` because the service returns nothing.
- Route tests mock `@/server/queue/boss` so no pg-boss starts.

### Spec deviations
- none

### Tradeoffs accepted
- Routes cast `actor as NonNullable<typeof actor>` on `write` routes. `apiRoute` guarantees a non-null actor there, and the plan fixes the `fn` signature with `Actor | null`.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/rest-models.test.ts` (route stubs returning 501) -> `Tests 21 failed | 1 passed (22)`. Examples: `expected 501 to be 200`, `expected 501 to be 401`, `expected 501 to be 403`.
  - GREEN: `pnpm vitest run --project integration tests/integration/rest-models.test.ts` -> `Tests 22 passed (22)`.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `POST /categories` returns 200 and the category row, because `ensureCategory` returns the existing row for a known slug and the route cannot tell new from existing.
- Request responses go through `requestView`, which drops `apiKeyId`. `GET /requests` and `GET /requests/{id}` are public, as DESIGN.md says only download and write routes need a key. `?mine=true` needs a key.
- `fulfill` body is `{ "model": "<id or slug>" }`.
- `buildOpenApi` lists 21 operations on 15 paths, includes `/openapi.json`, uses `z.toJSONSchema(schema, { io: "input" })` for bodies and query parameters, and sets `security: [{ bearer: [] }]` on every non-public operation. Success bodies are described by status only. The Phase 4 schemas define inputs only.

### Spec deviations
- none

### Tradeoffs accepted
- Response bodies are not described in the OpenAPI document, because no Zod response schemas exist and the prompt lists none.

### Assumptions
- Public `GET /requests` is intended (DESIGN.md "Public read endpoints need no key").

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/rest-requests.test.ts` (stubs returning 501, `buildOpenApi` returning `{}`) -> `Tests 9 failed | 1 passed (10)`. Examples: `expected 501 to be 401`, `expected 501 to be 200`. The last failure is a `TypeError` on a null body that follows from the 501 response.
  - GREEN: `pnpm vitest run --project integration tests/integration/rest-requests.test.ts` -> `Tests 10 passed (10)`.
- Root cause (bugfix only): none

## Final checks

- `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/rest-models.test.ts tests/integration/rest-requests.test.ts tests/integration/rest-errors.test.ts` -> `Test Files 3 passed (3)`, `Tests 49 passed (49)`.
- `pnpm lint` -> `Checked 116 files in 90ms. No fixes applied.` `pnpm tsc --noEmit` printed no errors after the last source edit. Both ran as self-checks. The Coordinator runs the full set.

## Fix 1

### Decisions made
- `.env.test` now holds `VOYAGE_API_KEY=` (empty). The integration project already lets `.env.test` keys win over the host, so it gets the empty value.
- The unit project got `env: { VOYAGE_API_KEY: "" }` in `vitest.config.ts`.
- Playwright needs no edit: `playwright.config.ts` spreads `loadTestEnv()` after `process.env`, so the web server receives the empty value from `.env.test`. I did not run Playwright.
- The per-file `VOYAGE_API_KEY` stub in `rest-models.test.ts` was redundant and is removed.
- `apiRoute` passes `allowSession: channel === "rest" && opts.auth === "public"`. Routes with `auth` "read" or "write" never read a session cookie.

### Spec deviations
- none

### Tradeoffs accepted
- Other test files keep their own `vi.stubEnv("VOYAGE_API_KEY", ...)` calls. They are out of scope and still correct.

### Assumptions
- Next.js does not override an env var that is already set to an empty string when it starts the e2e web server.

### Follow-ups for human
- The earlier real Voyage AI calls (about 32 queries with the text `reindeer`) cannot be undone. Consider rotating the host key if policy requires it.

### Test evidence
- RED -> GREEN:
  - RED: `VOYAGE_API_KEY=fake-host-key pnpm vitest run --project integration tests/integration/smoke.test.ts tests/integration/rest-errors.test.ts` -> `Tests 2 failed | 19 passed (21)`: `expected 'fake-host-key' to be ''` in smoke.test.ts, and `expected 201 to be 401` for `POST /api/v1/models` with a session cookie in rest-errors.test.ts.
  - RED: `VOYAGE_API_KEY=fake-host-key pnpm vitest run --project unit tests/unit/env.test.ts` -> `Tests 1 failed | 7 passed (8)`: `expected 'fake-host-key' to be ''`.
  - GREEN: `VOYAGE_API_KEY=fake-host-key pnpm test` -> `Test Files 11 passed (11)`, `Tests 84 passed (84)`.
  - GREEN: `pnpm test:integration` -> `Test Files 20 passed (20)`, `Tests 235 passed (235)`.
  - GREEN: `VOYAGE_API_KEY=fake-host-key pnpm test:integration` -> `Test Files 20 passed (20)`, `Tests 235 passed (235)`.
- Other checks: `pnpm lint` -> `Checked 116 files ... No fixes applied.` `pnpm typecheck` -> no errors. `pnpm build` -> completed and lists the `/api/v1` routes.
- Root cause (bugfix only): the integration project sets only the keys that `.env.test` lists, so an unset key keeps the host value. `handler.ts` passed `allowSession: true` for every rest route, so a session cookie resolved an actor on key routes.
