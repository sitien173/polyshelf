# Phase 13: Admin, docs page, production deployment, and README

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: An operator deploys the full stack with `docker compose up -d` and manages it, and an agent developer connects an MCP client from the docs.

## Phase Request
Build `/admin` and `/docs`, finish the production Compose and Caddy setup with migrations and seed on start, and write the README with setup, Google OAuth configuration, MCP client setup, and backup steps.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-13/base`
- Prior State: Phases 1 to 12 are complete. Site pages exist: browse (Phase 10), /models/[slug] (Phase 11), /upload, /models/[slug]/edit, /dashboard, /requests (Phase 12). Server actions follow the ActionResult pattern in src/app/(site)/upload/actions.ts. src/app/api/auth/[...all]/route.ts returns 404 for /api/auth/api-key paths. compose.yaml, compose.test.yaml, Dockerfile, and Caddyfile exist from Phase 1. .env.example and .env.test hold fake values only; edit .env.example with fake placeholder values only. Never read, print, create, or edit .env. Run e2e through pnpm test:e2e or with PLAYWRIGHT_BROWSERS_PATH=0, because the host variable points elsewhere. This phase has many debt items: if your context runs low, finish complete items and return NEXT CONTINUE_CONTEXT.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `listReports`, `resolveReport` from Phase 7. `setModelHidden`, `mergeCategories`, `listCategories` from Phases 2 and 4. `buildOpenApi` from Phase 8. `loginAs` from Phase 10.
- Creates: `src/server/services/users.ts`: `export async function listUsers(db: Db, actor: Actor, query: { q?: string; cursor?: string }): Promise<Page<UserRow>>`, `export async function setUserRole(db: Db, actor: Actor, userId: string, role: "user" | "admin"): Promise<void>` (admin only, an admin cannot demote themselves)
- Creates: `scripts/start-app.sh`: runs `runMigrations`, `seedCategories`, then `node server.js`.

### Plan-level scope, invariants, pinned versions, and shared conventions
## Outcome & Scope

Build the self-hosted 3D model library that DESIGN.md describes: a Next.js 16 app with web UI, REST API `/api/v1`, and MCP server `/api/mcp`, plus a worker container, Postgres with pgvector, SeaweedFS, and Caddy in Docker Compose.

**Preserved invariants for every phase:**
- Notes never go into embeddings and never go to Voyage AI or another external service.
- API keys are stored only as hashes and are shown once. Keys are read only from `Authorization: Bearer`. The MCP route never accepts session cookies.
- The system never stores raw IP addresses. Rate limits use a salted SHA-256 hash of the IP.
- All domain logic lives in `src/server/services/`. Pages, server actions, REST handlers, and MCP tools call these functions and contain no SQL.
- Tests never call the real Voyage AI API or Google OAuth.
- Workers never read, print, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` with fake values are in scope.
- No Tripo brand assets: no logo, name, images, or models.

**Pinned versions (verified on npm and Docker Hub on 2026-12-16):** `next` 16.5.2, `react` and `react-dom` 19.3.1, `typescript` 6.0.3 (not 7.x), `tailwindcss` 4.3.5, `better-auth` and `@better-auth/api-key` 1.7.30, `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `pg` 8.23.1, `pg-boss` 12.42.1, `@modelcontextprotocol/server` 2.5.0, `@google/model-viewer` 4.4.0, `@gltf-transform/core` 4.5.1, `gltf-validator` 2.0.0-dev.3.10, `sharp` 0.35.6, `@aws-sdk/client-s3` 3.1191.0, `zod` 4.6.7, `react-hook-form` 7.93.0, `@base-ui/react` 1.9.0, `lucide-react` 1.93.0, `@biomejs/biome` 2.6.11, `vitest` 5.1.2, `@playwright/test` and `playwright-core` 1.66.0. Images: `pgvector/pgvector:pg18`, `chrislusf/seaweedfs:4.58`, `caddy:2`, `node:24-bookworm-slim`. A worker may use a newer patch version. A worker must not change a major version.

**Out of scope:** every DESIGN.md non-goal. Also out of scope: CI pipelines, cloud deployment, and email sending.

**Plan rulings on DESIGN.md details:**
- `model_media` gets a `status` column (`pending | ready | rejected`) so that image uploads follow the same validation flow as files.
- "Featured" on the home page means public ready models with the highest `download_count`. "Popular now" chips are the 8 tags with the most public ready models.
- Voyage AI is called with `fetch` on `POST https://api.voyageai.com/v1/embeddings`. No Voyage SDK.
- The worker runs TypeScript through `tsx`.

## Shared Conventions

- Path alias `@/*` maps to `src/*`.
- Playwright browsers live inside `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`), because the host sets `PLAYWRIGHT_BROWSERS_PATH` to a system browser directory. `pnpm e2e:install` installs Chromium. `test:e2e` and `test:integration` set `PLAYWRIGHT_BROWSERS_PATH=0`.
- `pnpm test` runs the Vitest project `unit` (`tests/unit/**/*.test.ts`). `pnpm test:integration` runs the Vitest project `integration` (`tests/integration/**/*.test.ts`) against `compose.test.yaml` services. `pnpm test:e2e` runs Playwright (`tests/e2e/**/*.spec.ts`).
- `compose.test.yaml` exposes Postgres on host port 55432 and the SeaweedFS S3 API on host port 58333. `.env.test` holds matching fake values and is committed.
- Every service function takes `db: Db` as its first argument so that integration tests can pass a test database.
- Every service error is an `AppError` with a code from `AppErrorCode`.



## Invariants & Boundaries
- Preserve: Admin pages require `role = "admin"` and return 404 otherwise. The README never contains real secrets. The SeaweedFS S3 endpoint is public only through the `files.` domain in Caddy. Postgres and the SeaweedFS admin ports are not published on the host in `compose.yaml`.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/app/(site)/admin/page.tsx`, `src/app/(site)/admin/actions.ts`, `src/components/admin/reports-table.tsx`, `src/components/admin/users-table.tsx`, `src/components/admin/category-merge.tsx`, `src/app/(site)/docs/page.tsx`
- Create: `src/server/services/users.ts`, `scripts/start-app.sh`, `scripts/backup.sh`, `README.md`
- Modify: `compose.yaml`, `Caddyfile`, `Dockerfile`, `.env.example`
- Create: `tests/integration/users.test.ts`, `tests/e2e/admin.spec.ts`, `tests/e2e/docs.spec.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-13/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-13/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 1: compose.yaml: use ${VAR:?} for S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, POSTGRES_PASSWORD
- From Phase 1: compose.yaml: escape S3 credentials in s3.json heredoc or document allowed characters
- From Phase 1: Dockerfile: run runtime stage as non-root user
- From Phase 1: .gitignore: ignore .env.* except .env.example and .env.test
- From Phase 2: categories.ts mergeCategories: lock both rows with for("update") in id order to prevent merge cycles
- From Phase 2: Dockerfile runtime stage: COPY drizzle ./drizzle so migrations run in the container
- From Phase 3: actor.ts loadUser: allow users whose banExpires is in the past
- From Phase 3: auth.ts: remove `as unknown as ApiKeyPlugin` cast after deduping @better-fetch/fetch in the lockfile
- From Phase 7: reports.ts resolveReport: run read (FOR UPDATE), model action, report update, and audit in one transaction (let Phase 4 helpers accept Tx)
- From Phase 7: reports.ts: write audit action report.hide / report.delete / report.dismiss instead of report.resolve
- From Phase 9: mcp/tools/requests.ts cancel_request description: "Cancel a request that you made." (claimers cannot cancel); remove dead !actor check at line 35
- From Phase 9: tests/integration/mcp.test.ts cookie-only test: use a real session cookie from the test login route and assert 401
- From Phase 9: list_requests MCP tool takes mine as the strings "true"/"false"; accept a boolean for agents
- From Phase 9: REST routes import schemas from @/server/services/schemas; remove the re-export block in openapi.ts
- From Phase 12: model-form.tsx line 297: in create mode a retry after an upload error skips updateModelAction, so field edits made before the retry are lost. Call updateModelAction with current values when created.current is set
- From Phase 12: user-menu.tsx links to /my-models, which does not exist. Point it to /dashboard

## Tasks
task-1: Write `users.ts` test-first. Build `/admin` with tabs Reports (resolve hide, delete, dismiss), Models (hide and unhide by slug), Users (search, set role), Categories (merge).
task-2: Build `/docs` with REST overview, auth header usage, a link to `/api/v1/openapi.json`, the MCP endpoint URL, the tool list with one line each, and a client config example for Streamable HTTP with `Authorization: Bearer <YOUR_API_KEY>`.
task-3: Finish `compose.yaml` and `Caddyfile`: `app` runs `scripts/start-app.sh`, `worker` runs `pnpm worker`, health checks and `depends_on` conditions, `files.` domain proxies to SeaweedFS S3, upload body size allows the GLB cap, `x-forwarded-for` is set, and the `files.` domain adds `X-Content-Type-Options: nosniff`. Write `scripts/backup.sh` with `pg_dump` and a SeaweedFS volume archive.
task-4: Write `README.md`: requirements, `.env` setup from `.env.example`, Google OAuth client setup with the redirect URI `<BETTER_AUTH_URL>/api/auth/callback/google`, `docker compose up -d`, first admin through `ADMIN_EMAILS`, demo seed command, MCP client setup, backup and restore, and the data transfer note that Voyage AI receives titles, descriptions, tags, and prompts. Write the admin and docs e2e specs.

## Done When
- A non-admin gets 404 on `/admin`. An admin resolves a report with "hide" and the model disappears from `/`.
- `/docs` shows the MCP endpoint and all 15 tool names.
- `docker compose --env-file .env.example config --quiet` exits 0 and the config publishes only Caddy ports 80 and 443 on the host.
- `docker build -t model-library:check .` exits 0.
- The README lists every variable in `.env.example`.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/users.test.ts`
  - `pnpm e2e:install && pnpm exec playwright test tests/e2e/admin.spec.ts tests/e2e/docs.spec.ts`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`:
  - `pnpm install --frozen-lockfile`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `docker compose -f compose.test.yaml up -d --wait`
  - `pnpm test:integration`
  - `pnpm build`
  - `docker compose --env-file .env.example config --quiet`
  - `pnpm e2e:install`
  - `pnpm test:e2e`
  - `docker build -t model-library:check .`

## Reviewer Checklist (the reviewer will inspect these)
- No real secret in any committed file.
- Admin actions all write `audit_log`.
- The README explains the moderation and external data transfer risks from DESIGN.md.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-13/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-13/journal.md`, then return that block and the matching status line from `erp.md`.
