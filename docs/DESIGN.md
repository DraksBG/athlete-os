# AthleteOS — Design System

> This file is the source of truth for design tokens, components, and UI rules. **Read before any UI work** (Phase 5 onward).
> Companion source: `docs/APP_PLAN.md §20–§23`.

---

## 1. Design direction

The UI should feel like **a premium athlete cockpit + AI command center + modern recovery dashboard.**

Avoid:
- generic SaaS cards
- boring admin dashboard layouts
- excessive tables
- confusing or decorative charts
- a medical-device aesthetic
- motivational fluff

Goal: **data-rich but calm.** Every pixel should help the owner answer the daily question.

---

## 2. Visual identity

- **Dark-first.** Light theme is a follow-up, not a launch requirement.
- Glassy but readable — translucency where it adds depth, never where it harms contrast.
- High-contrast cards. Soft gradients. Large rounded corners. Strong spacing.
- Minimal neon accents — used to signal data state, never decoration.
- Smooth transitions (Framer Motion). No bouncy clown physics.
- **Mobile-first.** Layouts collapse to a single column at narrow widths.

Accessibility floor:
- Body text contrast ≥ 4.5:1 against its background.
- Interactive targets ≥ 44 × 44 px on touch.
- Focus rings always visible.

---

## 3. Tailwind design tokens

Add to `apps/web/src/app/globals.css`:

```css
@layer base {
  :root {
    /* Surfaces */
    --background-base: 222 47% 5%;
    --background-surface: 224 35% 9%;
    --background-elevated: 224 32% 13%;
    --background-glass: 224 32% 13% / 0.72;

    /* Text */
    --text-primary: 0 0% 98%;
    --text-secondary: 220 14% 75%;
    --text-muted: 220 10% 52%;

    /* Borders */
    --border-subtle: 220 18% 18%;
    --border-strong: 220 18% 28%;

    /* Brand accents */
    --accent-primary: 165 85% 55%;
    --accent-secondary: 250 90% 68%;
    --accent-tertiary: 198 95% 55%;

    /* Readiness status */
    --status-prime: 165 85% 55%;
    --status-good: 190 90% 55%;
    --status-caution: 42 95% 58%;
    --status-recovery: 25 95% 60%;
    --status-risk: 10 90% 60%;

    /* Radii */
    --radius-card: 1.25rem;
    --radius-pill: 9999px;
  }
}
```

Token usage rules:
- **Never** hard-code hex/rgb in components — always reference `hsl(var(--token))` via Tailwind utilities or `cn()`.
- Status colors map 1:1 to readiness zones (`prime`, `good`, `caution`, `recovery`, `red_flag` → `risk`).
- Semantic variants: `prime`, `good`, `caution`, `recovery`, `risk`. New variants require an ADR (`docs/`).

---

## 4. Typography

- Default font: system stack (`ui-sans-serif`) — no webfont in MVP.
- Headings: **Geist** (or Inter as fallback), tabular numerals for any numeric stat (`font-feature-settings: "tnum"`).
- Stat numbers (HRV, RHR, readiness score): use `text-4xl md:text-5xl font-semibold tabular-nums`.

---

## 5. Layout primitives

| Primitive | Tailwind cheat |
| --- | --- |
| Page container | `mx-auto w-full max-w-screen-lg px-4 md:px-6 lg:px-8` |
| Card | `rounded-[--radius-card] bg-[hsl(var(--background-surface))] border border-[hsl(var(--border-subtle))] p-5 md:p-6` |
| Glass card | swap `bg-` for `bg-[hsl(var(--background-glass))] backdrop-blur-md` |
| Stat block | `flex flex-col gap-1` with stat number on top, label below |
| Section header | `text-sm font-medium uppercase tracking-wide text-[hsl(var(--text-muted))]` |

---

## 6. Navigation

### Mobile bottom nav
```
Today | Trends | Activities | Plan | Coach
```

### Desktop sidebar
```
Today
Trends
Activities
Plan
AI Coach
Import / Sync
Settings
```

Bottom nav is fixed at `bottom-0`, height 64px, safe-area-padded. Active item uses `--accent-primary` for the icon and a 2px top accent bar.

---

## 7. Pages (overview)

| Route | Purpose | Key components |
| --- | --- | --- |
| `/today` | Daily decision | Readiness Orb, Next Best Session, Garmin vs App, Recovery Stack, Quick Check-In, Risk Flags |
| `/trends` | 90-day patterns | HRV/RHR trend, Sleep trend, Load trend, Pace at fixed HR, Body weight trend |
| `/activities` | History + drill-down | Activity list, filters, detail drawer with laps + samples, similar-session compare |
| `/plan` | Weekly cadence | Calendar with accepted recs, deload markers, planned vs completed |
| `/coach` | AI conversation | Ask box, suggested questions, weekly review, model badge, data scope used |
| `/sync` | Worker telemetry | Last sync, sync runs, snapshot counts, failed items, data quality, worker setup |
| `/settings` | Profile + secrets | Profile, goals, AI keys, ingest key, privacy/export/delete |

Full sections per page in `docs/APP_PLAN.md §20.4`.

---

## 8. Signature components

### 8.1 Readiness Orb (`/today` hero)
- Circular gauge, 200–280 px, animated arc fill from 0 → score (Framer Motion, ~600ms ease-out).
- Center: large score number, zone label below, delta vs yesterday in small text.
- Color: `--status-{zone}`.
- Optional secondary ring (thinner, inside) for Garmin's readiness when present.
- Empty state: skeleton circle + "Sync needed" CTA.

### 8.2 Next Best Session card
- Header: session title (e.g. "Easy aerobic run, 45 min").
- Body: duration · target HR zone · target pace · strength prescription (if any).
- Footer: 1-line reason ("Recovery is borderline; keep it conversational"), risk pill (`low`/`medium`/`high`).
- "See alternative" expands a second compact session card.

### 8.3 Garmin vs App comparison
- Two-column row: "Garmin says" / "AthleteOS says".
- Agreement pill: `High` / `Partial` / `Low` (color from accent palette).
- Expand → bullet list of why they differ (specific metric deltas).

### 8.4 Recovery Stack
- 6 small stat tiles in a 3×2 grid (mobile) / 6×1 (desktop): HRV, RHR, Sleep, Stress, Body Battery, Subjective fatigue.
- Each tile: value + 7-day baseline delta + small sparkline.

### 8.5 Fatigue Timeline
- 90-day horizontal calendar strip; each day is a thin bar.
- Bar color from training type / red flag.
- Hover/tap → tooltip with that day's session, sleep, HRV deviation.

### 8.6 Pace at Fixed HR
- Single Recharts line chart: x = date, y = pace (sec/km) at 130 bpm (configurable).
- Annotate notable runs (PRs, illness, travel).
- Empty state: "Need 10+ runs at this HR to plot."

---

## 9. Component rules (mandatory)

Per `docs/APP_PLAN.md §23`:

1. **No chart without loading + empty + error state.** All three are required at component-level, not page-level.
2. **No dashboard card without `dataQuality` support** — every card accepts a `quality?: DataQualityWarning[]` prop and renders the warning chip.
3. **No component parses Garmin raw payload.** Components read canonical types from `packages/schemas/src/canonical/`.
4. **All cards must be reusable.** No one-off styles.
5. **Mobile-first layout.** Verify at 375px before any desktop tweak.
6. **Semantic variants only:** `prime`, `good`, `caution`, `recovery`, `risk`. No arbitrary colors.
7. **No hard-coded arbitrary colors** outside the design tokens.
8. **Accessible contrast** — see §2.
9. **Skeleton loading** for all dashboard data, not spinners.
10. **Optimistic UI** only for non-critical actions (e.g., dismissing a tip), never for ingest/recommendation/check-in writes.

---

## 10. Motion

- Page transition: 120ms fade + 4px y-translate. No slide-from-side.
- Card mount: 200ms fade-in.
- Number transitions: animate over 400–600ms with `easeOut`.
- Disable all animation if `prefers-reduced-motion: reduce`.

---

## 11. shadcn/ui usage

Vendor only what we use, into `apps/web/src/components/ui/`:
- `button`, `card`, `badge`, `dialog`, `drawer`, `tabs`, `tooltip`, `dropdown-menu`, `input`, `label`, `select`, `slider`, `skeleton`, `sonner` (toasts).

Do not vendor everything from shadcn (no speculative abstractions).

---

## 12. Iconography

- `lucide-react` only. No mixed icon sets.
- Default size 20px in nav, 16px inline with text, 24px in stat tiles.
- Icons inherit text color via `currentColor`.

---

## 13. Charts

- Library: **Recharts** for MVP. Visx only if a specific chart can't be built in Recharts (write an ADR first).
- Axis labels in `--text-muted`, gridlines in `--border-subtle` at 40% opacity.
- Tooltip: glass card pattern (§5).
- Always include zero baseline annotation when y-axis is a deviation metric.

---

## 14. Forms

- React Hook Form + Zod resolver (zod schema lives in `packages/schemas` if it's shared, otherwise co-located).
- Inline error below the field, never tooltip-only.
- Submit button: disabled while pending, never "loading…" without a spinner.
- Daily check-in form (`/today` Quick Check-In) must be operable in ≤ 10 seconds — single thumb, no keyboard.

---

## 15. Data quality affordance

The repo-wide rule (`§23.2`): every card surfaces data quality. Pattern:

```tsx
<Card>
  <CardHeader>
    <CardTitle>HRV</CardTitle>
    <DataQualityBadge warnings={hrv.warnings} />
  </CardHeader>
  <CardContent>...</CardContent>
</Card>
```

`DataQualityBadge` lives at `apps/web/src/components/data-quality/badge.tsx` and renders one of `info`/`warning`/`critical` per the `DataQualityWarning` type in `packages/schemas/src/canonical/quality.ts`.

---

## 16. What this design system is not

- **Not** a brand book. We have one user; brand voice can be revisited later.
- **Not** a Storybook. Components are tested via Testing Library + Playwright; visual regression is a Phase 11+ topic.
- **Not** locked. If a token genuinely doesn't fit a need, propose a change in `docs/` and PR it — do NOT silently introduce a new color.

---

