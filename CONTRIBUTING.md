# Contributing to Polyshelf

Thank you for your help. This file explains how to propose a change.

## Before you start

- For a bug, open an issue with the bug form. For a new feature, open an issue with the feature form first, so we can agree on the approach before you write code.
- Read [AGENTS.md](AGENTS.md). It lists the architecture rule, the security and privacy invariants, and known gotchas. These apply to people and coding agents alike.

## Set up

Follow "Development" in [README.md](README.md). You need Node.js 24, pnpm 11, and Docker.

## Make a change

1. Create a branch from `main`.
2. Make the change. Put business rules in `src/server/services/`, so the web UI, the REST API, and the MCP tools stay the same.
3. Add or update tests for the change.
4. Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for a change that users or operators can see.
5. Run all checks. Start the test containers first:

   ```sh
   docker compose -f compose.test.yaml up -d --wait
   pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration && pnpm test:e2e
   ```

6. Open a pull request into `main` and fill in the template.

A merge into `main` deploys to production after CI passes. Keep each pull request ready to ship.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(worker): accept GLB files with many validator infos`. Common types are `feat`, `fix`, `docs`, `ci`, `build`, `chore`, and `refactor`.

## Writing style

Write docs, UI text, and code comments in short, plain sentences. A comment says why the code does something. Biome formats the code. Run `pnpm format` to apply it.

## Security

Do not report a security problem in a public issue. Send it by email to tienngodev@gmail.com. Never put API keys, `.env` values, or personal data in an issue, a pull request, or a log you share.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
