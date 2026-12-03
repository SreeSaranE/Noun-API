# Component Patterns & Guidelines

All shared components live in `mobile/src/components/`. Follow these exact patterns when reusing or extending them.

---

## 1. Navigation Shell

### Persistent TopBar (`components/layout/TopBar.tsx` + `context/TopBarContext.tsx`)
- Every authenticated screen registers its header via `useTopBarConfig(() => ({ ... }), [deps])`.
- Always pass `minimal: true` so the bar blends seamlessly into `colors.background` with no bottom border and displays the 2-bar minimal menu icon on root screens (or `chevron-back` when `showBack: true`).
- **Dashboard only:** Pass `statusLabel`, `statusColor`, and `onStatusPress` for the top-right status dot indicator (no underline).
- **List screens with creation:** Pass a single primary `actions` item `{ key: "create-...", label: "+ New", onPress }`.
- **Detail screens with deletion:** Pass `showBack: true`, a guarded `onBack`, and an icon-only danger action `{ key: "delete-...", icon: "trash-outline", tone: "danger", accessibilityLabel, onPress }`.
- **Do not use** `components/ui/ScreenHeader.tsx` (legacy/deprecated).

### Sidebar Drawer (`components/sidebar/Sidebar.tsx` + `SidebarRows.tsx`)
- Width: `Math.min(300, windowWidth * 0.82)`.
- Brand header uses `assets/logo-transparent.png` (`26x26`, `resizeMode="contain"`) + `"Noun API"` (`fonts.semiBold`, `18px`).
- Two uppercase groups: **Gateway** (`Dashboard`, `Applications`, `Providers`, `Models`, `Routing`, `Logs`) and **System** (`Settings`, `API Docs`).
- Active row uses monochrome `colors.surface` pill (`borderRadius: 12`, `minHeight: 44`), `fonts.semiBold`, `colors.text`, and a `6x6` right-aligned `activeDot`.
- Compact footer card (`colors.surface`, `borderRadius: 16`) displays `user.email` + green dot + formatted server host and navigates to `/settings`.

---

## 2. Cards & Containers

### Flat Surface Card (Primary Container)
Used for list items, Bento tiles, chart cards, breakdown lists, form groups, and code blocks.
- `backgroundColor: colors.surface`
- `borderRadius: 18`
- `padding: spacing.md` (`16px`)
- No border, no shadow.
- Internal dividers between rows: `borderTopWidth: StyleSheet.hairlineWidth`, `borderTopColor: colors.separator`.

### Bordered Status / Metadata Card
Used sparingly for high-emphasis status toggles, key-value metadata (`Gateway Status`, `Details`, `Account`, `Base URL`), and callouts.
- `backgroundColor: colors.card`
- `borderColor: colors.separator` (or `colors.success` for one-time secret banners, `colors.danger` for error callouts with `borderWidth: 1`)
- `borderWidth: StyleSheet.hairlineWidth`
- `borderRadius: 18`
- `padding: spacing.md` (or `spacing.md + 2` for KV cards).

### 2-Column Bento Metric Tiles
- Container: `flexDirection: "row"`, `gap: spacing.sm + 4` (`12px`), `marginBottom: spacing.md`.
- Each tile: `flex: 1`, `backgroundColor: colors.surface`, `borderRadius: 18`, `padding: spacing.md`, `minHeight: 112` (detail) or `132` (dashboard), `justifyContent: "space-between"`.
- Top: `tileTitle` (`14px`, `fonts.medium`, `colors.text`).
- Bottom: `bentoValue` (`28px`, `fonts.regular`, `letterSpacing: -0.8`, `numberOfLines={1}`, `adjustsFontSizeToFit`) + optional secondary `type.caption`.

---

## 3. Controls & Indicators

### Segmented Control
- Track: `flexDirection: "row"`, `borderRadius: radius.md` (`12px`), `padding: 3`.
  - On `colors.background` canvas: track is `colors.surface`, active tab is `colors.card`.
  - Inside a `colors.surface` card: invert to track `colors.card`, active tab `colors.surface`.
- Tab button: `paddingHorizontal: 14` (or `10–12` compact), `paddingVertical: 6`, `borderRadius: radius.sm + 1` (`9px`). Use `flex: 1; alignItems: "center"` when full-width (e.g., Logs status filter, Adapter picker).
- Accessibility: Add `accessibilityRole="tab"` and `accessibilityState={{ selected: active }}`.
- Conditional visibility: Hide status filter segmented controls on list screens when all items share the same status (`hasMixedStatus`).

### Inline Action Pills (`Delete`, `Copy`, `Test`, `Reset`)
- Placed inside `colors.surface` cards using `backgroundColor: colors.card`, `borderRadius: radius.full`, `paddingHorizontal: 12`, `paddingVertical: 5–6`.
- Text: `12px`, `fonts.semiBold`, `colors.text` (neutral) or `colors.danger` (destructive).
- Always attach `hitSlop={6}` and `accessibilityRole="button"` so touch targets remain comfortable.

### Status Dots & `StatusBadge`
- **Status Dot:** `8x8` circle (`borderRadius: 4`) before entity titles: `colors.success` (active/healthy), `colors.warning` (degraded/429), `colors.danger` (error/unhealthy), `colors.textTertiary` (disabled). Indent secondary lines under dot-prefixed titles by `marginLeft: 16` (`8px` dot + `8px` gap) for clean vertical alignment.
- **`StatusBadge` (`components/ui/StatusBadge.tsx`):**
  - Always wrap `<StatusBadge>` in a `<View>` when inside a `flexDirection: "row", alignItems: "center"` container (overrides its internal `alignSelf: "flex-start"`).
  - Recognized statuses: `active`, `healthy`, `success`, `enabled` (green); `rate_limited`, `cooldown`, `degraded`, `quota_exhausted` (amber); `invalid`, `error`, `unavailable` (red); all others (gray).

### Forms (`Input`, `MultiSelect`, `Switch`, `Button`)
- **`Input` (`components/ui/Input.tsx`):** `minHeight: 44`, `borderRadius: radius.sm`, `colors.surface` fill, hairline `colors.separator` border (`colors.danger` on error). Use string state for numeric inputs so users can clear/backspace freely, and validate/parse on save (preserving `0` values).
- **`MultiSelect` (`components/ui/MultiSelect.tsx`):** Use for multi-value selections (`Allowed Providers`, `Allowed Models`). **Never render `MultiSelect`'s internal `<Modal>` inside another `<Modal>`** — use an inline expandable dropdown panel (see `models.tsx` upstream model picker) when inside a modal.
- **`Switch`:** `trackColor={{ false: colors.separator, true: colors.accent }}`, always paired with `accessibilityLabel` and optimistic state updates.
- **`Button` (`components/ui/Button.tsx`):** Variants `primary`, `secondary`, `danger`, `ghost`; sizes `sm` (`34px`) and `md` (`44px`). Pass `loading` during async submissions.

---

## 4. Data Visualization, Loading & Feedback

- **`MiniChart` (`components/ui/MiniChart.tsx`):** SVG bar chart with dashed `colors.separator` gridlines, `colors.accent` primary bars, `colors.danger` secondary error bars, and tap-to-inspect tooltip header.
- **Loading & Errors (`components/ui/Skeleton.tsx`):** Use `SkeletonBox` and `SkeletonListCard` for initial loads; `SectionError` with `onRetry` for recoverable fetch errors; `EmptyState` (`components/ui/EmptyState.tsx`) when a collection is empty, with an optional primary CTA.
- **Toasts (`context/ToastContext.tsx`):** Call `useToast().pushToast(message, "success" | "error" | "info")` for action confirmations and errors. Keep messages concise (3–6 words).
- **Destructive Confirmations (`utils/confirm.ts`):** Always gate permanent deletions and sign-out behind `confirmAction(title, message, onConfirm, confirmLabel)`.
