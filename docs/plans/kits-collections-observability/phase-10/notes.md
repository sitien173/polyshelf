<!-- refract-shared-version: 4.1.15 -->

# Phase 10 Decision Notes

<!-- Created by the worker per worker-contract.md. Append one `## Task <M>` block per task. -->

## Task <M>

### Decisions made
- none

### Spec deviations
- none

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED -> GREEN:
  - RED: `<exact command>` -> `<exact behavioral assertion failure; not ImportError/SyntaxError>`
  - GREEN: `<exact command>` -> `<exact pass/skip counts>`
- Root cause (bugfix only): <reproduction and root-cause evidence, or `none`>

## Resumed implementation batch

The initial code, tests, and documentation were carried over from failed job `937968d0-54d7-4980-a03a-c8ed2c8eb060`. Its separate RED log was not available. No RED result is claimed for this batch.

## Task 1

### Decisions made
- Kept integration coverage for admin authorization, retry audit, unavailable panels, and safe Loki fields.
- Updated the Loki fixture to match numeric Pino timestamps and levels.

### Spec deviations
- The carried-over behavioral RED evidence is unavailable.

### Tradeoffs accepted
- none

### Assumptions
- The carried-over implementation is the starting state.

### Follow-ups for human
- Review the missing RED evidence as process debt.

### Test evidence
- RED: unavailable from the earlier job.
- GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/system-status.test.ts` -> 1 file, 5 tests passed.
- Root cause: Pino emits numeric levels, but the carried-over Loki query filtered text levels.

## Task 2

### Decisions made
- Query numeric Loki error levels and render numeric Pino timestamps and levels.
- Kept the admin service, audit action, status panels, and internal service URLs.

### Spec deviations
- The carried-over behavioral RED evidence is unavailable.

### Tradeoffs accepted
- none

### Assumptions
- Loki and Prometheus use the existing Compose network.

### Follow-ups for human
- none

### Test evidence
- RED: unavailable from the earlier job.
- GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright test tests/e2e/admin.spec.ts` -> 6 passed.
- GREEN: `PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec vitest run --project integration tests/integration/system-status.test.ts` -> 5 passed.
- Root cause: the original text-level filter did not match the Pino JSON format.

## Task 3

### Decisions made
- Formatted the README table and removed the obsolete MCP tool count.
- Reviewed the carried-over documentation against the plan decisions and invariants.

### Spec deviations
- The carried-over RED log is unavailable.

### Tradeoffs accepted
- none

### Assumptions
- none

### Follow-ups for human
- none

### Test evidence
- RED: prior job reported a README formatting failure; its separate log is unavailable.
- GREEN: `pnpm lint` -> 286 files checked, no fixes.
- GREEN: `pnpm typecheck` -> passed.
- Root cause: README table formatting did not match Biome.
