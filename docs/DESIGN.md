# Zhin Console Design System (`DESIGN.md`)

> **Visual Identity**: Apple Liquid Glass + Evolved Yunzai  
> **Core Principle**: Low cognitive load by default, luminous visual craft, and composable building blocks ("搭积木") so every page feels like one unified flagship product.

---

## 1. Information Architecture & Dual-Mode Rules

1. **Standard Mode (Default — 5 Primary Entries)**:
   - `总览` (`/dashboard`) — Live bot fleet, system telemetry, attention queue, and 3 quick actions.
   - `会话` (`/sandbox`, `/agent/sessions`) — Talk to the bot and browse conversation history.
   - `聊天账号` (`/endpoints`) — Connected platform accounts, health filters, and setup guidance.
   - `AI 中心` (`/ai`) — Consolidated model routing, group participation, skills, and usage tabs.
   - `插件与任务` (`/plugins`) — Installed plugins (with quick-config drawer), marketplace, and scheduled tasks.
   - Footer: `系统设置` (`/config`) + `开发者模式` switch + live connection indicator.
2. **Developer Mode (Opt-in Toggle)**:
   - Reveals `开发者工具` (`运行记录`, `运行时能力`, `消息试验台`, `Workroom`, `决策回放`, `环境变量`, `项目文件`, `数据库`).
   - All developer routes remain deep-linkable and searchable via `⌘K` even when Developer Mode is OFF (tagged with a `开发者` badge).
3. **Progressive Disclosure Rules**:
   - Never expose raw YAML trees, internal IDs, or 10+ peer technical metrics on a default landing surface.
   - Secondary details and inline editing open in a **right-hand floating `SlideOverDrawer`** instead of full-page hops or stacked modals.

---

## 2. Color, Ambient Backdrop & Glass Surface Tokens

> **Contract Note**: Base neutral tokens in `theme-tokens.css` (`--background`, `--card`, `--foreground`, `--sidebar`, `--border`) MUST stay at `0%` saturation with ≥ 4.5:1 text contrast and ≥ 3:1 control contrast (`tests/visual-foundation.test.mjs`). Expressive glass and ambient aura layers live in `shell.css` utility classes.

### 2.1 Ambient Canvas (`.console-app-shell`)
| Mode | Base Canvas | Ambient Radial Washes |
|------|-------------|-----------------------|
| **Light** | `#EDF2F9` | Glacier blue `rgba(186,220,255,0.85)`, soft lavender `rgba(216,202,255,0.78)`, warm peach `rgba(255,222,198,0.72)`, soft mint `rgba(192,240,232,0.56)` |
| **Dark** | `#0B0F17` | Deep indigo `rgba(79,108,255,0.16)`, cool cyan `rgba(56,189,248,0.12)`, subtle violet `rgba(139,92,246,0.10)` |

### 2.2 Glass Surfaces
| Class / Surface | Light Mode | Dark Mode | Radius & Border |
|-----------------|------------|-----------|-----------------|
| `.console-glass-card` | `rgba(255,255,255,0.72)` + `blur(24px) saturate(180%)` | `rgba(22,27,38,0.72)` + `blur(24px) saturate(180%)` | `22px`, `1px solid rgba(255,255,255,0.92)` (dark `0.10`), soft diffused shadow |
| `.console-glass-pill` | `rgba(255,255,255,0.62)` + `blur(14px) saturate(140%)` | `rgba(22,27,38,0.64)` + `blur(14px) saturate(140%)` | `9999px`, `1px solid rgba(255,255,255,0.75)` (dark `0.09`) |
| **Floating Sidebar** | `rgba(255,255,255,0.76)` + `blur(24px)` | `rgba(20,25,36,0.78)` + `blur(24px)` | Desktop `22px` floating (`m-3.5 mr-0`), Mobile full-height sheet |
| **Floating Drawer** | `.console-glass-card` | `.console-glass-card` | Desktop `22px` floating (`sm:m-3 sm:h-[calc(100dvh-1.5rem)]`) |

### 2.3 Signature Semantic & Telemetry Gradients
- **Primary Accent**: Indigo `#3B5BDB` (light) / `#748FFC` (dark).
- **Primary CTA Button**: High-contrast dark slate `#0F172A` with white text (light) / `#F8FAFC` with dark text (dark).
- **Telemetry Ring Gradients**:
  - CPU: `#38BDF8 → #4F72F5` (Sky → Indigo)
  - RAM: `#818CF8 → #A855F7` (Violet → Purple)
  - Node.js: `#34D399 → #14B8A6` (Emerald → Teal)
  - Extreme saturation (`>= 96%` on CPU/RAM): `#FB7185 → #F43F5E` (Soft Coral)
- **Bot Card Corner Aura**: Deterministic pastel wash (`#38BDF8`, `#34D399`, `#818CF8`, `#FB923C`) at `24%` light / `15%` dark opacity (`#F59E0B` amber when `pendingLogin`).

---

## 3. Typography, Spacing & Layout Rhythm

- **Font Stack**: `'Geist', 'SF Pro Text', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', sans-serif`; Mono: `'Geist Mono', 'SF Mono', 'JetBrains Mono', monospace`.
- **Numbers**: Always apply `tabular-nums` (`font-variant-numeric: tabular-nums`) on percentages, memory, durations, counts, and timestamps.
- **Type Scale**:
  - Page H1: `1.5rem` (24px), `font-semibold`, `tracking-tight`
  - Section H2: `0.9375rem` (15px), `font-semibold`, `tracking-tight`
  - Card Title: `0.875rem–0.9375rem` (14–15px), `font-semibold`
  - Body / Meta: `0.8125rem` (13px) / `0.75rem` (12px), `text-muted-foreground`
  - Micro Badge: `0.6875rem` (11px), `font-medium`
- **Container Widths**:
  - Focused Pages (`.console-content-frame`): `max-width: 1080px`
  - Wide Command Pages (`fullWidth: true`, e.g. `/dashboard`): `max-w-[1260px] mx-auto`
  - Flush Workspaces (e.g. `/endpoints/:adapter/:endpointId`, `/sandbox`): `100%` edge-to-edge height-locked (`100dvh`).

---

## 4. Six Standard Page Archetypes ("搭积木"页面模板)

Every page in Zhin Console MUST map to one of these 6 archetypes:

| Archetype | Layout Structure | Example Pages |
|-----------|-----------------|---------------|
| **1. Command Dashboard** | Airy header + asymmetric 2-column grid (`1.5fr / 1fr`): Left entity cards + attention bar; Right 3-ring telemetry + trend + 2×2 capability tiles | `/dashboard` |
| **2. Fleet / Catalog + Drawer** | Header + `.console-glass-pill` filter/search bar + 2-col card grid or glass list + right-hand floating `SlideOverDrawer` for quick config/setup | `/endpoints`, `/plugins`, `/marketplace` |
| **3. Tabbed Studio Hub** | Header + floating `.console-hub-tabs` segmented pill bar + `.console-glass-card` active panel + optional pill sub-toggles | `/ai`, `/plugins?tab=...` |
| **4. Split Master-Detail / IM** | Flush height-locked 2- or 3-column workspace (list rail + main canvas + optional inspector) | `/sandbox`, `/agent/sessions`, `/files`, `/database` |
| **5. Structured Settings** | Left category rail + right `.console-glass-card` form sections with inline validation & save bar | `/config`, `/env` |
| **6. Operational Stream / Table** | Compact `.console-glass-pill` toolbar (level/type filters + search) + clean hairline glass table/log stream | `/logs`, `/introspection`, `/agent/replay` |

---

## 5. Core Reusable Component Catalog

| Component | Path | Usage Rule |
|-----------|------|------------|
| `PageShell` + `PageHeader` | `components/PageShell.tsx`, `PageHeader.tsx` | Standard page frame; max 2 header actions (1 secondary glass pill, 1 primary dark-slate CTA). |
| `SlideOverDrawer` | `components/ui/drawer.tsx` | Right-hand floating glass inspector (`max-w-lg` or `max-w-xl`); always supports `Escape`, backdrop click, and sticky footer actions. |
| `BotAccountCard` | `components/BotAccountCard.tsx` | Unified bot identity card (48×48 squircle avatar + online dot + pastel corner aura + status + duration + `↑ sent / ↓ received`). Never fabricates `0` when Host omits stats. |
| `SystemRingGauges` | `components/SystemRingGauges.tsx` | 3-ring CPU/RAM/Node gradient gauges + rolling SVG area spline + 2×2 capability mini-tiles. |
| `FirstRunChecklist` | `components/FirstRunChecklist.tsx` | Dismissible 3-step onboarding card for new users. |
| `.console-hub-tabs` / `.console-glass-pill` | `shell.css` | Segmented pill tabs and status filter bars with `role="tablist"` / `aria-selected`. |

---

## 6. Quality & Engineering Guardrails

1. **Zero Fabricated Data**: Unknown or omitted Host metrics render `—` or omit the optional row — never fake `0%`, `0`, or stale success states.
2. **Scope Isolation**: Any page calling Host REST/RPC MUST subscribe to `useInboxCacheScope()` and guard async responses with a request sequence ref so Host/Credential switches clear stale state immediately.
3. **100% i18n Coverage**: Every user-visible string MUST use `i18n.t(...)` with a matching entry in `console-ui/src/i18n/messages.en.mjs` (enforced by `tests/localization.test.mjs`).
4. **Accessibility & Motion**: Full keyboard focus rings (`focus-visible:ring-2`), proper ARIA roles, `prefers-reduced-motion` support, and native `<Link>` for navigation destinations.

---

## 7. Data Display, Forms, Overlays & Micro-Feedback Spec (Boards 03 & 04)

### 7.1 Glass Data Tables (`.console-glass-table`)
- **Container**: `.console-glass-card overflow-hidden` (no outer sharp borders).
- **Header Row**: Sticky translucent header (`bg-background/55 backdrop-blur-md`), `12px` muted medium text, subtle hairline bottom border (`border-foreground/[0.07]`), optional sort chevron.
- **Body Rows**: `min-h-12`, crisp hairline dividers, smooth hover tint (`hover:bg-foreground/[0.03]` light / `hover:bg-white/[0.03]` dark), monospace IDs (`font-mono text-xs`), `tabular-nums` for metrics, right-aligned ghost action icons.
- **Footer**: Compact count summary (`共 N 条`) on left, pill pagination (`< 1 2 3 >`) on right. Empty table uses a centered calm empty-state block inside the card.

### 7.2 Structured Lists
- Hairline-divided rows inside `.console-glass-card` (`divide-y divide-foreground/[0.06]`).
- Standard row anatomy: `36–40px` icon/avatar squircle on left → title + 1-line muted subtitle in middle → status pill + explicit quick action (`快速配置` / toggle switch) + native `<Link>` chevron on right.
- Selected row uses soft indigo tint (`bg-primary/[0.07]`) + subtle left accent or checkmark.

### 7.3 Structured Forms
- Group related fields inside `.console-glass-card p-5` sections with clear `14px` section headings.
- Labels sit above inputs (`12px font-medium`), required fields marked cleanly with `*`, helper text `12px text-muted-foreground`.
- Environment variable references render with a monospace pill badge (`${ENV_NAME}`) without expanding secrets.
- Validation errors use a crisp rose border (`border-destructive/70`) + concise inline error message directly below the field (never `window.alert()`).
- **Sticky Unsaved Bar**: When dirty, show a floating frosted glass bar at the bottom (`amber dot · 有 N 项未保存更改` + `撤销` ghost + `保存配置` dark-slate CTA).

### 7.4 Dialogs, Drawers & Action Panels
- **Standard & Destructive Dialogs**: Centered elevated frosted glass (`rounded-[22px]`, `backdrop-blur-2xl`, deeper shadow `0 24px 56px rgba(15,23,42,0.14)`), blurred scrim (`rgba(15,23,42,0.22)`), max-width `440px`, clear title + 1-line impact description + right-aligned `取消` + `确认` (dark-slate for standard, solid rose for destructive).
- **Floating Slide-Over Drawer (`SlideOverDrawer`)**: Right-hand floating `22px` rounded glass panel (`sm:m-3 sm:h-[calc(100dvh-1.5rem)]`), sticky header with `×`, scrollable body, sticky glass footer. Always dismisses on `Escape` and scrim click.
- **Action Panels & Popover Menus**:
  - `⌘K` Command Center: Floating frosted palette (`max-w-lg`, `rounded-[22px]`), grouped results with `开发者` badges, footer keyboard legend (`↑↓ 选择 · ↵ 打开 · Esc 关闭`).
  - Context / Dropdown Menus: Frosted glass (`rounded-2xl`, `p-1.5`), hairline dividers between normal and destructive items.

### 7.5 Toasts & Tooltips
- **Toast Notifications**: Floating frosted glass pills stacked top-right/bottom-right with semantic icon (`emerald` success, `sky` info, `amber` warning, `rose` error) and optional compact action link (`重试` / `去处理`). Auto-dismiss info/success in 4s; keep errors dismissible.
- **Tooltips**: Compact high-contrast charcoal pill (`#18181B` text white, `rounded-lg`, `12px`) with optional `<kbd>` shortcut chip (`⌘B`, `⌘K`), `120ms` open delay, never used for essential instructions on mobile.
