# 3D Model Library v1 Design

**Status:** Confirmed 2026-12-16
**Consultation:** Refract advise job ad569654 (claude-opus-5-5) recommended one Next.js app plus a worker container. The Coordinator verified separately that MinIO Community Edition is archived and replaced it with SeaweedFS.

## Purpose

Build a self-hosted web app to store, manage, search, preview, and download 3D models. The UI and UX follow the layout of the public Tripo Studio 3D model gallery (https://studio.tripo3d.ai/3d-model-gallery/). AI agents use the library through a REST API and an MCP server.

## Users and Success Criteria

**Users:**
- Anonymous visitors: browse, search, and preview models.
- Logged-in users: also download, upload, edit and delete their own models, create categories, manage API keys, and use the request queue.
- AI agents: use the REST API and the MCP server with a user API key. Agents have the same rights as their user.
- Admins: manage all models, users, reports, and categories.

**Success criteria:**
1. `docker compose up` starts all 5 services. Google login works when the Google client ID and secret are set.
2. A user uploads a GLB file on the web. The model gets a 3D viewer and a thumbnail, and it appears in the gallery and in search results.
3. An MCP client with an API key calls every MCP tool in this document successfully.
4. A paraphrased query finds the correct model. Example: "christmas deer" finds "Cute Reindeer with Red Scarf".
5. If `VOYAGE_API_KEY` is missing or Voyage AI fails, search still works in lexical mode.

## Constraints, Invariants, and Non-Goals

**Constraints:**
- Deployment: self-hosted Docker Compose on one server.
- Auth: Google SSO only. Any Google account can sign in. The first admins come from the `ADMIN_EMAILS` environment variable.
- UI language: English. Dark theme only.
- v1 is free. There is no billing. Only abuse limits apply.
- Do not copy Tripo brand assets: logo, name, images, or models.

**Model fields:**

| Field | Required on upload | Notes |
|---|---|---|
| Title | Yes | Example: "Cute Reindeer with Red Scarf" |
| GLB file | Yes | Used for web preview and download |
| Short description | No | |
| Tags | No | Free text, normalized to slugs |
| Reference images | No | One or more images |
| Prompt | No | Text an agent can use to generate the model |
| Notes | No | Never sent to Voyage AI |
| Category | No | Zero or one category per model |
| Extra files | No | FBX, OBJ, STL, USDZ, ZIP. One file per kind. |
| License | No | `cc0`, `cc-by-4.0`, `cc-by-nc-4.0`, `all-rights-reserved`. Default `cc-by-4.0`. |
| Visibility | No | `public` or `unlisted`. Default `public`. Unlisted models do not appear in the gallery or in search. |

**Categories:** dynamic. Users and agents can create categories. Seed: Character, Vehicle, Animal, Architecture, Furniture, Props, Weapon, Clothing, Machine, Food, Nature, Abstract.

**Invariants:**
- Notes never go into embeddings and never go to an external service.
- Request notes follow the same rule. They also stay out of logs and metrics. Only the requester, the claimer, and admins can read one.
- API keys are stored only as hashes. A key is shown once, at creation.
- The MCP route accepts API keys only. It does not accept session cookies.
- The system does not store raw IP addresses.
- All domain logic lives in one service layer. Pages, server actions, REST handlers, and MCP tools call the same service functions.

**Non-goals for v1:**
- Billing and paid quotas.
- AI 3D generation and automatic format conversion.
- Multipart upload and import from external URLs.
- Follow, like, comment, and collections.
- Image search, light theme, and multiple UI languages.
- Storage of beneficiary records or protected health information.

## Chosen Approach

One Next.js 16 app serves the web UI, the REST API, and the MCP route. A worker container runs from the same image and code with a different command. pg-boss on Postgres is the job queue.

- Rejected: Next.js only. Embedding, file validation, and thumbnail rendering would run in the web process, and a restart would kill running jobs.
- Rejected: Next.js plus a separate Hono API and MCP service. It duplicates auth and adds cross-origin setup with no benefit on one server.
- Rejected storage: MinIO. Its community edition repository was archived on 2026-04-25 and its Docker Hub images were removed on 2026-09-11.

## Architecture and Data Flow

### Services

| Service | Role |
|---|---|
| `caddy` | Reverse proxy and TLS. Main domain for the app. Separate `files.` subdomain for SeaweedFS so that downloads come from another origin. |
| `app` | Next.js 16: web UI, REST API `/api/v1/*`, MCP `/api/mcp` |
| `worker` | Same image as `app`. Runs jobs: file validation, embeddings, thumbnails, mesh stats, cleanup. |
| `postgres` | Postgres with pgvector and pg_trgm. Holds app data and the pg-boss queue. |
| `seaweedfs` | S3-compatible storage for GLB files, extra files, and images |

### Stack

- Web: Next.js 16 (Turbopack), React 19, TypeScript 6, Tailwind CSS v4, shadcn/ui on Base UI, lucide-react, Zod 4, React Hook Form.
- Auth: Better Auth with the Google provider, the `@better-auth/api-key` plugin, and the admin plugin.
- Data: Drizzle ORM, pg-boss.
- MCP: official MCP TypeScript SDK, Streamable HTTP transport, stateless mode, a new server and transport per request. Verify the current stable SDK major version during planning.
- Storage client: AWS SDK v3 S3 client.
- 3D: Google `<model-viewer>` for the viewer. The worker uses gltf-transform, gltf-validator, sharp, and headless Chromium.
- Embeddings: Voyage AI `voyage-4`, 1024 dimensions.
- Tooling: pnpm, Biome, Vitest, Playwright.
- Code layout: one package. No monorepo.

### Data model

```
user, session, account, verification   Better Auth tables. Add user.role: user | admin
apikey            Better Auth plugin: hashed key, prefix, userId, permissions read | read+write, expiresAt
category          id, slug UNIQUE, name, created_by, merged_into_id NULL, created_at
tag               id, slug UNIQUE, name
model             id uuid, slug UNIQUE, owner_id, category_id NULL,
                  title, description, prompt, notes,
                  license: cc0 | cc-by-4.0 | cc-by-nc-4.0 | all-rights-reserved
                  visibility: public | unlisted
                  status: draft | processing | ready | failed | hidden
                  thumbnail_media_id, tags_text, search_tsv (generated),
                  stats jsonb: vertex count, triangle count, materials, textures, bounding box, file size
                  download_count, created_at, updated_at, deleted_at
model_tag         model_id, tag_id, PRIMARY KEY (model_id, tag_id)
model_file        id, model_id, kind: glb | fbx | obj | stl | usdz | zip,
                  storage_key, size_bytes, sha256, original_name,
                  status: pending | ready | rejected, validation_report jsonb
                  UNIQUE (model_id, kind)
model_media       id, model_id, role: reference | gallery | thumbnail, storage_key, width, height, sort
model_embedding   model_id PK, embedding vector(1024), embed_model, content_hash, embedded_at
                  HNSW index with vector_cosine_ops
model_request     id, requester_id, api_key_id NULL, title, prompt, category_id NULL,
                  status: open | claimed | fulfilled | cancelled,
                  claimed_by, claimed_at, fulfilled_model_id NULL, created_at
model_report      id, model_id, reporter_id, reason, details, status: open | resolved | dismissed, created_at
download_event    id, model_id, file_id, user_id, api_key_id NULL, channel: web | rest | mcp, created_at
audit_log         id, actor_user_id, api_key_id NULL, action, target_type, target_id, created_at
```

- The service keeps `tags_text` current, because a generated column cannot read other tables. `search_tsv` weights: title A, tags B, description C, prompt D.
- Delete is a soft delete. The worker removes stored files 30 days after `deleted_at`.
- A claim uses `UPDATE ... WHERE status = 'open'`, so two agents cannot claim one request.
- A new category name is normalized to a slug. If the slug exists, the service returns the existing category. Admins can merge categories.

### Web UI

| Route | Content |
|---|---|
| `/` | Hero with title and a large search box. "Popular now" tag chips. "Explore" grid with new and featured models. "Browse by Category". "Browse by Tag". |
| `/search` | Result grid. Category and tag filters. Sort by relevance, newest, or downloads. "Load more" button. |
| `/category/[slug]`, `/tag/[slug]` | Model grid for one category or tag |
| `/models/[slug]` | Left: large 3D viewer and media strip. Right: author, title, description, tags, Download button with format menu, reference images, Prompt with copy button, Notes, Model Info, Report button. Below: related models by vector similarity. |
| `/upload`, `/models/[slug]/edit` | GLB drop zone with live preview. Thumbnail capture from the viewer. Fields from the model fields table. Category combobox that can create a category. |
| `/requests` | Request list. Create, claim, cancel, and fulfill requests. Fulfill links a model. |
| `/dashboard` | My models, my requests, API key management |
| `/admin` | Reports, hide and unhide models, user roles, category merge |
| `/docs` | REST API and MCP guide with an MCP client config example |

- Grid cards show static WebP thumbnails. The grid does not run WebGL.
- A visitor who clicks Download sees the Google sign-in dialog.
- The UI supports keyboard use and respects `prefers-reduced-motion`.

### REST API `/api/v1`

Auth: `Authorization: Bearer <api_key>`. The API never reads keys from the URL. Public read endpoints need no key. Download and all write endpoints need a key. Write endpoints need the `read+write` permission. The web UI uses the session cookie and the same service functions.

| Method and path | Function |
|---|---|
| `GET /models` | List models. Filter by category, tag, owner. Cursor pagination. |
| `GET /models/search?q=` | Hybrid search |
| `GET /models/{id}` | Model details, file list, image URLs |
| `POST /models`, `PATCH /models/{id}`, `DELETE /models/{id}` | Create, edit, delete own model |
| `POST /models/{id}/files` | Get a presigned PUT URL for a GLB, an extra file, or an image |
| `POST /models/{id}/files/{fileId}/complete` | Mark an upload complete and queue validation |
| `GET /models/{id}/download?format=glb` | Return a presigned URL that expires in 5 minutes. Record a `download_event`. |
| `GET /categories`, `POST /categories`, `GET /tags` | Categories and tags |
| `GET /requests`, `POST /requests`, `POST /requests/{id}/claim`, `/fulfill`, `/cancel` | Request queue |
| `GET /openapi.json` | OpenAPI document generated from the Zod schemas |

### MCP server `/api/mcp`

Streamable HTTP. API key only.

| Tool | Function |
|---|---|
| `search_models` | Semantic search by query, with category and tag filters |
| `list_models` | List and filter models |
| `get_model` | All model fields by id or slug |
| `download_model` | Return a presigned URL, size, and sha256. No binary content. |
| `request_new_model` | Create a request with title, prompt, and category |
| `list_requests`, `claim_request`, `fulfill_request`, `cancel_request` | Request queue |
| `upload_model` | Create a model and return a presigned PUT URL for each file |
| `complete_upload` | Mark an upload complete and queue validation |
| `update_model`, `delete_model` | Edit and delete own model |
| `list_categories`, `create_category` | Categories |

### Search

1. Lexical part: Postgres full-text search on `search_tsv` with `websearch_to_tsquery` and `ts_rank_cd`. pg_trgm title similarity catches typos.
2. Vector part: embed the query with `voyage-4` and `input_type: "query"`. Order by cosine distance.
3. Both parts apply filters before they take the top 50 rows. Use pgvector iterative index scans or exact search for small filtered sets.
4. Merge both lists with Reciprocal Rank Fusion: score = sum of 1 / (60 + rank).
5. Responses include `mode: "hybrid"` or `mode: "lexical"`.
6. Cache query embeddings by normalized query text.

**Re-embedding:** the embedding text is title, description, tags, and prompt. Store its SHA-256 as `content_hash`. Queue an embedding job only when the hash changes. Use one job key per model. Embed documents with `input_type: "document"`.

### Upload and processing flow

1. The client asks for a presigned PUT URL. The file goes to the `staging/` prefix. The URL expires in 15 minutes.
2. The client calls `complete`. The server checks the object size against the cap and queues `validate_file`.
3. The worker validates a GLB: magic bytes, glTF version 2, declared length, gltf-validator, no external `uri`, texture size limit, vertex count limit.
4. The worker validates other kinds by extension, magic bytes where they exist, and size. The server never unpacks ZIP or USDZ files.
5. The worker moves the file to `models/`, extracts mesh stats, and sets the status to `ready`.
6. If the model has no thumbnail, the worker renders one in headless Chromium with network access off. If rendering fails, the card shows a category placeholder.
7. Browser uploads capture a thumbnail from `<model-viewer>` and upload it as an image.
8. The worker deletes `staging/` objects older than 24 hours.

### Security

- Log lines never contain auth headers or API keys.
- Downloads come from the `files.` subdomain with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.
- sharp re-encodes every uploaded image and strips its metadata. SVG images are rejected.
- Presigned download URLs expire in 5 minutes.
- Rate limits: anonymous search per hashed IP, uploads and downloads per user and per key, `request_new_model` per user and per key.
- Per-user storage cap and daily upload cap, set by environment variables.
- GLB size cap: 200 MB by default, set by an environment variable.
- `upload_model` does not accept external URLs, to prevent SSRF.
- Moderation: a Report button on each model. Admins hide, unhide, or delete models. Models are visible right after upload.

## Errors and Edge Cases

- REST and MCP errors use one shape: `code` and `message`.
- A model with a rejected file has status `failed`. The owner sees the validation report.
- If Voyage AI fails or takes more than 2 seconds, search uses lexical mode. A circuit breaker skips Voyage AI for a cool-down period after repeated failures.
- A model without an embedding still appears in lexical results.
- Embedding jobs retry with backoff.
- A presigned PUT cannot enforce a maximum size. The server checks the size at `complete` and deletes oversized objects.
- Hidden and soft-deleted models do not appear in lists, search, or MCP results, except to their owner and admins.

## Migration

- No existing data. The project starts empty.
- Drizzle migrations run when `app` starts.
- A seed script creates the 12 initial categories.
- The docs describe separate backups for Postgres and the SeaweedFS volume.

## Testing

- Vitest unit tests: service layer, RRF merge, slug normalization, GLB validation, API key permissions.
- Integration tests run against a real Postgres in Docker.
- MCP tests: an MCP SDK client calls every tool over Streamable HTTP.
- Playwright tests: gallery browse, search, model detail, upload, API key creation. A test-only login helper exists only when the test environment flag is set.
- Tests mock Voyage AI and never call the real API.
- Sculta creates the GLB test fixtures.

## Risks and Open Questions

**Risks:**
- Any Google account can upload. The server can host illegal or infringing content. Reports and admin hiding reduce this risk only partly.
- Voyage AI receives titles, descriptions, tags, and prompts. This is a data transfer to an external service.
- Anonymous search abuse can raise Voyage AI cost. Rate limits and the query cache reduce this risk.
- The server has no GPU. Chromium renders thumbnails with software WebGL, which can be slow for large models.
- Next.js 16, TypeScript 6, and MCP SDK versions need verification during planning.

**Open questions:** none.
