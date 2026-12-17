# Changelog

All notable changes to Polyshelf are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Kits: an owner groups up to 50 of their own models and shares one ZIP download. The worker builds the ZIP 30 s after the last change.
- Collections: a user saves any visible model to a private, unlisted, or public list.
- Search for kits and public collections in the web UI, the REST API, and the MCP server.
- Better search: partial words, accent-insensitive matching, typo tolerance, plain-text snippets, and highlight ranges.
- Request notes and up to 5 reference images for a model request. Only the requester, the claimer, and admins read the note.
- Owner MCP tools and REST routes to list own models, check upload status, delete files and media, set the thumbnail, manage kits and collections, and edit open requests.
- Structured logs with request IDs, `/api/health`, `/api/ready`, and Prometheus metrics for the app and the worker.
- Prometheus, Loki, Grafana Alloy, and Grafana in Docker Compose, with 5 alert rules to Telegram.
- A **Status** tab on `/admin` with queue depth, failed jobs with a retry button, storage use, recent errors from Loki, and Voyage usage from Prometheus.
- `LOKI_URL` and `PROMETHEUS_URL` settings for the app.

### Changed

- Search uses the `polyshelf_simple` text configuration, which ignores accents.
- `GET /api/v1/models/search` and the `search_models` tool return `snippet` and `highlights`.
- `request_new_model` accepts a `note` and `images`.
- `AGENTS.md` and the v1 design document list the new invariants.

## [0.1.0] - 2026-12-17

First release.

### Added

- Web UI to browse, search, preview, and download 3D models, with categories, tags, and a GLB viewer.
- Google sign-in with Better Auth. Admins come from `ADMIN_EMAILS`.
- API keys with `read` or `read+write` permission. The server stores only a hash and a prefix.
- REST API at `/api/v1` with an OpenAPI document.
- MCP server at `/api/mcp` over Streamable HTTP, with tools to search, read, download, upload, edit, and delete models, and to manage model requests.
- Hybrid search: keyword search plus Voyage AI embeddings. Search uses keywords only when no Voyage key is set.
- Uploads through presigned URLs to SeaweedFS. The worker validates GLB files, renders thumbnails, and computes embeddings.
- Model requests that users can claim and fulfill, reports, and admin moderation.
- Per-user storage caps, daily upload limits, rate limits with hashed IP addresses, and an audit log.
- Docker Compose deployment with Postgres, SeaweedFS, the app, the worker, and Caddy, plus a backup script.
- Polyshelf logo, Privacy Policy, and Terms of Service pages.
- `pnpm db:seed:showcase` to seed models from a `demo.json` manifest.
- GitHub Actions CI with lint, typecheck, unit, integration, and e2e tests, and an SSH deploy of `main` after the tests pass.
- `AGENTS.md`, `CONTRIBUTING.md`, issue forms, and a pull request template.

### Changed

- Renamed the app from Model Library to Polyshelf.
- The Privacy Policy now describes how the app uses Google user data.
- `pnpm typecheck` runs `next typegen` first, so it works in a fresh checkout.

### Fixed

- The runtime image no longer tries to reinstall `node_modules` at start.
- The account menu no longer throws Base UI error #31 after sign-in.
- The worker accepts valid GLB files that have more than 100 validator infos.
- Sessions no longer store the client IP address.

[Unreleased]: https://github.com/sitien173/polyshelf/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/sitien173/polyshelf/releases/tag/v0.1.0
