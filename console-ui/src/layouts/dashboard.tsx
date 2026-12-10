import { routeLabel } from '../i18n/navigation'
import { LanguageSelect } from '../components/LanguageSelect'
import { useI18n } from '../i18n'
import { useMemo, useRef, useState, useEffect, useLayoutEffect, useSyncExternalStore } from "react"
import { Outlet, Link, useLocation, matchPath } from "react-router-dom"
import { Menu, X, ChevronRight, ChevronDown, PanelLeftClose, PanelLeftOpen, Code2, Pin, PinOff, SlidersHorizontal } from "lucide-react"
import { cn, type ConsoleRouteRecord } from "@zhin.js/client"
import { useConsoleConnected } from "../hooks/use-console-connected"
import { app } from "../utils/console-client"
import { getSidebarLucideIcon } from "../components/sidebarMenuIcons"
import { ThemeToggle } from "../components/ThemeToggle"
import { UserMenu } from "../components/UserMenu"
import { Button, buttonVariants } from "../components/ui/button"
import { ScrollArea } from "../components/ui/scroll-area"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip"
import { signOut } from "../utils/console-auth-api"
import { principalLabel } from "../utils/console-auth-model.mjs"
import { useConsoleSession } from "../hooks/use-console-session"
import { useConsoleAccess } from "../hooks/use-console-access"
import { OnboardingBanner } from "../components/onboarding-banner"
import { InstanceUnavailableBanner } from "../components/InstanceUnavailableBanner"
import { ConnectionIndicator } from "../components/ConnectionIndicator"
import { CONSOLE_PATHS } from "../console-routes.mjs"
import { canSeeRoute } from "../navigation-sections.mjs"
import { ConsoleCommandCenter } from "../components/ConsoleCommandCenter"
import { LogPanel, LogPanelButton, useLogPanelLayout } from "../components/log-panel/LogPanel"
import { AttentionBadge } from "../pages/attention/AttentionBadge"
import {
  COLLAPSED_BY_DEFAULT_NAV_GROUPS,
  FOOTER_NAV_GROUP_ORDER,
  NAV_GROUP_ORDER,
  NAV_GROUPS,
  isDeveloperRoute,
} from "../navigation-taxonomy"
import "./workspace-navigation.css"
import { resolveNavigationLocation } from "../navigation-location.mjs"
import { useIsMobile } from '../hooks/useIsMobile'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { getPluginOwnerForPath, usePinnedPluginPages } from '../utils/plugin-pages'
import { isDemoMode } from '../utils/demo-mode'

const DEFAULT_VISIBLE_UNPINNED_PLUGIN_PAGES = 0

const EXPANDED_GROUPS_KEY = "zhin.console.nav.expanded-groups"
const SIDEBAR_COLLAPSED_KEY = "zhin.console.nav.collapsed"

function readSidebarOpen(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) !== "1"
  } catch {
    return true
  }
}

function writeSidebarOpen(open: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, open ? "0" : "1")
  } catch {
    // Storage may be unavailable (private mode); the preference lasts for this session.
  }
}

function readExpandedGroups(): Set<string> {
  try {
    const raw = window.localStorage.getItem(EXPANDED_GROUPS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [])
  } catch {
    return new Set()
  }
}

function writeExpandedGroups(groups: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(EXPANDED_GROUPS_KEY, JSON.stringify([...groups]))
  } catch {
    // Storage may be unavailable (private mode); folding still works for this session.
  }
}

function readCurrentTheme(): 'light' | 'dark' {
  try {
    const root = typeof document !== 'undefined' ? document.documentElement : null
    if (root?.classList?.contains('dark')) return 'dark'
    if (root?.classList?.contains('light')) return 'light'
    const stored = window.localStorage.getItem('theme')
    if (stored === 'dark' || stored === 'light') return stored
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark'
  } catch {
    // Ignore storage/media errors in restricted environments.
  }
  return 'light'
}

function SidebarMenuIcon({ icon }: { icon?: React.ReactNode | string }) {
  if (icon == null) return null
  if (typeof icon === "string") {
    const Cmp = getSidebarLucideIcon(icon)
    return <Cmp className="w-4 h-4" />
  }
  return <>{icon}</>
}

export default function DashboardLayout() {
  const i18n = useI18n()
  const location = useLocation()
  const isMobile = useIsMobile()
  const [developerMode, setDeveloperMode] = useDeveloperMode()
  const [theme, setTheme] = useState<'light' | 'dark'>(readCurrentTheme)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(readSidebarOpen)
  const mainRef = useRef<HTMLElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const connected = useConsoleConnected()
  const access = useConsoleAccess()
  const { me } = useConsoleSession()
  const accountLabel = principalLabel(me, i18n.t)

  const showLabels = isMobile || desktopSidebarOpen
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(readExpandedGroups)
  const [pluginPagesExpanded, setPluginPagesExpanded] = useState(false)
  const { configured: pinsConfigured, isPinned, togglePin } = usePinnedPluginPages()

  const toggleGroup = (groupName: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupName)) next.delete(groupName)
      else next.add(groupName)
      writeExpandedGroups(next)
      return next
    })
  }

  const toggleSidebar = () => {
    if (isMobile) {
      setMobileNavOpen((prev) => !prev)
      return
    }
    setDesktopSidebarOpen((prev) => {
      const next = !prev
      writeSidebarOpen(next)
      return next
    })
  }

  const routes = useSyncExternalStore(
    app.subscribe,
    () => app.getRoutes(),
  )

  const menuRoutes = useMemo(() => {
    return routes
      .filter((r) => !r.meta?.hideInMenu && canSeeRoute(r, access))
      .sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
  }, [routes, access])

  const developerRoutes = useMemo(() => {
    return menuRoutes
      .filter((r) => isDeveloperRoute(r))
      .sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
  }, [menuRoutes])

  const menuByGroup = useMemo(() => {
    const map = new Map<string, ConsoleRouteRecord[]>()
    for (const r of menuRoutes) {
      if (isDeveloperRoute(r)) continue
      const g = r.meta?.group ?? NAV_GROUPS.PLUGINS
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(r)
    }
    for (const [, items] of map) {
      items.sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
    }
    return map
  }, [menuRoutes])

  const navigation = useMemo(
    () => resolveNavigationLocation(routes, location.pathname, (pattern, pathname) => matchPath({ path: pattern, end: true }, pathname) !== null, i18n.locale),
    [location.pathname, routes, i18n],
  )
  const contentFullWidth = Boolean(navigation.current?.meta?.fullWidth)
  const contentFlush =
    navigation.current?.path === '/:adapter/:endpointId' ||
    navigation.current?.path === '/endpoints/:adapter/:endpointId'

  const orderedGroups = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const g of NAV_GROUP_ORDER) {
      if (menuByGroup.has(g) && menuByGroup.get(g)!.length) {
        out.push(g)
        seen.add(g)
      }
    }
    for (const g of menuByGroup.keys()) {
      if (!seen.has(g) && menuByGroup.get(g)!.length) out.push(g)
    }
    return out
  }, [menuByGroup])

  const primaryGroups = orderedGroups.filter((group) => !FOOTER_NAV_GROUP_ORDER.some((footerGroup) => footerGroup === group))
  const settingsRoutes = menuByGroup.get(NAV_GROUPS.SETTINGS) ?? []
  const isOnDeveloperRoute = Boolean(
    (navigation.current && isDeveloperRoute(navigation.current))
    || (navigation.visible && isDeveloperRoute(navigation.visible)),
  )
  const showDeveloperSection = developerRoutes.length > 0 && (developerMode || isOnDeveloperRoute)

  const currentLabel = navigation.current ? routeLabel(navigation.current, i18n.locale) : isDemoMode() ? i18n.t("在线 Demo") : i18n.t("总览")
  const groupLabel = i18n.t(navigation.group)
  const parentLabel = navigation.parent ? routeLabel(navigation.parent, i18n.locale) : null
  const endpointRouteMatch = useMemo(() => {
    if (navigation.current?.path !== '/:adapter/:endpointId') return null
    const matched = matchPath({ path: '/:adapter/:endpointId', end: true }, location.pathname)
    const adapter = matched?.params.adapter
    const endpointId = matched?.params.endpointId
    if (!adapter || !endpointId) return null
    const adapterPath = `/${encodeURIComponent(adapter)}`
    const adapterRoute = routes.find((r) => r.path === adapterPath || r.path === `/${adapter}`)
    return {
      adapterPath: adapterRoute?.path ?? adapterPath,
      adapterLabel: adapterRoute ? routeLabel(adapterRoute, i18n.locale) : adapter,
      endpointId,
    }
  }, [navigation.current?.path, location.pathname, routes, i18n.locale])
  const currentPluginOwner = useMemo(
    () => getPluginOwnerForPath(location.pathname),
    [location.pathname, routes],
  )
  const currentPathPinned = currentPluginOwner ? isPinned(location.pathname) : false

  // The docked log panel is non-modal (the page stays interactive); only the phone sheet makes the page inert.
  const logPanel = useLogPanelLayout()
  const pageInert = (isMobile && mobileNavOpen) || logPanel.modal

  useEffect(() => {
    setMobileNavOpen(false)
  }, [location.pathname])

  useEffect(() => {
    const root = typeof document !== 'undefined' ? document.documentElement : null
    if (!root || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => {
      const next: 'light' | 'dark' = root.classList?.contains('dark') ? 'dark' : 'light'
      setTheme((prev) => (prev === next ? prev : next))
    })
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const toggleTheme = () => {
    const next: 'light' | 'dark' = readCurrentTheme() === 'dark' ? 'light' : 'dark'
    try {
      const root = typeof document !== 'undefined' ? document.documentElement : null
      root?.classList?.remove('light', 'dark')
      root?.classList?.add(next)
      window.localStorage.setItem('theme', next)
    } catch {
      // Ignore storage errors in restricted environments.
    }
    setTheme(next)
  }

  const toggleLocale = () => {
    i18n.setLocale(i18n.locale === 'zh-CN' ? 'en' : 'zh-CN')
  }

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
    window.scrollTo({ top: 0 })
  }, [location.pathname])

  useEffect(() => {
    if (!isMobile || !mobileNavOpen) return
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setMobileNavOpen(false)
    }
    sidebarRef.current?.querySelector<HTMLElement>("button, a")?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener("keydown", onKeyDown)
      mobileMenuButtonRef.current?.focus()
    }
  }, [isMobile, mobileNavOpen])

  const renderNavLink = (route: ConsoleRouteRecord, itemKey: string) => {
    const isActive = navigation.visible?.path === route.path
    const label = routeLabel(route, i18n.locale)
    const link = (
      <Link
        key={itemKey}
        to={route.path}
        aria-current={isActive ? "page" : undefined}
        aria-label={showLabels ? undefined : label}
        onClick={() => {
          if (isMobile) setMobileNavOpen(false)
        }}
        className={cn("console-nav-item", isActive && "is-active")}
      >
        <span className="console-nav-icon">
          <SidebarMenuIcon icon={route.icon} />
        </span>
        {showLabels && <span className="truncate">{label}</span>}
      </Link>
    )
    if (showLabels) return link
    return (
      <Tooltip key={itemKey} delayDuration={120}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right" sideOffset={10}>{label}</TooltipContent>
      </Tooltip>
    )
  }

  const devModeToggle = (
    <button
      type="button"
      role="switch"
      aria-checked={developerMode}
      aria-label={i18n.t("开发者模式")}
      title={!showLabels ? i18n.t("开发者模式") : undefined}
      onClick={() => setDeveloperMode(!developerMode)}
      className={cn("console-nav-item console-secondary-trigger", developerMode && "text-foreground")}
    >
      <span className="console-nav-icon">
        <Code2 className="w-4 h-4" />
      </span>
      {showLabels ? (
        <>
          <span className="min-w-0 flex-1 truncate text-left">{i18n.t("开发者模式")}</span>
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors p-0.5",
              developerMode
                ? "bg-primary border-primary justify-end"
                : "bg-muted border-border justify-start",
            )}
          >
            <span
              className={cn(
                "block h-2.5 w-2.5 rounded-full transition-colors",
                developerMode ? "bg-primary-foreground" : "bg-muted-foreground/70",
              )}
            />
          </span>
        </>
      ) : null}
    </button>
  )

  return (
    <div className="console-app-shell flex h-[100dvh] bg-background overflow-hidden" data-wide={contentFullWidth ? "true" : undefined}>
      <a href="#console-main-content" className="console-skip-link">{i18n.t("跳到主要内容")}</a>

      {isMobile ? (
        <button
          type="button"
          className={cn("console-nav-scrim", mobileNavOpen && "is-open")}
          aria-label={i18n.t("关闭菜单")}
          aria-hidden={!mobileNavOpen}
          tabIndex={mobileNavOpen ? 0 : -1}
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <aside
        className={cn(
          "console-sidebar",
          isMobile ? cn("is-mobile", mobileNavOpen && "is-open") : !desktopSidebarOpen && "is-collapsed",
        )}
        ref={sidebarRef}
        aria-hidden={isMobile && !mobileNavOpen}
        inert={isMobile && !mobileNavOpen}
      >
        <div className="console-sidebar-header">
          <Link to="/" className="console-sidebar-brand" aria-label={isDemoMode() ? "Zhin.js Demo" : "Zhin.js"}>
            <span className="console-brand-mark" aria-hidden="true"><span>Z</span></span>
            {showLabels && (
              <span className="console-sidebar-brand-text">
                <span className="flex items-center gap-1.5 min-w-0">
                  <strong>{isDemoMode() ? "Zhin.js Demo" : "Zhin.js"}</strong>
                  {developerMode ? (
                    <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium leading-none bg-muted text-muted-foreground border border-border shrink-0">
                      {i18n.t("开发者")}
                    </span>
                  ) : null}
                </span>
                <small>{isDemoMode() ? i18n.t("零安装 Sandbox") : i18n.t("Bot 工作台")}</small>
              </span>
            )}
          </Link>
          {isMobile ? (
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0"
              onClick={() => setMobileNavOpen(false)}
              aria-label={i18n.t("关闭菜单")}
            >
              <X className="h-4 w-4" />
            </Button>
          ) : null}
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <div className="pb-4">
            <nav className="console-sidebar-nav" aria-label={i18n.t("主导航")}>
              {primaryGroups.map((groupName) => {
                const items = menuByGroup.get(groupName) ?? []
                if (!items.length) return null
                const collapsible = COLLAPSED_BY_DEFAULT_NAV_GROUPS.includes(groupName)
                const open = !collapsible || !showLabels || expandedGroups.has(groupName) || navigation.group === groupName
                const showGroupLabel = groupName !== NAV_GROUPS.PLUGINS
                  && items.length > 1
                  && !items.some((route) => routeLabel(route, i18n.locale) === i18n.t(groupName))

                let visibleItems = items
                let extraPluginItems: ConsoleRouteRecord[] = []
                let hiddenPluginPageCount = 0
                if (groupName === NAV_GROUPS.PLUGINS) {
                  const coreItems = items.filter((route) => route.path === '/plugins')
                  const customItems = items.filter((route) => route.path !== '/plugins')
                  let unpinnedShown = 0
                  const collapsedCustomSet = new Set<ConsoleRouteRecord>()
                  const collapsedCustomItems = customItems.filter((route) => {
                    const isRouteSelected = navigation.visible?.path === route.path
                    if (isPinned(route.path) || isRouteSelected) {
                      collapsedCustomSet.add(route)
                      return true
                    }
                    if (!pinsConfigured && unpinnedShown < DEFAULT_VISIBLE_UNPINNED_PLUGIN_PAGES) {
                      unpinnedShown += 1
                      collapsedCustomSet.add(route)
                      return true
                    }
                    return false
                  })
                  extraPluginItems = customItems.filter((route) => !collapsedCustomSet.has(route))
                  hiddenPluginPageCount = extraPluginItems.length
                  visibleItems = [...coreItems, ...collapsedCustomItems]
                }

                const togglePluginPagesLabel = pluginPagesExpanded
                  ? i18n.t("收起")
                  : i18n.t("更多 (+{0})", [hiddenPluginPageCount])

                return (
                  <div key={i18n.t(groupName)} className="console-nav-group">
                    {showLabels ? collapsible ? (
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => toggleGroup(groupName)}
                        className="console-nav-group-label is-toggle"
                      >
                        {i18n.t(groupName)}
                        <ChevronRight className={cn("console-nav-group-chevron", open && "is-open")} aria-hidden="true" />
                      </button>
                    ) : showGroupLabel ? (
                      <div className="console-nav-group-label">{i18n.t(groupName)}</div>
                    ) : null : (collapsible || items.length > 1) ? (
                      <div className="console-nav-group-rule" aria-hidden="true" />
                    ) : null}
                    {open && visibleItems.map((route, index) => renderNavLink(route, route.path || `menu-item-${i18n.t(groupName)}-${index}`))}
                    {open && pluginPagesExpanded && extraPluginItems.length > 0 ? (
                      <div className="console-nav-collapse-panel">
                        {extraPluginItems.map((route, index) => renderNavLink(route, route.path || `menu-extra-${i18n.t(groupName)}-${index}`))}
                      </div>
                    ) : null}
                    {open && hiddenPluginPageCount > 0 ? (
                      showLabels ? (
                        <button
                          type="button"
                          aria-expanded={pluginPagesExpanded}
                          onClick={() => setPluginPagesExpanded((prev) => !prev)}
                          className="console-nav-item console-secondary-trigger text-xs text-muted-foreground hover:text-foreground"
                        >
                          <span className="console-nav-icon">
                            <ChevronDown
                              className={cn("w-4 h-4 console-nav-more-chevron", pluginPagesExpanded && "is-open")}
                              aria-hidden="true"
                            />
                          </span>
                          <span className="truncate">{togglePluginPagesLabel}</span>
                        </button>
                      ) : (
                        <Tooltip delayDuration={120}>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-expanded={pluginPagesExpanded}
                              aria-label={togglePluginPagesLabel}
                              onClick={() => setPluginPagesExpanded((prev) => !prev)}
                              className="console-nav-item console-secondary-trigger text-muted-foreground hover:text-foreground"
                            >
                              <span className="console-nav-icon">
                                <ChevronDown
                                  className={cn("w-4 h-4 console-nav-more-chevron", pluginPagesExpanded && "is-open")}
                                  aria-hidden="true"
                                />
                              </span>
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="right" sideOffset={10}>{togglePluginPagesLabel}</TooltipContent>
                        </Tooltip>
                      )
                    ) : null}
                  </div>
                )
              })}
            </nav>

            {showDeveloperSection ? (
              <nav
                className="console-sidebar-nav pt-3 border-t border-sidebar-border"
                aria-label={i18n.t("开发者工具")}
              >
                <div className="console-nav-group">
                  {showLabels ? (
                    <div className="console-nav-group-label">{i18n.t("开发者工具")}</div>
                  ) : null}
                  {developerRoutes.map((route, index) => renderNavLink(route, route.path || `dev-item-${index}`))}
                </div>
              </nav>
            ) : null}
          </div>
        </ScrollArea>

        <nav className="console-sidebar-secondary" aria-label={i18n.t("设置与开发者模式")}>
          {settingsRoutes.map((route, index) => renderNavLink(route, route.path || `settings-item-${index}`))}
          {showLabels ? devModeToggle : (
            <Tooltip delayDuration={120}>
              <TooltipTrigger asChild>{devModeToggle}</TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>{i18n.t("开发者模式")}</TooltipContent>
            </Tooltip>
          )}
        </nav>

        <div className="console-sidebar-footer">
          <span
            className={cn("console-connection-state", connected ? "is-online" : "is-offline")}
            title={connected ? i18n.t("Console 实时事件已连接") : i18n.t("Console 实时事件未连接")}
            aria-label={connected ? i18n.t("Console 实时事件已连接") : i18n.t("Console 实时事件未连接")}
            role="status"
          >
            <span aria-hidden="true" />
            {showLabels ? <span>{connected ? i18n.t("实时事件已连接") : i18n.t("实时事件未连接")}</span> : null}
          </span>
          {!isMobile ? (
            <button
              type="button"
              className="console-sidebar-collapse"
              onClick={toggleSidebar}
              aria-label={desktopSidebarOpen ? i18n.t("收起侧边栏") : i18n.t("展开侧边栏")}
              aria-expanded={desktopSidebarOpen}
              title={desktopSidebarOpen ? i18n.t("收起侧边栏") : i18n.t("展开侧边栏")}
            >
              {desktopSidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
            </button>
          ) : null}
        </div>
      </aside>

      <div className="flex flex-col flex-1 overflow-hidden min-w-0 w-full" inert={pageInert}>
        <header className="console-topbar">
          <div className="console-topbar-location flex items-center gap-2 min-w-0">
            {isMobile ? (
              <Button
                variant="ghost"
                size="icon"
                ref={mobileMenuButtonRef}
                onClick={toggleSidebar}
                aria-label={mobileNavOpen ? i18n.t("关闭菜单") : i18n.t("打开菜单")}
                aria-expanded={mobileNavOpen}
              >
                <Menu className="h-5 w-5" />
              </Button>
            ) : null}
            <nav aria-label={i18n.t("当前位置")} className="console-breadcrumb">
              {endpointRouteMatch ? (
                <>
                  {navigation.parent && parentLabel ? (
                    <>
                      <Link className="console-breadcrumb-link" to={navigation.parent.path}>{parentLabel}</Link>
                      <ChevronRight aria-hidden="true" className="console-breadcrumb-sep" />
                    </>
                  ) : null}
                  <Link className="console-breadcrumb-link" to={endpointRouteMatch.adapterPath}>{endpointRouteMatch.adapterLabel}</Link>
                  <ChevronRight aria-hidden="true" className="console-breadcrumb-sep" />
                  <span aria-current="page" className="console-breadcrumb-current">{endpointRouteMatch.endpointId}</span>
                </>
              ) : (
                <>
                  {groupLabel !== currentLabel && groupLabel !== parentLabel ? <><span className="console-breadcrumb-group">{groupLabel}</span><ChevronRight aria-hidden="true" className="console-breadcrumb-sep" /></> : null}
                  {navigation.parent && parentLabel !== currentLabel ? <><Link className="console-breadcrumb-link" to={navigation.parent.path}>{parentLabel}</Link><ChevronRight aria-hidden="true" className="console-breadcrumb-sep" /></> : null}
                  <span aria-current="page" className="console-breadcrumb-current">{currentLabel}</span>
                </>
              )}
            </nav>
          </div>

          <div className="console-topbar-search">
            <ConsoleCommandCenter
              routes={routes}
              onToggleTheme={toggleTheme}
              theme={theme}
              onToggleDeveloperMode={() => setDeveloperMode(!developerMode)}
              developerMode={developerMode}
              onToggleLocale={toggleLocale}
            />
          </div>

          <div className="console-topbar-actions">
            {isDemoMode() ? (
              <>
                <a
                  href="https://zhin.js.org/getting-started/first-run"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "console-topbar-link text-xs h-8 px-2.5")}
                >
                  <span className="sm:hidden">{i18n.t("部署")}</span>
                  <span className="hidden sm:inline">{i18n.t("部署到本机")}</span>
                </a>
                <a
                  href="https://zhin.js.org/adapters/icqq"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "console-topbar-link text-xs h-8 px-2.5 hidden lg:inline-flex")}
                >
                  {i18n.t("接 QQ Bot")}</a>
                <span className="console-topbar-divider" aria-hidden="true" />
              </>
            ) : null}
            {currentPluginOwner ? (
              <div className="inline-flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-pressed={currentPathPinned}
                  aria-label={currentPathPinned ? i18n.t("已固定") : i18n.t("固定到侧栏")}
                  title={currentPathPinned ? i18n.t("已固定") : i18n.t("固定到侧栏")}
                  onClick={() => togglePin(location.pathname)}
                  className={cn(
                    "console-glass-pill h-8 gap-1.5 px-2.5 text-xs font-medium transition-colors cursor-pointer shrink-0",
                    currentPathPinned
                      ? "text-primary border-primary/30 bg-primary/10 dark:bg-primary/15"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {currentPathPinned ? (
                    <PinOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Pin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {currentPathPinned ? i18n.t("已固定") : i18n.t("固定到侧栏")}
                  </span>
                </button>
                {currentPluginOwner.instanceKey && currentPluginOwner.instanceKey !== 'root' ? (
                  <Link
                    to={`/plugins/${encodeURIComponent(currentPluginOwner.instanceKey)}`}
                    aria-label={i18n.t("插件详情")}
                    title={i18n.t("插件详情")}
                    className="console-glass-pill h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors no-underline shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">{i18n.t("插件详情")}</span>
                  </Link>
                ) : null}
              </div>
            ) : null}
            <LogPanelButton />
            <AttentionBadge />
            <ConnectionIndicator />
            <LanguageSelect />
            <ThemeToggle />
            {!isDemoMode() ? (
              <UserMenu
                accountLabel={accountLabel}
                accountHref={me?.user ? CONSOLE_PATHS.account : undefined}
                onSignOut={() => { void signOut(me) }}
              />
            ) : null}
          </div>
        </header>

        <main
          id="console-main-content"
          ref={mainRef}
          className={cn(
            "console-main flex-1 min-h-0 overflow-y-auto overflow-x-hidden",
            contentFlush && "p-0",
          )}
        >
          <div
            className={cn(
              "mx-auto w-full min-w-0",
              contentFlush ? "h-full max-w-none" : contentFullWidth ? "max-w-none" : "console-content-frame",
            )}
          >
            {!contentFlush ? <InstanceUnavailableBanner /> : null}
            {!contentFlush ? <OnboardingBanner /> : null}
            <div key={location.pathname} className={cn("console-route-view", contentFlush && "h-full")}>
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      {/* Mounted once for every page; opened from the top bar, Ctrl + `, the command center or openLogPanel(). */}
      <LogPanel />
    </div>
  )
}
