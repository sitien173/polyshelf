# Phase 12: Upload, edit, dashboard, and requests pages

## Goal & Outcome
- Plan Goal: Build the self-hosted 3D model library described in `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md`: Next.js 16 web UI, REST API `/api/v1`, MCP server `/api/mcp`, worker, Postgres with pgvector, SeaweedFS, Caddy, Docker Compose.
- Phase Outcome: A signed-in user uploads and edits models, manages API keys, and works with the request queue in the browser.

## Phase Request
Build `/upload`, `/models/[slug]/edit`, `/dashboard`, and `/requests` as DESIGN.md "Web UI" describes.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/model-library-v1/phase-12/base`
- Prior State: Phases 1 to 11 are complete. Phase 10 built the site shell, browse pages, ModelCard, SignInDialog (optional next prop), safeNext in src/lib/safe-next.ts, and loginAs in the e2e helpers. Phase 11 built /models/[slug] with ModelViewer (src/components/models/model-viewer.tsx, dynamic import of @google/model-viewer), DownloadMenu, PromptBlock, and getModelViewUrl in src/server/services/models.ts. tests/e2e/model-detail.spec.ts ignores console errors for "/upload?" because /upload did not exist yet. Playwright webServer runs migrate, seed:demo, build, worker, and start on port 3100. Run e2e through pnpm test:e2e or with PLAYWRIGHT_BROWSERS_PATH=0, because the host variable points elsewhere. If the phase is too large for your context, finish complete tasks and return NEXT CONTINUE_CONTEXT. Never read .env.
- Design reference: read `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/DESIGN.md` for product context. This prompt and the plan excerpt below win on any detail.
- Interfaces:
- Uses: `createModel`, `updateModel`, `deleteModel`, `createUpload`, `completeUpload`, `listModels` from Phase 4. `ensureCategory`, `listCategories` from Phase 2. `createApiKey`, `listApiKeys`, `revokeApiKey` from Phase 3. Request functions from Phase 7. `ModelViewer` from Phase 11. `loginAs` from Phase 10.
- Creates: `src/components/upload/file-uploader.ts`: `export async function uploadFile(modelId: string, file: File, input: Omit<CreateUploadInput, "filename" | "sizeBytes" | "contentType">, onProgress: (pct: number) => void): Promise<string>` (returns the upload id after `complete`)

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
- Preserve: Forms use React Hook Form with the Phase 4 Zod schemas. Files go straight from the browser to the presigned PUT URL. The browser captures a thumbnail with `model-viewer` `toBlob` and uploads it as an image with role `thumbnail`. A new API key is shown once in a dialog with a copy button. These pages redirect anonymous visitors to `/?signin=1&next=<path>`.
- Preserve every plan-level invariant above.
- Out of Scope: every later phase of the plan, every DESIGN.md non-goal, CI pipelines, cloud deployment.

## Files
Allowed production and test paths:
- Create: `src/app/(site)/upload/page.tsx`, `src/app/(site)/models/[slug]/edit/page.tsx`, `src/app/(site)/dashboard/page.tsx`, `src/app/(site)/requests/page.tsx`, `src/app/(site)/requests/actions.ts`, `src/app/(site)/dashboard/actions.ts`, `src/app/(site)/upload/actions.ts`
- Create: `src/components/upload/model-form.tsx`, `src/components/upload/glb-dropzone.tsx`, `src/components/upload/file-uploader.ts`, `src/components/upload/category-combobox.tsx`, `src/components/upload/tag-input.tsx`, `src/components/upload/image-list.tsx`, `src/components/dashboard/api-keys.tsx`, `src/components/dashboard/my-models.tsx`, `src/components/requests/request-list.tsx`, `src/components/requests/request-form.tsx`
- Create: `tests/e2e/upload.spec.ts`, `tests/e2e/dashboard.spec.ts`, `tests/e2e/requests.spec.ts`

Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-12/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-12/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phase directories, or secrets.
- Never read, print, create, or edit `.env`. Use only `.env.example` and `.env.test` with fake values.
- Dependency changes are allowed only in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` when this phase lists them or a listed task needs a pinned package from the plan.

## Debt to resolve in this phase
Earlier reviews assigned these items to this phase. Fix each one. You may edit the named file even if the Files list omits it.
- From Phase 3: api-key plugin client endpoints (POST /api/auth/api-key/create etc.) bypass the service name rule; block them or set plugin name limits
- From Phase 10: safe-next.ts: run hidesUnsafeText on the normalized result so outputs like "/%2F%2Fevil.com" are rejected (defense in depth; current outputs are same-origin)
- From Phase 10: seed-demo.ts re-run: delete open GLB rows before re-upload and update description/tags/prompt of existing demo models
- From Phase 10: tests/e2e/browse.spec.ts: category filter test proves nothing with 0 Vehicle models; assert every card on /category/animal shows Animal or seed a Vehicle model
- From Phase 10: tag/[slug]/page.tsx: add getTagBySlug service instead of scanning the top 500 tags
- From Phase 10: header.tsx: read the session once per render instead of getWebActor plus getSession
- From Phase 11: prompt-block.tsx: wrap navigator.clipboard.writeText in try/catch and show "Copy failed"
- From Phase 11: download-menu.tsx: when no ready file exists, show a disabled button "No files available"
- From Phase 11: tests/e2e/model-detail.spec.ts: remove the console-error filter for "/upload?" once /upload exists

## Tasks
task-1: Build `/upload` and `/models/[slug]/edit` with `ModelForm`: GLB drop zone with live `ModelViewer` preview and thumbnail capture, title, category combobox that creates a category, tag input, description, prompt, notes, reference images, extra files, license select, visibility select. Show upload progress and the processing status. Show the validation report when a file is rejected.
task-2: Build `/dashboard` with tabs My models (status, visibility, edit, delete), My requests, and API keys (create with name, permission, expiry; show once; list; revoke). Include an MCP client config example that uses the key placeholder `<YOUR_API_KEY>`.
task-3: Build `/requests` with status filter, request form, claim, cancel, and fulfill with a picker of the user's ready models.
task-4: Write the three e2e specs: upload `cube.glb` with a title and see the model reach `ready` on its page; create a key, see it once, revoke it; create, claim, and fulfill a request.

## Done When
- Uploading `tests/fixtures/cube.glb` with only a title produces a `ready` public model visible on `/` within 60 seconds in e2e.
- A new API key appears in full exactly once. After reload, only its prefix shows.
- A revoked key gets 401 from `GET /api/v1/models/{id}/download`.
- A request moves open, claimed, fulfilled through the UI.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm lint && pnpm typecheck`
  - `pnpm e2e:install && docker compose -f compose.test.yaml up -d --wait && pnpm exec playwright test tests/e2e/upload.spec.ts tests/e2e/dashboard.spec.ts tests/e2e/requests.spec.ts`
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
- The full API key never reaches logs or server-rendered HTML after creation.
- File uploads never pass through the Next.js server.
- Form validation messages are readable and linked to fields.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.13/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`; write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-12/`. Leave Coordinator skills, Git commits, and Refract job submission to the Coordinator. Do not run `git commit`, `git reset`, `git stash`, or `git checkout`.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/model-library-v1/phase-12/journal.md`, then return that block and the matching status line from `erp.md`.
