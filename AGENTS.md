# AGENTS.md

Polyshelf is a self-hosted 3D model library: a Next.js web UI, a REST API at `/api/v1`, an MCP server at `/api/mcp`, and a pg-boss worker that validates uploads, renders thumbnails, and computes embeddings. For architecture, the data model, and the reasons behind each choice, read [docs/plans/model-library-v1/DESIGN.md](docs/plans/model-library-v1/DESIGN.md).

## Architecture rule

The web UI, the REST API, and the MCP tools are thin adapters. Each one builds an `Actor` (`src/server/services/types.ts`) and calls the same function in `src/server/services/`. Put business rules, permission checks, and validation in the service, so all three channels behave the same. Add a capability to the service first, then expose it in each channel that needs it.

## Invariants

These are security and privacy guarantees. The privacy policy at `/privacy` promises them to users, so a change to one needs a policy change too.

- Model notes stay in the database. Embeddings use only the title, description, tags, and prompt.
- Request notes never go to embeddings, logs, metrics, or external services. Only the requester, the claimer, and admins can read one.
- A private collection is visible only to its owner and to admins. Unlisted collections need the link. Search returns only public collections.
- Search snippets are plain text. The API returns `highlights` as character ranges, and the web UI never renders HTML from the database.
- API keys are stored as a hash and a short prefix. The MCP route and the REST API read a key only from the `Authorization: Bearer` header. The MCP route accepts no session cookie.
- IP addresses are stored only as salted SHA-256 hashes. Better Auth runs with `disableIpTracking`.
- Log lines contain no auth headers, cookies, API keys, or notes.
- The admin status page shows only the `time`, `level`, `msg`, `route`, and `requestId` fields of a Loki log line. It never shows a raw line.
- Tests use the fake values in `.env.test` and mock Voyage AI and Google. Keep the real `.env` out of tests and out of any prompt.
- The server never unpacks ZIP or USDZ uploads.

## Checks

Integration and e2e tests need the test containers first: `docker compose -f compose.test.yaml up -d --wait`. Then run the scripts in `package.json`. A change is done when `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, and `pnpm test:e2e` all pass. CI in `.github/workflows/ci.yml` runs the same set.

## Gotchas

- Integration tests that render thumbnails need `PLAYWRIGHT_BROWSERS_PATH=0` on a host with a different Chromium build.
- A kit ZIP build starts 30 s after the last change to the kit or to a member. A download returns status `building` until then.
- The app reads Loki and Prometheus through `LOKI_URL` and `PROMETHEUS_URL`. A missing or unreachable source shows "unavailable" on its `/admin` Status panel.
- `pnpm typecheck` runs `next typegen` first. Without it, a fresh checkout has no `next-env.d.ts`, and image imports fail to type.
- gltf-validator runs with `maxIssues: 0`. A limit counts infos too, and a truncated report drops the `info` block with the vertex count.
- Base UI menus need `DropdownMenuLabel` inside `DropdownMenuGroup`. Otherwise the menu throws Base UI error #31 at runtime, and typecheck does not catch it.
- The runtime image sets `pnpm_config_verify_deps_before_run=false`. Without it, `pnpm` tries to reinstall `node_modules` in the container and the app does not start.
- Presigned S3 URLs are signed for the public files host. A proxy in front of SeaweedFS must keep the `Host` header.

## Shipping

- A push to `main` deploys to production after CI passes. Use a pull request for work that is not ready to ship.
- The deploy runs `/usr/local/sbin/polyshelf-deploy` on the server, a copy of `scripts/deploy.sh`. After a change to `scripts/deploy.sh`, install it on the server again. "Continuous deployment" in `README.md` has the steps.
- Migrations run when the app container starts (`scripts/start-app.sh`). Generate them with `pnpm db:generate` and commit the files in `drizzle/`.
- `docs/demo/` holds large demo binaries that git ignores, except `demo.json`. Stage files by name.

## Writing

Write docs, UI text, and code comments in short, plain sentences, one statement each. A comment says why the code does something.
