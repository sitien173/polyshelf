# Kits, Collections, Owner Tools, and Observability Design

**Status:** Confirmed 2026-12-17
**Consultation:** Refract `advise` job a8b29d42 (claude-opus-5-5). Its data model, ZIP, metrics-port, and risk advice is adopted below.

## Purpose

Polyshelf v1 stores single models. Owners now need to publish groups of their own models as one downloadable kit, and any user needs to save models from any owner into lists. Agents that use the MCP server need tools to manage everything an owner has. Search must find kits and public collections, and it must match better: accents, partial words, small typos, and highlighted snippets. Requesters need to attach reference images and a private note to a model request. The operator needs logs, metrics, dashboards, and alerts to run production with confidence.

Refactor only where these features touch existing code. A separate cleanup or performance pass is out of scope.

## Users and Success Criteria

- **Owner:** creates a kit from their own models, orders the members, and shares the kit page. Visitors download the whole kit as one ZIP.
- **Signed-in user:** saves any visible model to a public, unlisted, or private collection, and shares the collection link.
- **Agent with an API key:** lists the owner's models in every status, checks upload status, deletes files and media, sets the thumbnail, manages kits and collections, and edits its own open requests.
- **Requester:** adds up to 5 reference images and a private note to a request.
- **Searcher:** finds models, kits, and public collections with a partial word, a word without its accents, or a word with a small typo, and sees why each result matched.
- **Operator:** sees request rates, errors, latency, queue state, job results, and Voyage AI usage in Grafana. Searches logs. Gets Telegram alerts. Retries failed jobs from `/admin`.

Success criteria:

1. Each new capability works the same in the web UI, the REST API, and the MCP server.
2. The request note is never returned to a viewer other than the requester, the claimer, or an admin, in any channel. Tests prove this for each channel.
3. A kit download never serves a ZIP that holds a member that is now hidden, deleted, or changed.
4. Metrics are not reachable from the public internet.
5. Grafana is reachable at `https://grafana-polyshelf.miseops.site` only by Google accounts in `ADMIN_EMAILS`.
6. All 5 alert rules can fire to Telegram.
7. A search for `cafe` finds `Café`, a search for `dron` finds `Drone`, and a search for `quadcoptor` finds `Quadcopter Drone`. Results for kits and public collections appear in all 3 channels. Private and unlisted collections never appear in search.
8. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, and `pnpm test:e2e` pass, and CI deploys the result.

## Constraints, Invariants, and Non-Goals

**Invariants, kept from v1:**

- The web UI, the REST API, and the MCP tools are thin adapters over `src/server/services/`. Each one passes an `Actor`.
- Model notes and request notes never go into embeddings, logs, metrics, or any external service.
- API keys are read only from the `Authorization: Bearer` header and stored only as hashes. The MCP route accepts no session cookie.
- IP addresses are stored only as salted hashes.
- Log lines contain no auth headers, cookies, API keys, or notes.
- Tests never call Voyage AI, Google, or Telegram.
- The server never unpacks uploaded ZIP or USDZ files.

**New invariants:**

- A kit contains only models that the kit owner owns. Postgres enforces this with a composite foreign key.
- One SQL visibility rule decides what a viewer sees in model lists, kits, and collections.
- The metrics listeners are reachable only on the internal Docker network.

**Non-goals:**

- Kits that contain other users' models, and kit-level licenses.
- Collection downloads.
- OpenTelemetry tracing.
- An error tracker such as Sentry or GlitchTip.
- Separate refactoring or performance work.
- Language-specific stemming. Search keeps the `simple` configuration, so it works the same for every language.
- Full-text search over model requests.
- API key management through MCP.

## Chosen Approach

One plan. Observability comes first, so that each new feature is measured from its first day. Then request changes, owner tools, kits, collections, search for kits and collections with better matching, and finally the web UI and the admin status page.

- Rejected: features first, observability last. New features would ship without metrics or alerts.
- Rejected: two separate plans. Shared files, such as the schema, the MCP server, and `compose.yaml`, would create merge work between plans.

## Architecture and Data Flow

### Data model

- `kit`: `id`, `slug` (unique), `owner_id`, `title`, `description`, `cover_model_id` (nullable, the cover is that member's thumbnail), `visibility` (`model_visibility`), `zip_status`, `zip_key`, `zip_hash`, `zip_size_bytes`, `zip_sha256`, `created_at`, `updated_at`, `deleted_at`. Partial index on `(visibility, created_at)` where `deleted_at` is null.
- `kit_model`: `kit_id`, `model_id`, `owner_id`, `position`. Primary key `(kit_id, model_id)`. Deferrable unique `(kit_id, position)`. Index on `model_id`. `model` gains unique `(id, owner_id)`, and `kit_model` has a foreign key `(model_id, owner_id)` to it.
- `collection`: `id`, `owner_id`, `name`, `description`, `visibility` (new enum `collection_visibility`: public, unlisted, private), `created_at`, `updated_at`. Delete is permanent.
- `collection_item`: primary key `(collection_id, model_id)`, `added_at`, index on `model_id`.
- `request_media`: `id`, `request_id` (cascade), `storage_key`, `width`, `height`, `size_bytes`, `status` (`upload_status`), `sort`. At most 5 rows for each request, enforced with the advisory-lock pattern in `src/server/services/files.ts`.
- `model_request.note`: `text not null default ''`.
- `kit.member_text`, `kit.search_tsv`, and `collection.search_tsv`: see Search.
- `kit_download_event`: `id`, `kit_id`, `user_id`, `api_key_id`, `channel`, `created_at`.

**Visibility rule:** one predicate builder in the services. Another viewer sees a model only when it is `ready`, `public`, and not deleted. The owner and admins see more, as in v1. Collection and kit rows stay when a model is hidden, so that an unhide restores them. A hard purge cascades.

**Request views:** `requestView` takes the viewer. It returns `note` only to the requester, the claimer, and admins. Reference images are visible to everyone who can see the request.

### Kit ZIP

1. Kit services, `updateModel`, `setModelHidden`, `deleteModel`, and `promoteValidatedFile` enqueue `build-kit-zip` for each affected kit. The job has one queued instance for each kit and starts after 30 s, so a burst of edits causes one build. The worker runs one build at a time.
2. The build hash is SHA-256 over a format version, the kit title, and each member in order: model id, file sha256 values, license, and title.
3. The worker streams each ready file from S3 into a ZIP and streams the ZIP back to S3 with a multipart upload. Storage gains `getStream` and `putStream`. The ZIP also holds `LICENSES.txt` and `manifest.json`.
4. The ZIP key is `kits/{kitId}/{hash}.zip`. An old key is deleted 1 hour after a new build.
5. Limits: 50 members, and `MAX_KIT_ZIP_BYTES` of 2 GiB, checked from `size_bytes` before the build.
6. A download returns a presigned URL only when `zip_hash` equals the current hash. Otherwise it returns status `building`. REST answers HTTP 202 with `Retry-After`.

### API surface

MCP tools, in snake_case `verb_noun` form, with the existing error shape, shared Zod schemas, keyset cursors (default 24, maximum 60), and presigned objects with `expiresAt`:

- Models and uploads: `list_my_models` (status filter, paged), `get_upload_status`, `delete_file`, `delete_media`, `set_thumbnail`. Deleting the last ready GLB sets the model to `draft`.
- Kits: `create_kit`, `update_kit`, `delete_kit`, `get_kit`, `list_kits`, `add_kit_models`, `remove_kit_models`, `reorder_kit_models` (full list, rejects a set mismatch), `download_kit`.
- Collections: `create_collection`, `update_collection`, `delete_collection`, `get_collection`, `list_my_collections`, `add_collection_models`, `remove_collection_models`.
- Requests: `request_new_model` gains `note` and `images` and returns presigned upload URLs. `complete_request_upload` finishes an image upload. `update_request` edits title, prompt, note, and images of the caller's own open request.

Read keys can call `list_*`, `get_*`, `get_upload_status`, and `download_kit`. Every other new tool needs `read+write`. Each new write tool gets a rate-limit bucket.

REST adds `/kits`, `/kits/{id}`, `/kits/{id}/models` (POST, DELETE, PUT for order), `/kits/{id}/download`, `/collections`, `/collections/{id}`, `/collections/{id}/models`, `/me/models`, `PATCH /requests/{id}`, `/requests/{id}/images`, `DELETE /models/{id}/files/{fileId}`, `DELETE /models/{id}/media/{mediaId}`, and `PUT /models/{id}/thumbnail`. The OpenAPI document covers each one.

The web UI adds kit pages (view, create, edit, order), collection pages, a "Save to collection" button on model pages, image upload and a note field on the request form, and a status page in `/admin`.

### Search

- **Text configuration:** a migration enables the `unaccent` extension and creates the text search configuration `polyshelf_simple`, a copy of `simple` that maps words through `unaccent`. A configuration given as a constant keeps `to_tsvector` immutable, so generated columns can use it. `model.search_tsv` is rebuilt with `polyshelf_simple` and the same weights.
- **Kits:** `kit.member_text` holds the titles of the members in order. The kit services keep it current, as `model.tags_text` is kept today. `kit.search_tsv` is a generated column: title weight A, member titles weight B, description weight C. GIN index.
- **Collections:** `collection.search_tsv` is a generated column: name weight A, description weight C. GIN index. Search returns only public collections.
- **Query:** the service parses the input in TypeScript. It keeps `websearch_to_tsquery` behaviour for quoted phrases and `-` exclusions, and adds `:*` prefix matching to the last word. Words go to Postgres only as bound parameters.
- **Typo tolerance:** `pg_trgm` `word_similarity` on the unaccented title, `tags_text`, and description, with GIN trigram indexes. It adds results that the tsquery misses. Ranking puts tsquery matches first by `ts_rank_cd`, then trigram matches by similarity.
- **Snippets:** `ts_headline` runs only on the rows of the current page. The API returns `snippet` as plain text and `highlights` as character ranges. The web UI wraps the ranges in `<mark>` elements and never renders HTML from the database.
- **Hybrid:** Voyage AI vectors stay for models only. Kits and collections use Postgres search only.
- **Surface:** `search_models` and `GET /models/search` gain `snippet` and `highlights`. New MCP tools `search_kits` and `search_collections`, and REST `GET /kits/search` and `GET /collections/search`, with the same paging. The web search page shows sections for models, kits, and collections.

### Observability

- **Logs:** pino writes JSON to stdout, with no transports. It redacts `authorization`, `cookie`, key fields, `notes`, and `note`. `apiRoute` and the MCP route set a request ID with `AsyncLocalStorage` and return it as `X-Request-Id`. `instrumentation.ts` logs page errors through `onRequestError`. The worker uses one child logger for each job.
- **Health:** `/api/health` returns 200 with no dependency checks, and the compose healthcheck uses it. `/api/ready` checks Postgres, the S3 bucket, and pg-boss, with a 2 s timeout for each, and returns only booleans.
- **Metrics:** prom-client, with the registry kept on `globalThis`. The app listens on port 9464, started from `instrumentation.ts`, and the worker listens on port 9465. Compose publishes neither port, and no proxy routes them. The metrics are:
  - an HTTP histogram labeled by route template,
  - an MCP tool counter,
  - job duration and outcome for each queue,
  - queue depth, collected in the worker,
  - Voyage call count, latency, and circuit state.
- **Stack in `compose.yaml`:** Prometheus (15 days retention, about 512 MB), Loki (about 768 MB), Grafana Alloy reading Docker logs through a read-only docker-socket-proxy (about 256 MB), and Grafana (about 384 MB). Grafana binds to the Tailscale address in `compose.override.yaml` on the server, and NPMplus proxies `grafana-polyshelf.miseops.site` to it.
- **Grafana access:** Google OAuth with a separate OAuth client. The role mapping allows only `ADMIN_EMAILS`, with strict role checks and no default Viewer access.
- **Alerts to Telegram:**
  1. A scrape target is down, or `/api/ready` fails for 2 minutes.
  2. The 5xx ratio is above 5% for 5 minutes.
  3. The oldest queued job is older than 15 minutes.
  4. A job fails for good in any queue.
  5. Host disk has less than 15% free.
- **Admin status page:** queue depth and failed jobs from pg-boss, with a retry button that writes the audit log. Storage use from `SUM(size_bytes)`. Recent errors from the Loki API and Voyage usage from the Prometheus API, both on the internal network.

## Errors and Edge Cases

- Adding another user's model to a kit fails with a clear error. Postgres also rejects it.
- Adding a model that is already in a kit or collection is a no-op.
- A kit over 50 members or over 2 GiB fails with a clear error. The ZIP status becomes `failed` with a reason.
- `download_kit` while a build runs returns `building`. REST returns HTTP 202.
- `reorder_kit_models` with a different member set fails and changes nothing.
- `update_request` on a claimed, fulfilled, or cancelled request, or on another user's request, fails and changes nothing.
- A sixth request image fails before any upload URL is issued.
- `delete_file` on the last ready GLB sets the model to `draft`.
- If Loki or Prometheus is down, the admin status page shows "unavailable" for its panels and the app keeps working.
- If Telegram is down, alerts stay pending in Grafana. The app is not affected.
- An empty search or a search with only symbols returns an empty page, not an error.
- A search input of 200 characters or more fails validation, as in v1.
- A short query of 1 or 2 characters skips trigram matching, because trigrams need 3 characters.

## Migration

- One Drizzle migration adds the new tables, enum, columns, and constraints. A second migration for search enables `unaccent`, creates `polyshelf_simple`, rebuilds `model.search_tsv`, and adds the kit and collection search columns and the trigram indexes. `model` gains unique `(id, owner_id)`, which every existing row satisfies. `model_request.note` defaults to an empty string.
- The app runs migrations when it starts, as in v1.
- Server steps done once by the operator: add the Grafana, Google OAuth, and Telegram values to `/opt/polyshelf/.env`, add the Grafana port to `compose.override.yaml`, and add the NPMplus proxy host.
- Update `/privacy` for request notes, request images, and server logs.
- Update the v1 DESIGN.md invariant list, AGENTS.md, README.md, and CHANGELOG.md.

## Testing

- Unit tests for the query parser: phrases, exclusions, prefix on the last word, symbols, and empty input.
- Integration tests for search: accents, prefix, typo, kit member titles, public-only collections, snippet ranges, and ranking order.
- Unit tests for the visibility predicate, the kit hash, request view note filtering, log redaction, and the metrics registry.
- Integration tests for each new service: the kit owner rule, ordering, ZIP build with a small fixture and a stale-hash check, collection visibility, request images and the 5-image cap, the note rules for each viewer, `update_request` rules, and `delete_file` on the last GLB.
- MCP and REST tests for each new tool and endpoint, including read-key denial for writes and note privacy in both channels.
- E2E tests for creating a kit and downloading it, saving to a collection, creating a request with an image and a note, and the admin status page.
- Tests mock Voyage AI and Telegram. The observability stack is checked with `docker compose config` and a scrape smoke test, not in the unit suite.

## Risks and Open Questions

**Risks, in order:**

1. A note leak through a channel that skips the viewer check. Each channel gets a test.
2. Visibility drift across read paths. The shared predicate and the hash check on downloads reduce this risk.
3. Search speed. Trigram matching over descriptions can be slow as the library grows. GIN indexes and the 3-character minimum reduce this risk. The search latency metric shows when it grows.
4. CPU and disk pressure on 2 vCPU from ZIP builds, thumbnail rendering, and Postgres. Builds run one at a time.
5. A wrong Grafana role mapping could give any Google user access. A test login with a non-admin account checks this before the domain goes live.
6. In-memory rate limits reset on each deploy. This is accepted, as in v1.

**If scope must shrink, cut in this order:** the admin status page error and Voyage panels, then eager ZIP rebuilds in favour of builds on download, then Loki and Alloy, then collections.

**Open questions:** none.
