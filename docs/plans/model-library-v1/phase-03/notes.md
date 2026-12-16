<!-- refract-shared-version: 4.1.13 -->

# Phase 3 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- `auth.ts` exports `createAuth(db)`, memoized `getAuth()`, and `auth` as a lazy Proxy. Importing the module does not read the environment, so `next build` works without secrets. Integration tests bind `getDb` to the per-file test database through `process.env.DATABASE_URL`.
- API key plugin: prefix `mlk_`, plugin rate limit disabled (this phase owns rate limits), metadata off, key hashing left on.
- `ADMIN_EMAILS` role: user create hook sets `admin` or `user`. Session create hook promotes a listed user at each sign-in.
- The `better-auth/next-js` `nextCookies` plugin is enabled so server actions can set cookies.

### Spec deviations
- none

### Tradeoffs accepted
- The lockfile resolves two `@better-fetch/fetch` versions (1.1.21 for `@better-auth/api-key`, 1.3.3 for `better-auth`). The plugin type then fails the `BetterAuthPlugin` check. `auth.ts` casts the plugin with `as unknown as ApiKeyPlugin`. Runtime is not affected. I tried `pnpm add @better-fetch/fetch@1.3.3`. It did not change the api-key resolution and it wrote placeholder lines to `pnpm-workspace.yaml`, so I restored `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` from HEAD.

### Assumptions
- The route test and actor tests cover the auth wiring. No test calls Google OAuth.

### Follow-ups for human
- `pnpm install --frozen-lockfile` and any `pnpm` run after a package change print `ERR_PNPM_IGNORED_BUILDS` for `@prisma/client@5.22.0` and `better-sqlite3@12.11.1`. Both are optional peers pulled in by the lockfile. The Coordinator may need `allowBuilds` entries or a lockfile cleanup. This phase did not change them.
- Dedupe `@better-fetch/fetch` in a later lockfile change, then remove the cast in `src/server/auth/auth.ts`.

### Test evidence
- RED -> GREEN:
  - RED: none. Task 1 is configuration. Its behavior is covered by the Task 2 and Task 3 tests, which load `auth.ts`.
  - GREEN: `node_modules/.bin/tsc --noEmit` -> no errors after the cast.
- Root cause (bugfix only): none

## Task 2

### Decisions made
- `actorFromHeaders` reads only `Authorization: Bearer <key>`. It calls `auth.api.verifyApiKey` with that key. A Bearer key that is invalid never falls back to a session.
- Permission maps from stored statements: `models` with `write` gives `read+write`, else `read`. A key without `models: ["read"]` resolves to `null`.
- Banned users resolve to `null` for both keys and sessions.
- `api-keys.ts` uses the plugin only for key creation (hashing and generation). List and revoke use Drizzle on the `apikey` table with an owner filter, because the plugin endpoints need a session. List selects no `key` column.
- Service functions use `getDb()` because the interface in the prompt has no `db` argument.
- `permissionStatements` and `permissionFromStatements` live in `api-keys.ts` and `actor.ts` imports them.
- `tests/integration/helpers/auth.ts` was written in this task because the tests need it. It closes the shared pool before the test database drops.

### Spec deviations
- `createTestApiKey` and `createTestUser` exist before Task 3 as the tests need them.

### Tradeoffs accepted
- Key expiry accepts 1 to 365 days to match the plugin limits.

### Assumptions
- `x-api-key` is not a supported credential, so it returns `null`.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project integration tests/integration/actor.test.ts` against inert stubs -> `Tests  4 failed | 5 passed (9)`. First failure: `AssertionError: expected null to deeply equal { …(5) }`. Others: `expected undefined to be 'read+write'`, `requireActor` did not throw `AppError`.
  - RED: `pnpm exec vitest run --project integration tests/integration/api-keys.test.ts` against inert service stubs -> `Tests  8 failed | 2 passed (10)`. Failures include `expected false to be true`, `expected null to be 'forbidden'`, `expected null not to be null`, `expected null to be 'not_found'`.
  - GREEN: `pnpm vitest run --project integration tests/integration/actor.test.ts tests/integration/api-keys.test.ts` -> `Test Files  2 passed (2)`, `Tests  28 passed (28)`.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- `rate-limit.ts` is an in-memory token bucket with continuous refill. Limits: `search_anon` 30 per minute, `upload` 60, `download` 120, `request` 30, `report` 20 per hour. It prunes full buckets when the map has more than 10000 entries.
- `hashIp` hashes `IP_HASH_SALT:<first x-forwarded-for value>` with SHA-256. A missing header hashes the text `unknown`.
- The test login route reads `process.env.TEST_AUTH` and `process.env.NODE_ENV` per request. It returns 404 unless `TEST_AUTH` is `1` and `NODE_ENV` is not `production`. It creates or finds the user, applies `role` when it is `admin`, creates a session, and sets a signed session cookie.
- Route and session tests are in `tests/integration/actor.test.ts`. The prompt lists no separate route test file.
- The session hook uses `instance.$context` because `internalAdapter.createSession` calls hooks without an endpoint context.

### Spec deviations
- none

### Tradeoffs accepted
- The route does not use `setSessionCookie`, which needs an endpoint context. It signs the cookie with `makeSignature` from `better-auth/crypto`.

### Assumptions
- Test cookies use `Path=/; HttpOnly; SameSite=Lax` without `Secure`, since the test server uses http.

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `pnpm exec vitest run --project unit tests/unit/rate-limit.test.ts tests/unit/ip.test.ts` against inert stubs -> `Tests  10 failed | 3 passed (13)`. Failures: `expected null to be 'rate_limited'`, `expected '' to match /^[0-9a-f]{64}$/`.
  - RED: `pnpm exec vitest run --project integration tests/integration/actor.test.ts` against a stub route that returns 500 -> `Tests  7 failed | 11 passed (18)`. Failures: `expected 500 to be 404`, `expected 500 to be 200`.
  - One more RED after the route: `promotes an existing ADMIN_EMAILS user at sign-in` failed with `expected 'user' to be 'admin'`. Root cause: the session hook used `ctx?.context.internalAdapter`, and `ctx` is undefined when the route calls `internalAdapter.createSession`. Fix: use `instance.$context`.
  - GREEN: `pnpm vitest run --project unit tests/unit/rate-limit.test.ts tests/unit/ip.test.ts` -> `Test Files  2 passed (2)`, `Tests  13 passed (13)`.
  - GREEN: `pnpm vitest run --project integration tests/integration/actor.test.ts tests/integration/api-keys.test.ts` -> `Test Files  2 passed (2)`, `Tests  28 passed (28)`.
- Root cause (bugfix only): the session hook case above.

## Fix 1

### Decisions made
- Item 1: the route calls `getAuth().handler(request)` for GET and POST. `auth.ts` is unchanged, so the lazy `auth` Proxy has no `has` trap and nothing imports it for `toNextJsHandler`.
- Item 2: `getWebActor` copies the request headers, deletes `authorization`, and then resolves the session cookie. `requireWebActor` rejects `channel !== "web"` and `apiKeyId !== null`.
- Item 3: the test login route reads `process.env.TEST_AUTH` and `process.env.BETTER_AUTH_URL` per request. It is active only when `TEST_AUTH === "1"` and the URL host is `localhost` or `127.0.0.1`. It does not check `NODE_ENV`.
- Items 4 and 5: `rate-limit.ts` is a sliding window log per `bucket:key`. The Map holds at most 10000 keys. Each call deletes and re-sets its key, so the first Map key is the least recently used. Eviction removes that key in O(1). Window trimming costs at most the bucket maximum (120).

### Spec deviations
- none

### Tradeoffs accepted
- Eviction can reset the budget of an evicted key. This needs more than 10000 other distinct keys inside the window.
- Under `pnpm build && pnpm start` the test login route is active when `TEST_AUTH=1` and `BETTER_AUTH_URL` is local. Deployments must not set `TEST_AUTH`.

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - Item 1 RED: `pnpm exec vitest run --project integration tests/integration/auth-route.test.ts` -> `TypeError: auth is not a function` in `answers GET /api/auth/get-session without a server error` and `answers POST /api/auth/sign-out without a server error`. GREEN: same file -> `Tests  2 passed (2)`.
  - Item 2 RED: `pnpm exec vitest run --project integration tests/integration/actor.test.ts tests/integration/api-keys.test.ts` -> `getWebActor ignores a Bearer key` failed with `expected { …(5) } to be null`. `getWebActor uses the session cookie and ignores a Bearer key` failed with a key owner user id. `rejects a web actor that authenticated with an API key` failed with `expected null to be 'forbidden'`. GREEN: both files pass.
  - Item 3 RED: same command -> `returns 404 when BETTER_AUTH_URL host is not local` failed with `expected 200 to be 404`. `returns 200 under NODE_ENV production ... 127.0.0.1` failed with `expected 404 to be 200`. GREEN: both pass. The test `returns 404 when TEST_AUTH is unset` stays green.
  - Item 4 RED: `pnpm exec vitest run --project unit tests/unit/rate-limit.test.ts` -> `rejects the 31st call at t=2s after 30 calls at t=0` failed (31st call did not throw). GREEN: same file -> `Tests  10 passed (10)`.
  - Item 5 RED: same command -> `bounds stored keys and evicts the oldest first` failed (`evict-first` stayed limited after 10000 other keys). GREEN: same file passes.
  - Final: `pnpm lint` -> `Checked 50 files in 22ms. No fixes applied.` `pnpm typecheck` -> no errors. `pnpm test` -> `Tests  27 passed (27)`. `pnpm test:integration` -> `Test Files  7 passed (7)`, `Tests  63 passed (63)`. `pnpm build` -> compiled, routes `/api/auth/[...all]` and `/api/test/login` listed.
- Root cause (bugfix only): item 1, `toNextJsHandler` checks `"handler" in auth` and the Proxy had no `has` trap, so it treated `auth` as a function. Item 2, `getWebActor` forwarded the Authorization header to `actorFromHeaders`.
