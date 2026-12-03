# Screen Templates & UX Guardrails

Use these canonical structures when building or updating screens in `mobile/src/app/`.

---

## 1. Canonical Screen Templates

### A. List Screen (e.g., `applications.tsx`, `providers.tsx`, `models.tsx`, `routing.tsx`)
1. `useTopBarConfig`: `minimal: true`, primary `+ New` action.
2. Root `<View style={{ flex: 1, backgroundColor: colors.background }}>`.
3. `<ScrollView>` (or `<FlatList>` for paginated streams like `logs.tsx`) with `RefreshControl` (`tintColor={colors.textSecondary}`), `showsVerticalScrollIndicator={false}`, `paddingHorizontal: 20`, `paddingTop: 8`, `paddingBottom: 64`.
4. **Hero Header:** `30px` `fonts.semiBold` title + wrap row of summary `metricChip`s (hidden when empty).
5. **Optional Filter Bar:** Segmented control (shown only when `hasMixedStatus`, or always on `logs.tsx` alongside the search bar).
6. **State Gate:** `loading && items.length === 0` -> `SkeletonListCard`; `error && items.length === 0` -> `SectionError`; `items.length === 0` -> `EmptyState`; else vertical stack of flat `colors.surface` cards (`gap: 12`, `borderRadius: 18`).
7. **Card Anatomy:**
   - Top row: `statusDot` + `16px` semi-bold name (left) | count badge + `chevron-forward` OR inline optimistic `Switch` (right).
   - Optional subtitle indented `16px` under the title.
   - Bottom row: compact metrics/tags (left) | limit/strategy label or `Delete` pill (right).

### B. Detail Screen (e.g., `app/[id].tsx`, `provider/[id].tsx`, `log/[id].tsx`)
1. `useTopBarConfig`: `minimal: true`, `showBack: true`, guarded `onBack`, optional `trash-outline` danger icon action.
2. **Hero Header:** `28px` title + optional subtitle (or `24px` title + wrapped `StatusBadge` for long identifiers like model names).
3. **Optional One-Time Banner / Error Callout:** Bordered `colors.card` with `colors.success` or `colors.danger` stroke.
4. **2-Column Bento Row:** Two equal-width `colors.surface` metric tiles (`Requests` / `Tokens` or `Latency` / `Tokens`).
5. **Bordered Status / Details Card:** `colors.card` + hairline `colors.separator` for the primary enable/disable `Switch` or key-value metadata rows.
6. **Sub-Sections:** Either a segmented tab bar (`Keys | Limits`) or uppercase `blockLabel` headers followed by flat `colors.surface` list/form cards.

### C. Dashboard (`(tabs)/index.tsx`)
1. `useTopBarConfig`: `minimal: true`, top-right `statusLabel` + `statusColor` + `onStatusPress={onRefresh}`.
2. Greeting hero (`Good morning,\n<Name>`), giant `64px` primary KPI + trend indicator + summary chips.
3. 2-column Bento tiles + bordered `Gateway Status` KV card.
4. Mode controls (`Usage | Rate Limits` + `24h | 7d | 30d` window) -> `MiniChart` card -> tabbed `Breakdown` card (or Key Quotas + Application Limits lists).

### D. Forms & Settings (`settings.tsx`, `app/[id].tsx` Limits tab)
- Wrap screen in `<KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={insets.top + 52}>`.
- Pair with `<ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>`.
- Keep numeric fields as string state; parse cleanly on submit; never discard `0`.

---

## 2. Modal & Keyboard Guardrails

1. **Choose the right modal geometry:**
   - **Short forms (1–3 inputs, no dropdowns):** Bottom sheet (`borderTopLeftRadius: 24`, `borderTopRightRadius: 24`, drag handle `36x4`) wrapped in `KeyboardAvoidingView` with `paddingBottom: Math.max(insets.bottom, spacing.lg)`.
   - **Tall forms or forms with searchable dropdowns (Android-safe):** Upper-positioned floating card (`borderRadius: 22`, `paddingTop: 68–84`) inside `KeyboardAvoidingView behavior="padding"` + `ScrollView keyboardShouldPersistTaps="handled"` so action buttons remain visible above the soft keyboard.
2. **Never nest `<Modal>` components:** On iOS, a child `<Modal>` inside a parent `<Modal>` will fail to present. Use inline expandable panels for pickers inside modals.
3. **Backdrop dismiss:** Tapping outside the sheet/card dismisses it, and `onRequestClose` handles Android hardware back.
4. **Action alignment:** Footer buttons right-aligned (`flexDirection: "row"`, `justifyContent: "flex-end"`, `gap: spacing.sm`) with `Cancel` (`variant="secondary"`, `size="sm"`) left of the primary submit button (`size="sm"`).

---

## 3. Navigation, Gesture & Lifecycle Rules

- **Guarded Back Navigation:** Never call bare `router.back()` on detail screens. Always use:
  ```ts
  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/<parent-route>");
    }
  }, [router]);
  ```
- **Avoid Duplicate Initial Fetches:** Use either `useFocusEffect` (when returning from detail screens must refresh list state) OR `useEffect`, never both.
- **Timer Cleanup:** Store `setTimeout` handles (e.g., copy feedback, focus auto-scroll) in `useRef<ReturnType<typeof setTimeout> | null>(null)` and clear them in a cleanup `useEffect`.
- **RN 0.81+ Ref Typing:** Use `useRef<React.ComponentRef<typeof ScrollView>>(null)` and `useRef<React.ComponentRef<typeof TextInput>>(null)`.
- **Edge-Only Drawer Swipe:** Horizontal swipe-to-open gestures in `(app)/_layout.tsx` must not steal horizontal `ScrollView` gestures (such as code blocks in `docs.tsx`).
- **Reduced Motion:** Any looping or transition animation must honor `useReduceMotion()` (`mobile/src/hooks/useReduceMotion.ts`).
