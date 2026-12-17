## Summary

<!-- What does this change do, and why? -->

Closes #

## Changes

-

## Checklist

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, and `pnpm test:e2e` pass.
- [ ] Tests cover the change.
- [ ] Business rules are in `src/server/services/`, and the web UI, REST API, and MCP tools stay the same.
- [ ] The change keeps the invariants in `AGENTS.md`. If it changes what data the app collects or shares, `/privacy` is updated too.
- [ ] `CHANGELOG.md` has a line under `## [Unreleased]`, or the change is not visible to users or operators.
- [ ] A new migration is committed in `drizzle/`, or the change needs none.
- [ ] No secrets, API keys, or personal data are in the diff or the description.

## How to test

<!-- Steps a reviewer can follow to see the change work. -->
