# Phase 10: UI foundation and browse pages

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: Visitors browse and search the library on a fast, accessible, dark gallery UI.

## Phase Request
Build the design system, site layout, sign-in dialog, and the browse pages `/`, `/search`, `/category/[slug]`, `/tag/[slug]` in the dark gallery style that DESIGN.md "Web UI" describes.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-10/base`
- Prior State: Phases 1 to 6 done. Services in src/server/services/ take db: Db first: categories (ensureCategory, listCategories, getCategoryBySlug, mergeCategories), tags, audit (accepts Db | Tx; Tx exported from src/server/db/client.ts), models (createModel, updateModel, deleteModel, getModel, listModels, setModelHidden), files (createUpload, completeUpload, promoteValidatedFile), downloads (createDownload), search (searchModels, relatedModels, rrfMerge), embeddings, api-keys (uses getDb()). Auth: src/server/auth/{auth.ts getAuth(), actor.ts actorFromHeaders/requireActor/getWebActor, rate-limit.ts checkRateLimit, ip.ts hashIp}. Queue: src/server/queue/{boss.ts enqueue, queueOptions; jobs.ts}. Storage: src/server/storage/s3.ts getStorage. Worker in src/worker/. Integration helpers: tests/integration/helpers/{db.ts setupTestDb, auth.ts createTestUser/createTestApiKey, storage.ts createTestStorage/putToUrl}. Errors: AppError(code, message) in services/errors.ts with httpStatus. Phases 7 to 9 added requests/reports services, REST API under src/app/api/v1 (public GET /api/v1/models and /api/v1/models/search return { items, nextCursor } or { mode, items, nextCursor }), and MCP at /api/mcp. Phase 1 created src/app/layout.tsx (html class dark), src/app/page.tsx placeholder, src/app/globals.css (Tailwind v4 dark tokens; Biome ignores globals.css), components.json (shadcn style base-nova on Base UI; CLI not run yet, no components exist; run `pnpm dlx shadcn@latest add <component>` to add components). seedDemo(db) in src/server/db/seed-demo.ts creates 6 demo models (it uploads fixtures and runs validateUpload inline; thumbnails are not rendered by the seed). Test login: POST /api/test/login with { email, name, role } works when TEST_AUTH=1 and BETTER_AUTH_URL is localhost (.env.test sets both). Playwright: pnpm e2e:install then pnpm test:e2e; webServer builds and runs the standalone server on port 3100 with .env.test values. next/image with presigned S3 URLs needs remotePatterns or unoptimized for the S3_PUBLIC_ENDPOINT host. lucide-react and @base-ui/react are installed.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `listModels`, `searchModels`, `listCategories`, `listTags`, `getCategoryBySlug` from Phases 2, 4, 6. `getWebActor` from Phase 3. `authClient` from `src/lib/auth-client.ts`. `seedDemo` from Phase 6.
- Creates: `src/components/models/model-card.tsx`: `export function ModelCard(props: { model: ModelCard; priority?: boolean }): JSX.Element`
- Creates: `src/components/site/sign-in-dialog.tsx`: `export function SignInDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; reason?: string }): JSX.Element`
- Creates: `tests/e2e/helpers.ts`: `export async function loginAs(page: Page, user: { email: string; name: string; role?: "user" | "admin" }): Promise<void>` (calls `/api/test/login`)

- Design direction: near-black background (`oklch(0.14 0.005 270)`), raised surfaces one step lighter, 1px low-contrast borders, one accent color for primary actions, a geometric sans for UI text, 12 px card radius, 4:3 card thumbnails on a subtle radial studio gradient, hover lifts the card by 2 px and shows a Download pill, 150 to 200 ms ease-out transitions. The hero has a large heading, a wide pill search input, and "Popular now" tag chips. Layout max width 1440 px with a responsive grid of 2 to 6 columns.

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
- Preserve: Server components call services directly. Grid cards show static thumbnails, never WebGL. Respect `prefers-reduced-motion`. Do not copy the Tripo logo, name, or images. English UI only. Use shadcn/ui components on Base UI and lucide-react icons.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/app/(site)/layout.tsx`, `src/app/(site)/page.tsx`, `src/app/(site)/search/page.tsx`, `src/app/(site)/category/[slug]/page.tsx`, `src/app/(site)/tag/[slug]/page.tsx`, `src/app/(site)/loading.tsx`, `src/app/(site)/not-found.tsx`
- Create: `src/components/site/header.tsx`, `src/components/site/footer.tsx`, `src/components/site/sign-in-dialog.tsx`, `src/components/site/user-menu.tsx`, `src/components/site/search-box.tsx`, `src/components/models/model-card.tsx`, `src/components/models/model-grid.tsx`, `src/components/models/load-more.tsx`, `src/components/models/filter-bar.tsx`, `src/components/browse/category-section.tsx`, `src/components/browse/tag-cloud.tsx`
- Create: `src/components/ui/` (shadcn components added by the CLI)
- Modify: `src/app/layout.tsx`, `src/app/globals.css`
- Delete: `src/app/page.tsx` (replaced by `src/app/(site)/page.tsx`)
- Create: `tests/e2e/browse.spec.ts`, `tests/e2e/helpers.ts`
- Modify: `playwright.config.ts` (global setup runs migrations, `seedCategories`, and `seedDemo` on the test database, and starts the worker beside the app)

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-10/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-10/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 1: package.json start script: copy public/ beside .next/static
- From Phase 6: seed-demo.ts reads tests/fixtures, which .dockerignore excludes; move the demo GLBs to src/server/db/demo-assets/ so db:seed:demo works in the container
- From Phase 6: seed-demo.ts idempotency: skip a demo model only when it has a ready GLB; otherwise re-upload and re-validate
- From Phase 6: seed-demo.ts reindeer text: use the user example verbatim except the brand phrase. Description "A cute reindeer figurine wearing a cozy red scarf with a golden bell, standing on a snowy base with pinecones and holly. Warm Christmas character with detailed fur texture." Tags: creatures & animals, rendering_realistic, reindeer, christmas, cuteanimal. Prompt "A small brown reindeer with large antlers wearing a thick red knitted scarf with a gold bell attached, standing on a snowy ground decorated with pine branches and pinecones."

## Tasks
task-1: Set design tokens in `globals.css` with Tailwind v4 `@theme`. Build the header with logo text "Model Library", search box, "Upload" button, and sign-in or user menu. Build the sign-in dialog with one "Continue with Google" button. The header opens the dialog when the URL has `signin=1` and returns to the `next` path after sign-in. Build the footer.
task-2: Build `ModelCard`, `ModelGrid`, `LoadMore`, `FilterBar`, `CategorySection`, `TagCloud`. Use `next/image` with presigned thumbnail URLs and a category placeholder when no thumbnail exists. `LoadMore` fetches the next page from `GET /api/v1/models` or `GET /api/v1/models/search` with the cursor.
task-3: Build `/` (hero, Popular now chips, Explore grid of newest and featured, Browse by Category, Browse by Tag), `/search` (query, category and tag filters, sort, mode badge hidden from users but present as `data-mode`), `/category/[slug]`, `/tag/[slug]`.
task-4: Write `tests/e2e/browse.spec.ts`: home renders seeded demo models, search for "reindeer" shows the reindeer card, category page filters, keyboard focus is visible on cards.

## Done When
- `/` shows the hero, at least 1 Popular now chip, the Explore grid with demo models, and all 12 seeded categories.
- `/search?q=reindeer` shows "Cute Reindeer with Red Scarf".
- `/category/vehicle` shows only Vehicle models.
- An anonymous visitor sees "Sign in" in the header.
- Playwright records no console errors on these pages.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm lint && pnpm typecheck`
  - `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/browse.spec.ts`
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

## Reviewer Checklist (the reviewer will inspect these)
- No live 3D viewer in grids.
- Interactive elements have accessible names and visible focus.
- No Tripo brand asset or name in UI text.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-10/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-10/journal.md`, then return that block and the matching status line from `erp.md`.
