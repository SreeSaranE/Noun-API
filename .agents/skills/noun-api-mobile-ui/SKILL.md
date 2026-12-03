---
name: noun-api-mobile-ui
description: >-
  Design system, component guidelines, layout rules, and UX guardrails for the
  Noun API Expo/React Native mobile app (mobile/). Use this skill whenever
  creating new mobile screens, adding components, styling modals or forms, or
  modifying existing mobile UI to keep everything visually and behaviorally
  consistent.
---

# Noun API Mobile UI/UX Design System

The Noun API mobile app uses a **Scandinavian minimal, monochrome-first** visual language built on Expo Router, React Native, Inter typography, and semantic light/dark tokens in `mobile/src/theme/tokens.ts`.

Read the detailed references on demand:
- [Design Tokens & Typography](./references/design-tokens.md) — exact light/dark palettes, type scale, spacing, radii, and semantic color rules.
- [Component Patterns](./references/component-patterns.md) — canonical styling and behavior for TopBar, Sidebar, cards, Bento tiles, segmented controls, forms, badges, pills, charts, and modals.
- [Screen Templates & UX Guardrails](./references/screen-templates.md) — layouts for List, Detail, Dashboard, Settings, and Modal workflows, plus keyboard, gesture, navigation, and accessibility rules.

---

## Core Design Principles

1. **Monochrome Canvas First:** Use `colors.background` (`#FFFFFF` light / `#0B0C10` dark) for every screen canvas and navigation shell. Never use `colors.grouped` for new screens.
2. **Flat Surface Hierarchy Over Drop Shadows:** Group content in flat `colors.surface` cards (`borderRadius: 18`, no border, no shadow). Reserve bordered `colors.card` containers (`borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.separator`) strictly for primary status/metadata callouts and modals.
3. **Color Is Semantic Only:** Brand/UI chrome is monochrome (`colors.text`, `colors.textSecondary`, `colors.textTertiary`). Use `colors.success`, `colors.warning`, `colors.danger`, and `colors.accent` exclusively for status dots, badges, destructive actions, chart series, and active switches/primary buttons.
4. **No Decorative Clutter:** Omit decorative icons inside cards, tiles, or hero headers. Use icons only for navigation affordances (`chevron-back`, `chevron-forward`, `close`, `search-outline`, sidebar nav icons, top-bar action icons).
5. **Editorial Typography Hierarchy:** Pair large semi-bold hero titles (`30px` list / `28px` detail, tight tracking `-0.7` to `-0.8`) with light/regular tabular-feeling display figures (`64px` hero KPI, `28px` Bento values) and uppercase micro-labels (`12px`, `letterSpacing: 0.6`).
6. **Zero-Lag Interactions:** All toggle `Switch` controls must update state optimistically on tap, apply the server's returned object on success, and revert + toast on error.

---

## Quick Implementation Checklist

Before finishing any mobile UI change, verify every item:

- [ ] **Theme-safe:** All colors come from `useTheme().colors` (never hardcode `#FFFFFF` or `#000000` for text/surfaces; handle dark mode contrast explicitly).
- [ ] **TopBar registered:** Screen configures `useTopBarConfig` with `minimal: true` and guarded `goBack` (`router.canGoBack() ? router.back() : router.replace("/<parent>")`) on detail routes.
- [ ] **Consistent geometry:** Screen scroll uses `paddingHorizontal: spacing.md + 4` (20px), `paddingTop: spacing.sm` (8px), `paddingBottom: spacing.xl * 2` (64px). Primary cards use `borderRadius: 18` and `padding: spacing.md` (16px).
- [ ] **Keyboard safe:** Forms and modals wrap in `KeyboardAvoidingView` + `ScrollView` with `keyboardShouldPersistTaps="handled"`. Never nest a `<Modal>` inside another `<Modal>`.
- [ ] **Safe areas respected:** Bottom sheets and sticky footers account for `useSafeAreaInsets().bottom`.
- [ ] **Compact numbers:** Large counts use `formatCompact` (`1.2K`, `1.4M`) in chips, tiles, and list summaries.
- [ ] **StatusBadge alignment:** Wrap `<StatusBadge>` in a `<View>` when inside a horizontal `alignItems: "center"` row (until `StatusBadge` removes `alignSelf: "flex-start"`).
- [ ] **Accessibility & motion:** Provide `accessibilityRole`, `accessibilityLabel`, and `accessibilityState` on interactive elements; respect `useReduceMotion()` for animations; ensure compact pills have `hitSlop={6}` or `>= 44px` touch height.
- [ ] **Typecheck clean:** Run `cd /home/saran/Projects/Noun-API/mobile && npm run typecheck` (remember RN 0.81+ `ScrollView` refs require `React.ComponentRef<typeof ScrollView>`).
