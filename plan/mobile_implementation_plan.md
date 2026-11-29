# Noun-API Mobile App Implementation Plan

**Target Stack:** React Native + Expo (TypeScript)  
**Design Reference:** `/home/saran/Projects/FeedMe`  
**Location:** `mobile/` (standalone Expo project inside the Noun-API repository)

---

## 1. Proposed App Architecture

```text
mobile/
├── app.json
├── eas.json
├── package.json
├── tsconfig.json
└── src/
    ├── app/
    │   ├── _layout.tsx                 # RootLayout: fonts, SafeAreaProvider, SystemUI, Stack.Protected guards
    │   ├── (auth)/
    │   │   ├── _layout.tsx
    │   │   └── login.tsx               # Server URL + /setup or /login
    │   └── (app)/
    │       ├── _layout.tsx             # Stack wrapping (tabs) + detail/config screens
    │       ├── (tabs)/
    │       │   ├── _layout.tsx         # 4-tab bottom navigation
    │       │   ├── index.tsx           # Overview (Usage + Rate Limits)
    │       │   ├── providers.tsx       # Providers list & creation
    │       │   ├── applications.tsx    # Applications list & creation
    │       │   └── logs.tsx            # Request Logs list & search/filter
    │       ├── provider/[id].tsx       # Provider Detail + Upstream Keys (Test/Reset/Add/Delete)
    │       ├── app/[id].tsx            # App Detail + am_ Keys (Generate/Copy/Revoke) + Limits
    │       ├── log/[id].tsx            # Log Detail + Attempt History + Payloads
    │       ├── settings.tsx            # Grouped Settings Hub (FeedMe-style Card + NavRow)
    │       ├── models.tsx              # Models registry & alias management
    │       └── routing.tsx             # Routing policies (fnmatch patterns)
    ├── theme/
    │   ├── tokens.ts                   # FeedMe color palettes, spacing, radius, typography scale
    │   └── ThemeContext.tsx            # System / Light / Dark preference persisted in AsyncStorage
    ├── api/
    │   ├── client.ts                   # Typed fetch wrapper, Bearer JWT injection, 401 event emitter
    │   └── endpoints.ts                # Typed wrappers for /api/admin/* and /health
    ├── context/
    │   ├── AuthContext.tsx             # Server URL + JWT in SecureStore, auth state & 401 auto-logout
    │   └── ToastContext.tsx            # Non-blocking bottom/top feedback banner
    ├── hooks/
    │   └── useApiQuery.ts              # Loading, error, pull-to-refresh, and offline retry state
    └── components/
        └── ui/                         # Card, SectionLabel, NavRow, SwitchRow, Button, Input,
                                        # StatusBadge, EmptyState, ConfirmSheet, MiniChart (SVG)
```

---

## 2. Recommended Technology Stack

Aligned directly with FeedMe (`package.json`) with zero unnecessary dependencies:

- **Framework & Routing:** `expo`, `expo-router`, `react-native`, `typescript`
- **Layout & Safe Area:** `react-native-safe-area-context`, `react-native-screens`
- **Secure Credentials & Preferences:**
  - `expo-secure-store` for sensitive credentials (admin JWT, server base URL)
  - `@react-native-async-storage/async-storage` for non-sensitive UI preferences (theme mode)
- **Icons, Clipboard & System Chrome:**
  - `@expo/vector-icons` (`Ionicons`)
  - `expo-clipboard` (copying one-time `am_` client API keys and request IDs)
  - `expo-system-ui`, `expo-status-bar`
- **Charts:** `react-native-svg` (lightweight custom area/bar charts for Usage & Tokens without heavy third-party chart dependencies)
- **Fonts:** `@expo-google-fonts/inter` (or `@expo-google-fonts/poppins`) loaded via `useFonts` with system fallback

---

## 3. Screen-by-Screen Breakdown & Navigation Flow

### Authentication Stack (`(auth)`)
Protected via `Stack.Protected` when `user === null`:
1. **Connect & Sign In / Setup (`(auth)/login.tsx`)**
   - Server Base URL input (pre-filled from `EXPO_PUBLIC_API_URL` or last saved URL; verifies `GET /health` and `GET /api/admin/auth/status`).
   - Automatically switches between **Create Admin Account** (`POST /api/admin/auth/setup`) and **Sign In** (`POST /api/admin/auth/login`) based on `setup_required`.

### Main Application (`(app)`)
Protected via `Stack.Protected` when `user !== null`:

1. **Overview Tab (`(tabs)/index.tsx`)** — Google AI Studio-inspired mobile layout:
   - Header with Settings gear button and pull-to-refresh.
   - Segmented control: **Usage** | **Rate Limits**.
   - **Usage view:** Timeframe selector (`24h` / `7d` / `30d`), 2x2 KPI grid (Total Requests + error rate, Total Tokens + estimated cost, Avg Latency + active apps, 429 Rate Limits + active keys), `react-native-svg` chart with `Requests` / `Tokens` toggle, and top Models breakdown.
   - **Rate Limits view:** Upstream Provider Key quotas (status badge, requests, tokens vs manual cap, 429 events) and Application rate limits (RPM, RPD, TPD, concurrency).

2. **Providers Tab (`(tabs)/providers.tsx`) & Provider Detail (`provider/[id].tsx`)**:
   - List of provider cards showing name, adapter type, health `StatusBadge`, and key selection strategy.
   - Modal/sheet to add a provider (`name`, `adapter_type`) and confirm-delete action.
   - Detail screen lists all upstream keys (`label`, `key_hint`, `status`, requests/tokens) with actions: **Add Key**, **Test Key**, **Reset Status**, and **Delete Key**.

3. **Applications Tab (`(tabs)/applications.tsx`) & App Detail (`app/[id].tsx`)**:
   - List of client applications with active status, request/token totals, and RPM limit.
   - Create Application sheet; displays one-time generated `am_...` key banner with `expo-clipboard` Copy button.
   - Detail screen manages application keys (`+ Generate Key`, `Revoke`), toggles active state, edits limits (`RPM`, `RPD`, `TPD`, `Max Concurrent`, `Allowed Providers`, `Allowed Models`), and supports deletion.

4. **Logs Tab (`(tabs)/logs.tsx`) & Log Detail (`log/[id].tsx`)**:
   - FeedMe `FilterBar`-style 40px search input (model or request ID, debounced) + status filter chips (`All`, `Success`, `Error`, `Rate Limited`).
   - Infinite-scroll `FlatList` (`limit=30`, `offset`) with pull-to-refresh.
   - Detail screen shows status, latency, tokens, cost, **Attempt History** timeline, and formatted `request_payload` / `response_payload` JSON when enabled.

5. **Settings & Secondary Config (`settings.tsx`, `models.tsx`, `routing.tsx`)**:
   - Grouped FeedMe-style `Card` + `NavRow` / `SwitchRow` hub:
     - **Gateway Settings:** `log_request_content` switch, default max retries, timeout seconds, 429 cooldown seconds.
     - **Models (`models.tsx`):** List registered models, toggle enable/disable, register new model (`provider`, `upstream_name`, `alias`), delete with confirmation.
     - **Routing Policies (`routing.tsx`):** List `fnmatch` policies, add/delete policy.
     - **Appearance:** System / Light / Dark theme selector.
     - **Account:** Active server URL display and Sign Out.

---

## 4. API Integration Mapping

| Mobile Feature | Backend Endpoint |
| :--- | :--- |
| Server health & auth mode | `GET /health`, `GET /api/admin/auth/status` |
| Admin setup / login / session | `POST /api/admin/auth/setup`, `POST /api/admin/auth/login`, `GET /api/admin/auth/me` |
| Overview KPIs & Usage analytics | `GET /api/admin/analytics/overview`, `GET /api/admin/analytics/usage?days=...` |
| Providers & Upstream Keys | `GET/POST/PATCH/DELETE /api/admin/providers`, `GET /api/admin/keys`, `POST /api/admin/providers/{id}/keys`, `POST /api/admin/keys/{id}/test`, `POST /api/admin/keys/{id}/reset`, `DELETE /api/admin/keys/{id}` |
| Applications & `am_` Keys | `GET/POST/PATCH/DELETE /api/admin/applications`, `POST /api/admin/applications/{id}/keys`, `POST /api/admin/applications/{id}/keys/{key_id}/revoke` |
| Models & Routing | `GET/POST/PATCH/DELETE /api/admin/models`, `GET/POST/DELETE /api/admin/routing` |
| Request Logs & Settings | `GET /api/admin/logs`, `GET /api/admin/logs/{id}`, `GET/PUT /api/admin/settings` |

---

## 5. UI/UX Design Direction (FeedMe Pattern)

- **Color System:**
  - **Light:** `background: #FFFFFF`, `surface: #F4F4F5`, `grouped: #F4F4F5`, `card: #FFFFFF`, `text: #111113`, `textSecondary: #6B6B73`, `textTertiary: #9A9AA2`, `separator: #E4E4E7`, `accent: #2563EB`, `onAccent: #FFFFFF`, `danger: #DC2626`.
  - **Dark:** `background: #0B0C10`, `surface: #18181B`, `grouped: #0B0C10`, `card: #18181B`, `text: #F4F4F5`, `textSecondary: #A1A1AA`, `textTertiary: #71717A`, `separator: #27272A`, `accent: #60A5FA`, `onAccent: #0B0C10`, `danger: #F87171`.
- **Typography & Spacing:**
  - Scale: `title` (28px/700/-0.5), `headline` (18px/600), `rowTitle` (16px/600), `body` (15px/400), `label` (15px/500), `caption` (13px/400), uppercase `SectionLabel` (0.5px tracking).
  - Spacing: `xs: 4`, `sm: 8`, `md: 16`, `lg: 24`, `xl: 32`; radii: `sm: 8`, `md: 12`, `card: 16`, `full: 9999`.
  - Borders & Elevation: `StyleSheet.hairlineWidth` separators; subtle `0 1px 3px rgba(0, 0, 0, 0.06)` card shadow in light mode only.
- **Loading, Error, Empty, and Offline States:**
  - **Loading:** Centered `ActivityIndicator` on initial screen mount; `RefreshControl` for pull-to-refresh.
  - **Empty:** Centered `EmptyState` with headline, helper description, and primary action button.
  - **Error / Offline:** Non-blocking inline error card with `Retry` button; `401` responses clear `SecureStore` JWT and emit an auth-expired event returning to `(auth)/login`.
- **Credential Security & Build:**
  - Store JWT and server URL exclusively in `expo-secure-store`.
  - Support `EXPO_PUBLIC_API_URL` via `.env` for local/cloud targets and `eas.json` for preview/production builds (`userInterfaceStyle: "automatic"` in `app.json`).

---

## 6. Development Phases

1. **Phase 1 — Foundation & Design System**
   - Initialize `mobile/` Expo TypeScript project (`app.json`, `tsconfig.json`, `eas.json`).
   - Implement `theme/tokens.ts`, `ThemeContext.tsx`, `api/client.ts`, `AuthContext.tsx`, `ToastContext.tsx`, and `components/ui/*`.
2. **Phase 2 — Auth & Overview**
   - Build `(auth)/login.tsx`, `(tabs)/_layout.tsx`, and `(tabs)/index.tsx` (Usage + Rate Limits + `react-native-svg` chart).
3. **Phase 3 — Core Resource Management**
   - Build `providers.tsx` + `provider/[id].tsx` (key test/reset/add/delete) and `applications.tsx` + `app/[id].tsx` (`am_` key generation, `expo-clipboard` copy, revoke, limits).
4. **Phase 4 — Observability, Config & Polish**
   - Build `logs.tsx` + `log/[id].tsx` (infinite scroll, attempt timeline, payloads), `settings.tsx`, `models.tsx`, `routing.tsx`, and offline/error retry polish.
