<!-- refract-shared-version: 4.1.13 -->

# Phase 3 Journal: Authentication, actor resolution, API keys, and rate limits

<!-- Created by the worker per worker-contract.md. Append every block; keep earlier sections. -->

## META

- Plan: docs/plans/model-library-v1/PLAN.md
- Implementation Profile: default
- Consultation Profile: n/a
- Review Profile: default
- Implementation Job: n/a
- Review Job: n/a
- Started: 2026-12-16T20:00:00Z
- Finished: 2026-12-16T20:25:00Z

## Implementation Response

<!-- Worker appends each full `# EXTERNAL RESPONSE` block here without overwriting prior blocks. -->

# EXTERNAL RESPONSE
## META
- Phase 3 / Started 2026-12-16T20:00:00Z / Finished 2026-12-16T20:25:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Phase 3 added Better Auth with Google, api-key, and admin plugins, `actorFromHeaders` and `requireActor`, API key services, `ADMIN_EMAILS` promotion, rate limits, IP hashing, and a guarded test login route.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Create | src/server/auth/auth.ts | Better Auth instance, lazy `auth`, admin role hooks |
| Create | src/server/auth/actor.ts | `actorFromHeaders`, `requireActor`, `getWebActor` |
| Create | src/server/auth/ip.ts | `hashIp` |
| Create | src/server/auth/rate-limit.ts | `checkRateLimit` token bucket |
| Create | src/server/services/api-keys.ts | `createApiKey`, `listApiKeys`, `revokeApiKey`, permission mapping |
| Create | src/lib/auth-client.ts | Browser auth client |
| Create | src/app/api/auth/[...all]/route.ts | Better Auth route handler |
| Create | src/app/api/test/login/route.ts | Test-only login route |
| Create | tests/unit/rate-limit.test.ts | Rate limit unit tests |
| Create | tests/unit/ip.test.ts | IP hash unit tests |
| Create | tests/integration/actor.test.ts | Actor, session, test login, admin tests |
| Create | tests/integration/api-keys.test.ts | API key service tests |
| Create | tests/integration/helpers/auth.ts | `createTestUser`, `createTestApiKey`, `bindAuthToTestDb` |
| Modify | docs/plans/model-library-v1/phase-03/notes.md | Task 1 to 3 blocks |
| Modify | docs/plans/model-library-v1/phase-03/journal.md | META and this response |
## NOTES
- phase-03/notes.md (## Task 1, ## Task 2, ## Task 3)
- Fresh checks: unit `Tests 13 passed (13)`. Integration `Tests 28 passed (28)`. `tsc --noEmit` shows no errors. `biome check` on the changed files shows no errors.
- Debt for the Coordinator: `pnpm install --frozen-lockfile` prints `ERR_PNPM_IGNORED_BUILDS` for `@prisma/client@5.22.0` and `better-sqlite3@12.11.1`. The lockfile has two `@better-fetch/fetch` versions, so `auth.ts` casts the api-key plugin. Both are in notes.md Task 1.
## SPEC COMPLIANCE
- Meets Spec? WITH_DEBT: every Done When check passes. The lockfile issues above are non-blocking follow-ups, and I did not run the Coordinator checks (`pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm build`).
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

### Fix 1

# EXTERNAL RESPONSE
## META
- Phase 3 FIX batch 1 / Started 2026-12-16T21:00:00Z / Finished 2026-12-16T21:20:00Z / Plan dir docs/plans/model-library-v1
## SUMMARY
Fixed the auth route handler, web actor key bypass, test login guard, and rate limiter (sliding window with a 10000 key bound), each with RED then GREEN tests.
## FILES MODIFIED
| Action | Path | Change |
|---|---|---|
| Modify | src/app/api/auth/[...all]/route.ts | Call `getAuth().handler(request)` |
| Modify | src/server/auth/actor.ts | `getWebActor` drops the Authorization header |
| Modify | src/server/services/api-keys.ts | `requireWebActor` rejects `apiKeyId !== null` |
| Modify | src/app/api/test/login/route.ts | Guard by `TEST_AUTH` and local `BETTER_AUTH_URL` host |
| Modify | src/server/auth/rate-limit.ts | Sliding window, bounded Map, O(1) eviction |
| Modify | tests/unit/rate-limit.test.ts | Sliding window and bound tests |
| Modify | tests/integration/actor.test.ts | Login guard and `getWebActor` tests |
| Modify | tests/integration/api-keys.test.ts | API key actor rejection test |
| Create | tests/integration/auth-route.test.ts | Real Request through the auth route |
| Modify | docs/plans/model-library-v1/phase-03/notes.md | Fix 1 block |
| Modify | docs/plans/model-library-v1/phase-03/journal.md | This response |
## NOTES
- phase-03/notes.md (## Fix 1)
- Fresh checks: `pnpm lint` clean. `pnpm typecheck` clean. `pnpm test` 27 passed. `pnpm test:integration` 63 passed in 7 files. `pnpm build` succeeded.
## SPEC COMPLIANCE
- Meets Spec? YES: all 5 items pass with RED to GREEN evidence and the listed checks pass.
## CLARIFICATIONS NEEDED
None
## NEXT
TASK_COMPLETE

## Quality Review

<!-- Coordinator appends the independent review response here. -->

### Review job e665ceb8-d059-4953-8c2d-6ac3f326dfa2

```text
# CODE QUALITY REVIEW
- Status: FAIL
- Findings:
  - blocking, src/server/auth/auth.ts:82-84 with src/app/api/auth/[...all]/route.ts:4: every `/api/auth/*` request fails with "TypeError: auth is not a function", so Google sign-in, sign-out, and session endpoints do not work. Fix: in the route, write `const handler = (request: Request) => getAuth().handler(request); export const GET = handler; export const POST = handler;`. Another option is to add `has: (_t, prop) => Reflect.has(getAuth(), prop)` to the Proxy.
  - blocking, src/server/auth/actor.ts:62-64 with src/server/services/api-keys.ts:41-45: `getWebActor` accepts a Bearer key and returns an actor with channel `web`. `requireWebActor` checks only the channel. A server action that calls `createApiKey(await getWebActor(), ...)` therefore lets a holder of a `read` key create a `read+write` key. Fix: call `actorFromHeaders` in `getWebActor` with an option that ignores the Bearer header, and make `requireWebActor` also reject `actor.apiKeyId !== null`.
  - non-blocking, plan conflict, src/app/api/test/login/route.ts:13: `next build` replaces `process.env.NODE_ENV` with "production" in the build output, so the route always returns 404 under `pnpm build && pnpm start`. Later e2e tests cannot log in. The plan says: "The test login route exists only when `TEST_AUTH=1` and `NODE_ENV` is not `production`" and "Playwright starts the app with `pnpm build && pnpm start`". Fix: let the coordinator decide which rule wins. One option is to gate the route only on `TEST_AUTH === "1"` and make sure that the production Compose and Dockerfile never set `TEST_AUTH`.
  - non-blocking, plan conflict, src/server/auth/rate-limit.ts:20-23: the token bucket refills continuously at 0.5 tokens per second. Thus 30 calls at t=0 and a 31st call at t=2s succeed, and about 59 calls can pass in one minute. The plan says "in-memory token bucket" and "The 31st anonymous search call within one minute throws `rate_limited`". Fix: use a fixed window or a sliding window count, or record that the criterion applies only to a burst.
  - non-blocking, src/server/auth/rate-limit.ts:17,26-36,50: above 10000 entries, `prune` deletes only full buckets and runs on every call. Many distinct keys, such as a spoofed `x-forwarded-for` on a host without Caddy, make the map grow without a limit and make each call O(n). Fix: after `prune`, delete the oldest entries in Map insertion order until `state.size <= MAX_ENTRIES`.
  - non-blocking, src/server/services/api-keys.ts:51-62: the name rule "1 to 32 characters" applies only in the service. The plugin endpoint `POST /api/auth/api-key/create`, mounted by the catch-all route, accepts any name from a session user. Fix: set the plugin options for the name length, or block the plugin's client endpoints if only the service may create keys.
  - non-blocking, src/server/auth/actor.ts:17: `loadUser` rejects every user with `banned = true` and ignores `banExpires`. A user whose ban has expired stays locked out. Fix: allow the user when `banExpires` is in the past.
- Scope checked: src/app/api/auth/[...all]/route.ts, src/app/api/test/login/route.ts, src/lib/auth-client.ts, src/server/auth/actor.ts, src/server/auth/auth.ts, src/server/auth/ip.ts, src/server/auth/rate-limit.ts, src/server/services/api-keys.ts, tests/integration/actor.test.ts, tests/integration/api-keys.test.ts, tests/integration/helpers/auth.ts, tests/unit/ip.test.ts, tests/unit/rate-limit.test.ts
```

**Facts:**
- **Route failure:** better-auth 1.7.30 `toNextJsHandler` runs `"handler" in auth ? auth.handler(request) : auth(request)`. The `auth` Proxy has no `has` trap and its target is `{}`, so the `in` test returns false. I ran a test with the installed `next-js.mjs` and the same Proxy pattern. The result was `ERROR TypeError auth is not a function`.
- **Route tests:** no test sends a request through `src/app/api/auth/[...all]/route.ts`. The integration tests call `getAuth()` and the test login handler directly, so the passing checks do not cover this route.
- **Bearer precedence:** `actorFromHeaders` checks a Bearer token before the session. `getWebActor` calls it with channel `web`. `createApiKey`, `listApiKeys`, and `revokeApiKey` check only `actor.channel !== "web"`.
- **Plugin defaults:** the api-key plugin sets `enableSessionForAPIKeys` to `false` by default. It rejects `permissions` from client requests with `SERVER_ONLY_PROPERTY`. Its default expiry limits are 1 to 365 days.
- **Key hashing:** no file sets `disableKeyHashing`. No log line in the range prints a key or an auth header.
- **IP hashing:** `hashIp` hashes `IP_HASH_SALT:` plus the first `x-forwarded-for` value with SHA-256. The function does not store the raw IP.
- **Acceptance tests:** `tests/integration/actor.test.ts` calls the test login `POST` handler directly. The test stubs `NODE_ENV` as "production" to check the 404 case.
- **Checks:** the coordinator ran every Verification Check, and each exited 0.

**Inferences:**
- **Escalation scope:** the key escalation needs a server action or page that calls `createApiKey` with `getWebActor()`. Phase 3 has no such caller, but the dashboard in a later phase will add one as the plan describes. I rated it blocking because the defect is in the interface that this phase creates.
- **Admin demotion:** the code promotes a user at sign-up and at each sign-in. It never demotes a user whose email was removed from `ADMIN_EMAILS`. The plan does not ask for demotion.

## Review Result

- Spec Status: PASS
- Quality Status: PASS_WITH_DEBT
- Debt: auth.ts: exported lazy `auth` Proxy lacks a has trap; add Reflect.has trap or remove the Proxy in favor of getAuth() (owner Phase 8); api-key plugin client endpoints (POST /api/auth/api-key/create etc.) bypass the service name rule; block them or set plugin name limits (owner Phase 12); actor.ts loadUser: allow users whose banExpires is in the past (owner Phase 13); auth.ts: remove `as unknown as ApiKeyPlugin` cast after deduping @better-fetch/fetch in the lockfile (owner Phase 13)
- Triage: 2 blocking accepted, 2 plan conflicts ruled and accepted into the fix batch, 1 non-blocking (map growth) raised to blocking as a security risk; 2 non-blocking deferred. Re-review: 1 non-blocking deferred. 0 rejected.

## Final Checkpoint

- Phase base ref: refs/plans/model-library-v1/phase-03/base
- Phase implementation ref: refs/plans/model-library-v1/phase-03/impl
- Plan commit ref: refs/plans/model-library-v1/impl or `pending`
- State checkpoint: temporary commit, or `n/a (untracked)` when plan artifacts
  are excluded

Phase refs retain review evidence after checkpoint consolidation. The plan ref
names the sole commit retained on the branch.

## Coordinator Rulings

- Plan conflict (test login vs next build NODE_ENV): route gated on TEST_AUTH=1 plus localhost BETTER_AUTH_URL; PLAN.md Phase 3 text updated.
- Plan conflict (token bucket vs "31st call within one minute"): sliding window required; PLAN.md interface text updated.
- Rate-limit map growth rated blocking as a memory exhaustion risk.

### Re-review job 10075fe0-0f57-4e27-b985-2014967cf856

```text
# CODE QUALITY REVIEW
- Status: PASS_WITH_DEBT
- Findings:
  - non-blocking, src/server/auth/auth.ts:83: the exported `auth` Proxy still has no `has` trap. No file imports it now, but a later caller that passes it to `toNextJsHandler(auth)` or uses `"x" in auth` will hit the same "auth is not a function" defect. Fix: add `has: (_t, prop) => Reflect.has(getAuth(), prop)` to the Proxy, or replace the Proxy with a documented note that callers must use `getAuth()`.
- Scope checked: src/app/api/auth/[...all]/route.ts, src/app/api/test/login/route.ts, src/server/auth/actor.ts, src/server/auth/rate-limit.ts, src/server/services/api-keys.ts, tests/integration/actor.test.ts, tests/integration/api-keys.test.ts, tests/integration/auth-route.test.ts, tests/unit/rate-limit.test.ts
```

The delta fixes all five items. The only debt is the unused `auth` Proxy, which still has the old defect.

**Facts:**
1. **Auth route:** the route now exports `GET` and `POST` as `(request) => getAuth().handler(request)` and no longer calls `toNextJsHandler`. The new test `tests/integration/auth-route.test.ts` calls both handlers through the route module. `GET /api/auth/get-session` returns 200 with `null`, and `POST /api/auth/sign-out` returns a status below 500.
2. **Key escalation:** `getWebActor` copies the request headers and deletes `authorization` before it calls `actorFromHeaders`. `requireWebActor` now also rejects `actor.apiKeyId !== null`. Either change alone blocks key creation by a key holder.
3. **Test login:** the route returns 404 unless `TEST_AUTH === "1"` and the `BETTER_AUTH_URL` hostname is `localhost` or `127.0.0.1`. An invalid or missing URL returns 404. The route has no `NODE_ENV` check, as the ruling requires. `.env.example` sets `BETTER_AUTH_URL=https://library.example.com`, so the route stays off with those values.
4. **Window:** `checkRateLimit` is now a sliding window that stores call times for each key. The new unit test makes 30 calls at t=0 and a 31st call at t=2s, and the 31st call throws `rate_limited`.
5. **Memory bound:** each call adds at most one key and then deletes the oldest key when the size is above `MAX_KEYS = 10_000`. Per-call work depends only on the bucket `max`, which is at most 120 timestamps. No loop runs over all keys.
- **Checks:** the coordinator ran every Verification Check, and each exited 0. `pnpm test` reported 27 passed tests and `pnpm test:integration` reported 63.

**Inferences:**
- When an attacker floods more than 10000 distinct keys inside one window, the eviction removes the oldest key, so a rate-limited key can start again. The new eviction test shows this. Behind Caddy, the `search_anon` keys are hashed client IPs, so this needs about 10000 source IPs. I do not rate it as a defect, because ruling 5 asks for a hard bound.
