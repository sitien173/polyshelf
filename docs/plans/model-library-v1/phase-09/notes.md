<!-- refract-shared-version: 4.1.13 -->

# Phase 9 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task 1

### Decisions made
- `server.ts` exports `createMcpServer`, `McpCtx`, and `DefineTool`. `DefineTool` registers one tool and turns each thrown error into `isError: true` with JSON text `{code, message}`. Unknown errors give code `internal` with a fixed message.
- `route.ts` uses `apiRoute({ auth: "read", channel: "mcp" })`. This gives `allowSession: false`, HTTP 401 through `errorResponse`, and a new server and transport per request (`sessionIdGenerator: undefined`).
- Phase 8 debt, handler.ts: `apiRoute` now wraps `req.json()` so that only its parse failure throws `AppError(invalid_input)`. The `SyntaxError` branch is removed from `errorResponse`. No REST route file changed.
- Phase 8 debt, openapi.ts: the 8 REST input schemas moved to `src/server/services/schemas.ts`. `openapi.ts` re-exports them so that the REST routes keep their imports.
- SDK API verified with `npx ctx7@latest docs /modelcontextprotocol/typescript-sdk` and with the installed `.d.mts` files. `registerTool` takes a Zod object as `inputSchema`. Invalid arguments return `isError: true` from the SDK.

### Spec deviations
- The code for tasks 1 and 2 was written before the MCP tests. The tests came after the code in the same session. No behavioral RED run exists for the MCP tests. Only the debt tests have a behavioral RED.

### Tradeoffs accepted
- The 8 moved schemas are re-exported from `openapi.ts` because the REST route files are outside the allowed paths.
- `req.json` is replaced on the request instance inside `apiRoute`. This avoids edits in 8 route files.

### Assumptions
- A tool result is one text block with JSON. No `structuredContent` or `outputSchema` is set.

### Follow-ups for human
- Point the REST routes at `@/server/services/schemas` and delete the re-export block in `openapi.ts`.

### Test evidence
- RED -> GREEN:
  - RED: `pnpm vitest run --project integration tests/integration/mcp.test.ts` -> `expected 400 to be 500` (SyntaxError from `JSON.parse` mapped to `invalid_input`) and `searchQuery: expected {...} to have property "searchQuery"`. Result: 2 failed, 1 passed.
  - GREEN: `pnpm vitest run --project integration tests/integration/mcp.test.ts tests/integration/rest-errors.test.ts tests/integration/rest-models.test.ts tests/integration/rest-requests.test.ts` -> 4 files passed, 53 tests passed. Final file run: 16 passed.
- Root cause (bugfix only): `errorResponse` mapped every `SyntaxError` to `invalid_input`, so a `SyntaxError` from any code was reported as a client error.

## Task 2

### Decisions made
- Four tool modules: `models.ts` (search_models, list_models, get_model, download_model), `requests.ts` (request_new_model, list_requests, claim_request, fulfill_request, cancel_request), `uploads.ts` (upload_model, complete_upload, update_model, delete_model), `categories.ts` (list_categories, create_category).
- Tools reuse `searchQuery`, `listModelsQuery`, `downloadQuery`, `createRequestInput`, `listRequestsQuery`, `fulfillRequestInput`, `createModelInput`, `createUploadInput`, `updateModelInput`, `createCategoryInput`.
- `search_models` replaces the comma string `tags` of the REST schema with an array of strings. The REST schema uses a transform that does not suit a tool input.
- `update_model` input is `{ model, changes }` because `updateModelInput` has a refinement and cannot be extended.
- `upload_model` deletes the new model if a `createUpload` call fails, so no empty draft remains.
- Permission checks stay in the services (`assertCanWrite`). A read key gets code `forbidden` from there.
- `@modelcontextprotocol/server` 2.5.0 added as dependency and `@modelcontextprotocol/client` 2.5.0 as devDependency, both with exact pins.

### Spec deviations
- Same as Task 1: the tests were written after the code. No behavioral RED run.

### Tradeoffs accepted
- `upload_model` cleanup uses `deleteModel`, a soft delete. The purge job removes the row later.

### Assumptions
- `list_requests` keeps the REST `mine` value as the string `"true"` or `"false"` to reuse `listRequestsQuery`.

### Follow-ups for human
- `getModel` still returns a soft-deleted model to its owner (`loadVisibleModel` allows `canManage`). This is existing Phase 2 behavior. The REST `GET /models/{id}` has the same result. Decide whether an owner may see a deleted model.

### Test evidence
- RED -> GREEN:
  - RED: none recorded (see Spec deviations).
  - GREEN: `pnpm vitest run --project integration tests/integration/mcp.test.ts` -> 1 file passed, 16 tests passed. Covers: 401 for no key, bad key, cookie only, GET and DELETE; exactly 15 tool names; no URL input property; read key `search_models` and `download_model` succeed; `download_model` writes one `download_event` with channel `mcp`; `upload_model` with a read key returns `isError` and code `forbidden`; request queue; categories; update, list, delete; stranger gets `forbidden`.
- Root cause (bugfix only): none

## Task 3

### Decisions made
- The test mocks `@/server/queue/boss` `enqueue`, reads the `validate-upload` payload from the mock, and calls `validateUpload` inline with the test database and storage.
- The test uses `tests/fixtures/cube.glb`.

### Spec deviations
- Same as Task 1: no behavioral RED run.

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: none recorded (see Spec deviations).
  - GREEN: `docker compose -f compose.test.yaml up -d --wait && pnpm vitest run --project integration tests/integration/mcp.test.ts` -> 1 file passed, 16 tests passed. The flow test: `upload_model` returns a `draft` model and 1 upload, PUT returns ok, `complete_upload` returns `{status: "processing"}`, `validateUpload` runs inline, `get_model` returns status `ready` with a `glb` file. A second test shows that a rejected file entry leaves no model in `list_models`.
- Root cause (bugfix only): none

## Final checks
- `pnpm biome check --write .` -> no remaining errors. `pnpm tsc --noEmit` -> no errors. These are extra local checks. The Coordinator runs the full `lint`, `typecheck`, `test`, `test:integration`, and `build`.
