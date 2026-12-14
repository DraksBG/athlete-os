# AI Recommendation Spec (stub)

> Authoritative spec: `APP_PLAN.md §18` (deterministic) and `§19` (AI layer).

## Two layers, in this order

1. **Deterministic recommendation engine** (`apps/web/src/server/recommendation/`) decides:
   - readiness score (`APP_PLAN.md §17.4`)
   - readiness zone (`APP_PLAN.md §17.5`)
   - recommendation type (`APP_PLAN.md §18.2`)
   - hard blockers (`APP_PLAN.md §18.3`)
   - allowed/blocked intensities
   - confidence + reasons

2. **AI orchestrator** (`apps/web/src/server/ai/`) explains and personalizes the deterministic output. AI:
   - **must** return Zod-validated structured output (`APP_PLAN.md §19.5`).
   - **must** include the safety preamble in every prompt (`APP_PLAN.md §19.6`).
   - **must not** invent metrics, override blockers, or diagnose.

## Provider routing

Per `APP_PLAN.md §19.4`:

| Task | Primary | Fallback |
| --- | --- | --- |
| Daily recommendation | GPT-5.5 | Claude Sonnet 4.6 |
| Weekly deep review | GPT-5.5 Pro / high effort | Claude Opus 4.7 |
| Second opinion | Claude Opus 4.7 | GPT-5.5 |
| Long history analysis | Gemini 3.1 Pro | GPT-5.5 |
| Quick insight | Gemini Flash / GPT mini / Claude Haiku | any low-cost |
| Coach chat | GPT-5.5 | Claude Sonnet 4.6 |


## Failure modes

- AI output fails Zod → reject + retry once with a tighter prompt → if still invalid, surface "AI explanation unavailable" and keep the deterministic recommendation.
- AI provider down → fall back to next provider in the route. If both down, deterministic only.
- AI never blocks the page render — the deterministic recommendation must render with or without AI.

This file expands during Phase 8.
