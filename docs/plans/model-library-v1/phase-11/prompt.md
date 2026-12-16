# Phase 11: Model detail page

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: A visitor inspects a model in 3D and a signed-in user downloads it in any available format.

## Phase Request
Build `/models/[slug]` exactly as DESIGN.md "Web UI" describes: 3D viewer, media strip, information panel, Download menu with the sign-in gate, Prompt copy, Notes, Model Info, Report dialog, and related models.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-11/base`
- Prior State: Phases 1 to 10 are complete. Phase 10 built the dark site shell: src/app/(site)/layout.tsx, header with UserMenu and SignInDialog (src/components/site/*, takes optional next prop, safeNext in src/lib/safe-next.ts), ModelCard/ModelGrid/LoadMore/FilterBar in src/components/models and src/components/browse, browse pages /, /search, /category/[slug], /tag/[slug], shadcn components on Base UI in src/components/ui, and tests/e2e/browse.spec.ts with a loginAs helper and a console-error check. Card links use prefetch={false} because /models/[slug] did not exist; you may enable prefetch now if it causes no console errors. Playwright webServer runs migrate, seed:demo, build, worker, and start on port 3100. Run e2e through pnpm test:e2e or with PLAYWRIGHT_BROWSERS_PATH=0, because the host variable points elsewhere. notFound() renders the 404 page with HTTP 200 because loading.tsx streams first; tests check the heading, not the status. Never read .env.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `getModel`, `relatedModels`, `createDownload`, `createReport` from Phases 4, 6, 7. `getWebActor` from Phase 3. `ModelCard`, `ModelGrid`, `SignInDialog`, `loginAs` from Phase 10.
- Creates: `src/app/(site)/models/[slug]/actions.ts`: `export async function downloadAction(modelId: string, format: FileKind): Promise<{ url: string } | { error: AppErrorCode }>`, `export async function reportAction(modelId: string, input: { reason: ReportReason; details?: string }): Promise<{ ok: true } | { error: AppErrorCode }>`
- Creates: `src/components/models/model-viewer.tsx`: `export function ModelViewer(props: { src: string; poster: string | null; alt: string }): JSX.Element`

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
- Preserve: `<model-viewer>` loads only on this page, through a client component with dynamic import. The viewer shows the thumbnail as poster until the GLB loads. Download calls a server action that uses `createDownload` with the web actor. Unlisted models render for anyone with the link. Hidden and deleted models return 404 except to owner and admins.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/app/(site)/models/[slug]/page.tsx`, `src/app/(site)/models/[slug]/actions.ts`
- Create: `src/components/models/model-viewer.tsx`, `src/components/models/media-strip.tsx`, `src/components/models/download-menu.tsx`, `src/components/models/prompt-block.tsx`, `src/components/models/model-info.tsx`, `src/components/models/report-dialog.tsx`, `src/components/models/related-models.tsx`, `src/types/model-viewer.d.ts`
- Create: `tests/e2e/model-detail.spec.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-11/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-11/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Tasks
task-1: Build `ModelViewer` with orbit controls, auto-rotate off when reduced motion is set, neutral environment lighting, and a fullscreen button. Build `MediaStrip` that switches between the 3D view and reference or gallery images.
task-2: Build the info panel: owner, title, description, tag chips linking to `/tag/[slug]`, `DownloadMenu` listing ready formats with sizes, reference images, `PromptBlock` with a copy button, Notes when present, `ModelInfo` with vertices, triangles, materials, textures, file size, formats, license, created date, and a Report button.
task-3: Build `downloadAction` and `reportAction`. Anonymous Download opens `SignInDialog`. Build `RelatedModels` below the main area. Add `generateMetadata` with title and description.
task-4: Write `tests/e2e/model-detail.spec.ts`: anonymous Download opens the sign-in dialog, signed-in Download returns a URL that serves the GLB, Prompt copy works, Report submits.

## Done When
- The reindeer demo page shows title, description, tags, prompt, Model Info with triangle count, and a rendered `model-viewer` element.
- Anonymous Download shows the sign-in dialog and starts no download.
- Signed-in Download of GLB fetches a file whose first 4 bytes are `glTF`.
- A Report submission returns success and creates one `model_report` row.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm lint && pnpm typecheck`
  - `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/model-detail.spec.ts`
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
- `model-viewer` is not in the shared client bundle of other pages.
- Download goes through the server action and records channel `web`.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-11/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-11/journal.md`, then return that block and the matching status line from `erp.md`.
