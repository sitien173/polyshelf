# Changelog

All notable changes to Polyshelf are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
