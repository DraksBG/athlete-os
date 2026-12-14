# Analytics Spec (stub)

> Authoritative spec: `APP_PLAN.md §17`.

This file will hold the implementation contract for the analytics engine (`apps/web/src/server/analytics/`):

- HRV / RHR baselines (28-day rolling, robust to missing days).
- Sleep debt (vs. 14-day baseline).
- Acute / chronic load and ratio.
- Weekly volume change, intensity density, hard-day spacing.
- Pace at fixed HR (≥ 10 sample threshold).
- HR drift within a steady-state run.
- Body weight trend + correlation with load and recovery.
- Data quality warnings per `APP_PLAN.md §29`.

**Discipline:** the analytics engine produces *facts* only. It does not write coaching prose. AI does that, downstream of the deterministic recommendation engine.

Tests live at `apps/web/tests/analytics/*.test.ts` with golden fixtures at `apps/web/tests/fixtures/garmin/`.
Coverage target: **90%** (`APP_PLAN.md §24.6`).

This file expands during Phase 6.
