# Design Tokens & Typography

Source of truth: `mobile/src/theme/tokens.ts` and `mobile/src/theme/ThemeContext.tsx`.

---

## 1. Color Palettes

| Token | Light | Dark | Usage |
| :--- | :--- | :--- | :--- |
| `background` | `#FFFFFF` | `#0B0C10` | Primary screen canvas, minimal `TopBar`, `Sidebar` drawer. |
| `surface` | `#F4F4F5` | `#18181B` | Flat cards, Bento tiles, list containers, segmented tracks, `Input` fill, Sidebar active row. |
| `card` | `#FFFFFF` | `#18181B` | Bordered status/metadata cards, modal surfaces, active segmented buttons, inner pills on `surface` cards. |
| `grouped` | `#F4F4F5` | `#0B0C10` | Legacy grouped canvas — avoid in new screens; use `background`. |
| `text` | `#111113` | `#F4F4F5` | Primary headings, titles, active tab labels, monochrome active chips. |
| `textSecondary` | `#6B6B73` | `#A1A1AA` | Subtitles, metadata, inactive tab labels, form field labels. |
| `textTertiary` | `#9A9AA2` | `#71717A` | Uppercase section `blockLabel`, timestamps, placeholders, chevrons, disabled dots. |
| `separator` | `#E4E4E7` | `#27272A` | Hairline dividers (`StyleSheet.hairlineWidth`), bordered card strokes, input borders, disabled switch track. |
| `accent` | `#2563EB` | `#60A5FA` | Primary `Button`, active `Switch` track, chart primary series, `POST` badge, `"Done"` sheet action. |
| `onAccent` | `#FFFFFF` | `#0B0C10` | Foreground text/spinner on `accent` backgrounds. |
| `success` | `#059669` | `#34D399` | Healthy/active status dots, one-time secret key border, `GET` badge, success toasts. |
| `warning` | `#D97706` | `#FBBF24` | Degraded/rate-limited/cooldown status, failover indicators. |
| `danger` | `#DC2626` | `#F87171` | Destructive buttons/pills (`Delete`, `Sign Out`), error callouts, error chart series. |

### Extended Semantic Values Currently Used Inline
Until consolidated into `tokens.ts`, keep these exact values consistent across screens:
- **Summary Chip Background (`pillBg`):** `#EFEFF1` (light) / `#222227` (dark).
- **Quota Bar Fill (`fillBg`):** `#FDE047` (light) / `rgba(250, 204, 21, 0.24)` (dark); switches to `colors.danger` when ratio `> 0.85`.
- **Modal Backdrop:** `rgba(0, 0, 0, 0.45)` (modals/sheets); `rgba(0, 0, 0, 0.36)` (sidebar drawer max opacity).
- **Brand Logo Red:** `#FF3A3B` (used only in logo assets, never as UI chrome).

> **Dark-Mode Contrast Rule:** Never hardcode `#FFFFFF` text on `colors.danger` (`#F87171` in dark mode has ~3.1:1 contrast). Use dark foreground (`#0B0C10`) or a subtle surface pill with `colors.danger` text (as used in `deletePill`).

---

## 2. Typography Scale

Loaded via `@expo-google-fonts/inter` in `mobile/src/app/_layout.tsx`:
- `fonts.regular` (`Inter_400Regular`)
- `fonts.medium` (`Inter_500Medium`)
- `fonts.semiBold` (`Inter_600SemiBold`)
- `fonts.bold` (`Inter_700Bold`)
- Monospace: `"monospace"` for API keys, model patterns, request IDs, and code blocks.

### Standard Text Roles

| Role | Font Family | Size / Line Height | Letter Spacing | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Hero KPI** | `fonts.regular` | `64 / 72` | `-2.5` | Dashboard primary success-rate figure. |
| **List Hero Title** | `fonts.semiBold` | `30 / 36` | `-0.8` | Top-level screens (`Dashboard` greeting, `Applications`, `Providers`, `Models`, `Logs`, `Routing`, `Settings`, `API Docs`). |
| **Detail Hero Title** | `fonts.semiBold` | `28 / 34` (or `24 / 30` for long model IDs) | `-0.7` / `-0.6` | Detail screens (`app/[id]`, `provider/[id]`, `log/[id]`). |
| **Bento Value** | `fonts.regular` | `28` (`26` on Log Detail) | `-0.8` | 2-column Bento tile figures (`adjustsFontSizeToFit`, `numberOfLines={1}`). |
| **Sheet / Modal Title** | `fonts.semiBold` | `20` (`18` in picker sheets) | `-0.3` | Modal and bottom-sheet headers. |
| **Card Title** | `fonts.semiBold` | `16` (`15` dense rows) | `-0.2` | Entity names on list cards, bordered card headings. |
| **Body / Input** | `fonts.regular` | `15 / 22` | `0` | Standard body text, `Input` values. |
| **Row / Tile Label** | `fonts.medium` | `14` | `-0.1` | Bento tile titles, key/breakdown row titles, metadata keys. |
| **Caption / Meta** | `fonts.regular` | `13` | `0` | Secondary descriptions, subtitles, segmented control labels. |
| **Chip / Pill / Badge** | `fonts.medium` or `fonts.semiBold` | `12` (`11` micro tags) | `0` | Summary chips, `Delete`/`Copy`/`Test` pills, capability tags (`Stream`, `Vision`). |
| **Section Block Label** | `fonts.medium` | `12` (`11` sidebar) | `0.6` (`0.7` sidebar) | Uppercase section headers (`textTransform: "uppercase"`, `colors.textTertiary`). |

### Editorial Copy Convention
- **Do not mix trailing periods.** Use plain sentence-case titles without trailing periods on Bento tiles and section headers (e.g., `Latency`, `Rate limits`, `Requests`, `Tokens`, `Breakdown`) and never place a period on a numeric unit (`420ms`, not `420ms.`).

---

## 3. Spacing, Radii & Elevation

### Spacing Scale (`tokens.ts`)
- `spacing.xs = 4`, `spacing.sm = 8`, `spacing.md = 16`, `spacing.lg = 24`, `spacing.xl = 32`
- **Screen horizontal gutter:** `spacing.md + 4` (`20px`).
- **Scroll vertical padding:** `paddingTop: spacing.sm` (`8px`), `paddingBottom: spacing.xl * 2` (`64px`).
- **Card stack gap:** `spacing.sm + 4` (`12px`) for standard cards; `spacing.sm + 2` (`10px`) for dense log rows.
- **Section rhythm:** `marginBottom: spacing.lg` (`24px`) after hero headers and major status cards; `spacing.md` (`16px`) between related cards.

### Radii
- `radius.sm = 8` — `Button`, `Input`, summary chips (`metricChip`), inner segmented buttons (`radius.sm + 1 = 9`).
- `radius.md = 12` — Segmented control track, search bar, sidebar active row, action pills (`+ Generate`), code blocks.
- **Standard Card:** `18px` (flat `colors.surface` cards, Bento tiles, bordered status/metadata cards). *(Note: `tokens.ts` currently exports `radius.card = 16`; align new cards to `18` until `tokens.ts` is updated.)*
- **Floating Modal Card:** `22px` (`models.tsx`, `routing.tsx`).
- **Bottom Sheet Top Corners:** `24px` (`borderTopLeftRadius`, `borderTopRightRadius`).
- `radius.full = 9999` — `StatusBadge`, inline action pills (`Delete`, `Copy`, `Test`, `Reset`), status dots.

### Elevation
- Prefer **flat contrast** (`colors.surface` on `colors.background`) or **hairline borders** (`StyleSheet.hairlineWidth`, `colors.separator`) over drop shadows.
- Only floating overlays (`Sidebar`, `Toast`) use subtle elevation/shadow. Standardize on CSS `boxShadow` (supported in RN 0.88) rather than mixing legacy `shadowColor`/`elevation`.
