# Phase 9: Web UI for kits, collections, requests, and search

## Goal & Outcome
- Plan Goal: Add kits, collections, owner MCP tools, request notes and reference images, better Postgres search, and observability to Polyshelf, as `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md` describes.
- Phase Outcome: Every new capability works in the web UI with the same rules as REST and MCP.
- Phase Request: Build the web UI from DESIGN.md "API surface": kit pages (view, create, edit, order members, download), collection pages (view, create, edit), a "Save to collection" control on model pages, image upload and a note field on the request form, request images and the note on request views, and model, kit, and collection sections with highlighted snippets on the search page.

## Context & Architecture
- Code root: `/home/ngosi/projects/tripo3d` | Records root: `/home/ngosi/projects/tripo3d` | Branch: `main` | Base: `refs/plans/kits-collections-observability/phase-09/base`
- Read first: `/home/ngosi/projects/tripo3d/AGENTS.md`, `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/DESIGN.md`, and the "Outcome & Scope" and "Shared Conventions" sections of `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/PLAN.md`.
- Architecture rule: the web UI, the REST API (`/api/v1`), and the MCP server (`/api/mcp`) are thin adapters. Each builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Business rules, permission checks, and validation live in the service.
- Stack: Next.js 16.5.2 standalone, React 19, TypeScript 6, Drizzle 0.45.4 with Postgres 18 and pgvector, pg-boss 12.42.1, SeaweedFS S3, Better Auth 1.7.30, `@modelcontextprotocol/server` 2.5.0, Zod 4, Vitest 5, Playwright 1.66, Biome 2, pnpm 11.
- Prior State: Phases 1 to 8 are done. Services exist for everything this phase shows: kits in `src/server/services/kits.ts` (`createKit`, `updateKit`, `deleteKit`, `getKit`, `listKits`, `addKitModels`, `removeKitModels`, `reorderKitModels`, `getKitDownload`, `searchKits`), collections in `src/server/services/collections.ts` (`createCollection`, `updateCollection`, `deleteCollection`, `getCollection`, `listMyCollections`, `listCollectionsForModel`, `addCollectionModels`, `removeCollectionModels`, `searchCollections`), request notes and reference images in the request services (Phase 3, viewer-aware `requestView`, `updateRequest` returns `{ request, uploads }`, `complete_request_upload` flow), and search with `snippet` and `highlights: [start, end][]` in `searchModels`, `searchKits`, and `searchCollections`. Mutating kit services take a trailing `deps: { enqueue }`; pass `{ enqueue }` from `@/server/queue/boss`. `getKitDownload` returns `ready` with a presigned `url`, `building`, or `failed`.
- Code Context: 
  - Read the existing pages and server actions first and copy their structure: `src/app/(site)/requests/page.tsx` and `actions.ts`, `src/app/(site)/models/[slug]/page.tsx`, `src/app/(site)/search/page.tsx`, `src/app/(site)/dashboard/page.tsx`. Build the actor the way those actions do. Pass every permission decision to the service.
  - UI components live in `src/components/ui/` (badge, button, dialog, dropdown-menu, input, select, skeleton) on Base UI 1.9.0, with lucide-react icons. Use only these and native HTML. Add no dependency. AGENTS.md gotcha: Base UI menus need `DropdownMenuLabel` inside `DropdownMenuGroup`, or the menu throws error #31 at runtime.
  - Member order: use "Move up" and "Move down" buttons with `aria-label`s that name the model, not drag and drop, so keyboards work and no library is needed.
  - `highlighted-text.tsx`: split the plain `snippet` by the `[start, end)` ranges and render React text nodes and `<mark>` elements. Never `dangerouslySetInnerHTML`.
  - Kit download: the button calls a server action that returns the service result. On `building`, show "Preparing ZIP" and poll again after the `Retry-After` time or 5 seconds. On `ready`, navigate to the presigned `url`. On `failed`, show the reason.
  - Request images: follow the Phase 3 upload flow that `src/components/requests/request-form.tsx` and the MCP tools use: create or update the request with image metadata, PUT each file to the returned presigned URL, then complete the upload. Read the request services and `src/server/mcp/tools/requests.ts` for the exact sequence. The note shows only where `requestView` returns it.
  - E2E: sign in with `loginAs` from `tests/e2e/helpers.ts`. The e2e webServer runs the worker. A kit ZIP build starts 30 seconds after the last change (`BUILD_DELAY_SECONDS` in kits.ts), so the kit download test needs `test.setTimeout(180_000)` and a poll with `expect.poll` or `toPass`, not a fixed sleep. Use the demo seed models (`pnpm db:seed:demo`) or upload fixtures in the style of `tests/e2e/upload.spec.ts`. Request image tests need a small image fixture; use one that exists in `tests/` or generate the bytes in the test.
  - Run e2e with the test containers up. If a stale migration state in the test containers breaks the webServer, report it; do not recreate containers yourself.
  - Load the `emil-design-eng` design rules only where they match the existing layout. Keep the existing visual style.
- Interfaces:
- Uses: kit, collection, request, and search services from Phases 3 to 8.

## Invariants & Boundaries
- Preserve: Pages and server actions call services only. Snippets render as text with `<mark>` elements built from ranges. No `dangerouslySetInnerHTML`. Follow the existing shadcn/ui and Base UI components and page layouts.
- Preserve every plan-wide invariant in PLAN.md "Outcome & Scope". In short: adapters contain no SQL. Model notes and request notes never go to embeddings, logs, metrics, or external services. API keys only from `Authorization: Bearer`, stored as hashes. IP addresses only as salted hashes. No auth headers, cookies, keys, or notes in logs. Tests never call Voyage AI, Google, or Telegram. The server never unpacks ZIP or USDZ uploads.
- Out of Scope: later phases of PLAN.md, the production server, GitHub settings, git commits, pushes, and branch changes. The Coordinator commits.
- Secrets: never read, print, create, or edit `.env` or any file that holds real secrets. Only `.env.example` and `.env.test` are in scope, and only where the file list names them.
- Dependencies: add a dependency only where the file list names it. Pin the exact latest stable version that `pnpm view <pkg> version` shows. Never change a major version of an existing dependency.


## Files
Allowed production and test paths:
- Create: `src/app/(site)/kits/page.tsx`, `src/app/(site)/kits/new/page.tsx`, `src/app/(site)/kits/[slug]/page.tsx`, `src/app/(site)/kits/[slug]/edit/page.tsx`, `src/app/(site)/kits/actions.ts`
- Create: `src/app/(site)/collections/page.tsx`, `src/app/(site)/collections/[id]/page.tsx`, `src/app/(site)/collections/actions.ts`
- Create: `src/components/kits/kit-card.tsx`, `src/components/kits/kit-form.tsx`, `src/components/kits/kit-members.tsx`, `src/components/kits/kit-download.tsx`, `src/components/collections/collection-card.tsx`, `src/components/collections/collection-form.tsx`, `src/components/collections/save-to-collection.tsx`, `src/components/search/highlighted-text.tsx`
- Modify: `src/app/(site)/models/[slug]/page.tsx`, `src/app/(site)/search/page.tsx`, `src/app/(site)/requests/page.tsx`, `src/app/(site)/requests/actions.ts`, `src/components/requests/request-form.tsx`, `src/components/requests/request-list.tsx`, `src/components/site/header.tsx`, `src/components/site/user-menu.tsx`, `src/app/(site)/dashboard/page.tsx`
- Create: `tests/e2e/kits.spec.ts`, `tests/e2e/collections.spec.ts`; Modify: `tests/e2e/requests.spec.ts`, `tests/e2e/browse.spec.ts`


Worker-owned phase records:
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-09/notes.md` (append `## Task <M>` blocks)
- `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-09/journal.md` (append `# EXTERNAL RESPONSE` under `## Implementation Response`)

Read-only / Forbidden:
- Do not edit `PLAN.md`, `DESIGN.md`, `.handover.md`, `prompt.md`, other phases, unnamed dependencies, or secrets.

## Tasks
- task-1: Write failing e2e tests: create a kit from 2 models, reorder, wait for the ZIP, and download it. Save a model to a new private collection and confirm another user cannot open it. Create a request with an image and a note, and confirm another user sees the image but not the note. Search `dron` and see a highlighted snippet.
- task-2: Build the kit pages and components.
- task-3: Build the collection pages, components, and the "Save to collection" control.
- task-4: Update the request form and list, the search page sections, and the header and user menu links.
- Use TDD for each task: write the failing test first, record RED, implement, record GREEN.

## Done When
- The 4 e2e flows in task 1 pass.
- `rg -n "dangerouslySetInnerHTML" src` prints nothing new.
- Existing e2e tests pass.
- Integration and e2e tests need the test containers: `docker compose -f compose.test.yaml up -d --wait`. They are running now.
- Run from `/home/ngosi/projects/tripo3d`, once each:
  - `pnpm exec playwright test tests/e2e/kits.spec.ts tests/e2e/collections.spec.ts tests/e2e/requests.spec.ts tests/e2e/browse.spec.ts`
  - `pnpm lint`
  - `pnpm typecheck`
- For final verification, run only the commands listed above. The Coordinator runs the other phase `Verification Checks`: the full unit, integration, and e2e suites.

## Reviewer Checklist (the reviewer checks these)
- Server actions check the actor through services, not in the page.
- Keyboard and screen reader labels on new controls.

## Rules
Read and follow these bundled contracts:
- Contract: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/worker-contract.md`
- Response: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/erp.md`
- Notes: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/notes-template.md`
- Journal: `/home/ngosi/.claude/plugins/cache/refract/refract/4.1.15/shared/journal-template.md`

Role boundary: You are the phase implementer, not Coordinator. Edit code only in `/home/ngosi/projects/tripo3d`. Write phase records only under `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-09/`. Leave Coordinator skills, git commits, and Refract job submission to the Coordinator.
Write code comments in short, plain sentences. A comment says why the code does something. Match the existing code style. Use Biome formatting.

## Response Format
Append the complete `# EXTERNAL RESPONSE` block to `/home/ngosi/projects/tripo3d/docs/plans/kits-collections-observability/phase-09/journal.md`, then return that block and the matching status line from `erp.md`.
