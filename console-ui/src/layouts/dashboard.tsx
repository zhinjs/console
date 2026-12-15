import { routeLabel } from '../i18n/navigation'
import { useI18n } from '../i18n'
import { useMemo, useRef, useState, useEffect, useLayoutEffect, useSyncExternalStore } from "react"
import { Outlet, Link, useLocation, matchPath } from "react-router-dom"
import { Menu, X, ChevronRight, ChevronDown, PanelLeftClose, PanelLeftOpen, Code2, Pin, PinOff, SlidersHorizontal, Radio } from "lucide-react"
import {
  Button,
  cn,
  CONSOLE_PRODUCT_NAME,
  ScrollArea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@zhin.js/console-ui"
import { type ConsoleRouteRecord } from "@zhin.js/client"
import { useConsoleConnected } from "../hooks/use-console-connected"
import { app } from "../utils/console-client"
import { getSidebarLucideIcon } from "../components/sidebarMenuIcons"
import { UserMenu } from "../components/UserMenu"
import { signOut } from "../utils/console-auth-api"
import { principalLabel } from "../utils/console-auth-model.mjs"
import { useConsoleSession } from "../hooks/use-console-session"
import { useConsoleAccess } from "../hooks/use-console-access"
import { useTheme } from "../hooks/useTheme"
import { OnboardingBanner } from "../components/onboarding-banner"
import { InstanceUnavailableBanner } from "../components/InstanceUnavailableBanner"
import { ConnectionIndicator } from "../components/ConnectionIndicator"
import { CONSOLE_PATHS, LEGACY_ROUTE_REDIRECTS, isPluginPageRedirect } from "../console-routes.mjs"
import { objectPageOwnsBreadcrumb, parseScopePath, scopeHref } from "../scope/scope-tree.mjs"
import { canSeeRoute, deniedRoutePermissions } from "../navigation-sections.mjs"
import { ConsoleCommandCenter } from "../components/ConsoleCommandCenter"
import { LogPanel, LogPanelButton, useLogPanelLayout } from "../components/log-panel/LogPanel"
import { AttentionBadge } from "../pages/attention/AttentionBadge"
import { StatusState } from "../components/StatusState"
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
import { getAdapterWorkbenchRevision, listAdapterWorkbenches, subscribeAdapterWorkbenches } from '../plugin-pages.mjs'
import { getPluginOwnerForPath, usePinnedPluginPages } from '../utils/plugin-pages'

const DEFAULT_VISIBLE_UNPINNED_PLUGIN_PAGES = 0

const EXPANDED_GROUPS_KEY = "zhin.console.nav.expanded-groups"
const SIDEBAR_COLLAPSED_KEY = "zhin.console.nav.collapsed"
const CHANNELS_SUBMENU_COLLAPSED_KEY = "zhin.console.nav.channels-collapsed"

function readChannelsSubmenuOpen(): boolean {
  try {
    return window.localStorage.getItem(CHANNELS_SUBMENU_COLLAPSED_KEY) !== "1"
  } catch {
    return true
  }
}

function writeChannelsSubmenuOpen(open: boolean): void {
  try {
    window.localStorage.setItem(CHANNELS_SUBMENU_COLLAPSED_KEY, open ? "0" : "1")
  } catch {
    // Storage may be unavailable (private mode); folding still works for this session.
  }
}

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

function SidebarMenuIcon({ icon }: { icon?: React.ReactNode | string }) {
  if (icon == null) return null
  if (typeof icon === "string") {
    const Cmp = getSidebarLucideIcon(icon)
    return <Cmp aria-hidden="true" />
  }
  return <>{icon}</>
}

export default function DashboardLayout() {
  const i18n = useI18n()
  const location = useLocation()
  const isMobile = useIsMobile()
  const [developerMode, setDeveloperMode] = useDeveloperMode()
  const { theme, toggleTheme } = useTheme()
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(readSidebarOpen)
  const mainRef = useRef<HTMLElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const toggleLocale = () => {
    i18n.setLocale(i18n.locale === 'zh-CN' ? 'en' : 'zh-CN')
  }
  const connected = useConsoleConnected()
  const access = useConsoleAccess()
  const { me } = useConsoleSession()
  const accountLabel = principalLabel(me, i18n.t)

  const showLabels = isMobile || desktopSidebarOpen
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(readExpandedGroups)
  const [channelsSubmenuOpen, setChannelsSubmenuOpen] = useState<boolean>(readChannelsSubmenuOpen)
  const [pluginPagesExpanded, setPluginPagesExpanded] = useState(false)
  const { configured: pinsConfigured, isPinned, togglePin } = usePinnedPluginPages()

  const toggleChannelsSubmenu = () => {
    setChannelsSubmenuOpen((prev) => {
      const next = !prev
      writeChannelsSubmenuOpen(next)
      return next
    })
  }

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

  const scopeOverviewPath = (CONSOLE_PATHS as { scope?: string }).scope ?? '/scope'

  const menuRoutes = useMemo(() => {
    return routes
      .filter((r) => !r.meta?.hideInMenu && r.path !== scopeOverviewPath && canSeeRoute(r, access))
      .sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
  }, [routes, access, scopeOverviewPath])

  const developerRoutes = useMemo(() => {
    return menuRoutes
      .filter((r) => isDeveloperRoute(r))
      .sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
  }, [menuRoutes])

  // Plugin tab routes planned by `planPluginRoute` (`/plugins/<plugin>/<page>`) have `hideInMenu: true`
  // for top-bar/section navigation, yet belong in the sidebar's expandable `更多 (+N)` / pinned list.
  const workbenchRevision = useSyncExternalStore(
    subscribeAdapterWorkbenches,
    getAdapterWorkbenchRevision,
    getAdapterWorkbenchRevision,
  )

  const pluginTabRoutes = useMemo(() => {
    return routes
      .filter((r) => {
        const tab = (r.meta as { pluginTab?: { kind?: string; hidden?: boolean } } | undefined)?.pluginTab
        return tab?.kind === 'tab' && !tab.hidden && canSeeRoute(r, access)
      })
      .sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
  }, [routes, access])

  const adapterWorkbenchRoutes = useMemo(() => {
    const items: ConsoleRouteRecord[] = []
    const seenHref = new Set<string>()
    const scopeAdapterPath = (CONSOLE_PATHS as { scopeAdapter?: string }).scopeAdapter ?? '/scope/:adapter'
    for (const r of routes) {
      const tab = (r.meta as { pluginTab?: { kind?: string; workbench?: boolean; hidden?: boolean; href?: string } } | undefined)?.pluginTab
      if (tab?.kind !== 'adapter' || tab.hidden || !tab.href) continue
      if (!canSeeRoute({ ...r, path: scopeAdapterPath }, access) || seenHref.has(tab.href)) continue
      seenHref.add(tab.href)
      items.push(r)
    }
    for (const wb of listAdapterWorkbenches(routes)) {
      const tab = (wb.route.meta as { pluginTab?: { hidden?: boolean; href?: string } } | undefined)?.pluginTab
      const href = tab?.href ?? `/scope/${encodeURIComponent(wb.adapterKey)}`
      if (tab?.hidden || seenHref.has(href)) continue
      if (!canSeeRoute({ ...wb.route, path: scopeAdapterPath }, access)) continue
      seenHref.add(href)
      items.push(wb.route as ConsoleRouteRecord)
    }
    return items.sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
  }, [routes, access, workbenchRevision])

  const menuByGroup = useMemo(() => {
    const map = new Map<string, ConsoleRouteRecord[]>()
    for (const r of menuRoutes) {
      if (isDeveloperRoute(r)) continue
      const g = r.meta?.group ?? NAV_GROUPS.PLUGINS
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(r)
    }
    for (const r of pluginTabRoutes) {
      const list = map.get(NAV_GROUPS.PLUGINS) ?? []
      if (!list.some((existing) => existing.path === r.path)) {
        list.push(r)
        map.set(NAV_GROUPS.PLUGINS, list)
      }
    }
    for (const r of adapterWorkbenchRoutes) {
      const list = map.get(NAV_GROUPS.ACCOUNTS) ?? []
      const targetPath = (r.meta as { pluginTab?: { href?: string } } | undefined)?.pluginTab?.href ?? r.path
      if (!list.some((existing) => ((existing.meta as { pluginTab?: { href?: string } } | undefined)?.pluginTab?.href ?? existing.path) === targetPath)) {
        list.push(r)
        map.set(NAV_GROUPS.ACCOUNTS, list)
      }
    }
    for (const [, items] of map) {
      items.sort((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
    }
    return map
  }, [menuRoutes, pluginTabRoutes, adapterWorkbenchRoutes])

  const navigation = useMemo(
    () => resolveNavigationLocation(routes, location.pathname, (pattern, pathname) => matchPath({ path: pattern, end: true }, pathname) !== null, i18n.locale),
    [location.pathname, routes, i18n],
  )
  const contentFullWidth = Boolean(navigation.current?.meta?.fullWidth)
  const isScopeChatTab =
    (navigation.current?.path === '/scope/:adapter/:endpoint' ||
      navigation.current?.path === '/scope/:adapter/:endpoint/:conversation') &&
    new URLSearchParams(location.search).get('tab') === 'chat'
  const scopeChatContext = useMemo(() => {
    if (!isScopeChatTab) return null
    const parsed = parseScopePath(location.pathname)
    if (!parsed?.ok) return null
    const { scope } = parsed
    if (scope.level !== 'endpoint' && scope.level !== 'conversation') return null
    if (!scope.adapter || !scope.endpoint) return null
    return { adapter: scope.adapter, endpoint: scope.endpoint }
  }, [isScopeChatTab, location.pathname])
  const contentFlush =
    navigation.current?.path === '/sandbox' ||
    navigation.current?.path === '/chat' ||
    navigation.current?.path === '/:adapter/:endpointId' ||
    navigation.current?.path === '/endpoints/:adapter/:endpointId' ||
    isScopeChatTab

  // A page reached by its address (link, bookmark, redirect) that the menu hides for this principal
  // shows the standard 无权限 panel instead of issuing refused reads. Redirects pass through.
  const deniedPermissions = navigation.current && !Object.hasOwn(LEGACY_ROUTE_REDIRECTS, navigation.current.path) && !isPluginPageRedirect(navigation.current.path)
    ? deniedRoutePermissions(navigation.current, access)
    : null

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

  const currentLabel = navigation.current ? routeLabel(navigation.current, i18n.locale) : i18n.t("总览")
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
    () => getPluginOwnerForPath(location.pathname, routes),
    [location.pathname, routes],
  )
  const currentPathPinned = currentPluginOwner ? isPinned(location.pathname) : false

  // The docked log panel is non-modal (the page stays interactive); only the phone sheet makes the page inert.
  const logPanel = useLogPanelLayout()
  const pageInert = (isMobile && mobileNavOpen) || logPanel.modal

  useEffect(() => {
    setMobileNavOpen(false)
  }, [location.pathname])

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

  const isOnChannelRoute = useMemo(() => {
    return adapterWorkbenchRoutes.some((wbRoute) => {
      const wbHref = (wbRoute.meta as { pluginTab?: { href?: string } } | undefined)?.pluginTab?.href ?? wbRoute.path
      return location.pathname === wbHref || location.pathname.startsWith(`${wbHref}/`)
    }) || /^\/scope\/[^/]+/.test(location.pathname)
  }, [adapterWorkbenchRoutes, location.pathname])

  const renderNavLink = (route: ConsoleRouteRecord, itemKey: string, options?: { isSubitem?: boolean }) => {
    const tabMeta = (route.meta as { pluginTab?: { kind?: string; workbench?: boolean; href?: string } } | undefined)?.pluginTab
    const targetPath = tabMeta?.kind === 'adapter' && tabMeta.href ? tabMeta.href : route.path
    const onPluginTab = pluginTabRoutes.some((tabRoute) => tabRoute.path === navigation.current?.path)
    const onAdapterChannel = adapterWorkbenchRoutes.some((wbRoute) => {
      const wbHref = (wbRoute.meta as { pluginTab?: { href?: string } } | undefined)?.pluginTab?.href ?? wbRoute.path
      return location.pathname === wbHref || location.pathname.startsWith(`${wbHref}/`)
    })
    const isChannelActive = tabMeta?.kind === 'adapter' && Boolean(tabMeta.href)
      && (location.pathname === targetPath || location.pathname.startsWith(`${targetPath}/`))
    const isActive = isChannelActive || (
      navigation.current?.path === route.path
      || (navigation.visible?.path === route.path && !onPluginTab && !onAdapterChannel)
    )
    const label = routeLabel(route, i18n.locale)
    const icon = route.icon ?? (options?.isSubitem ? 'Bot' : undefined)
    const link = (
      <Link
        key={itemKey}
        to={targetPath}
        aria-current={isActive ? "page" : undefined}
        aria-label={showLabels ? undefined : label}
        onClick={() => {
          if (isMobile) setMobileNavOpen(false)
        }}
        className={cn("console-nav-item", options?.isSubitem && "console-nav-subitem", isActive && "is-active")}
      >
        <span className="console-nav-icon">
          <SidebarMenuIcon icon={icon} />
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
        <Code2 aria-hidden="true" />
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
          <Link to="/" className="console-sidebar-brand" aria-label={CONSOLE_PRODUCT_NAME}>
            <span className="console-brand-mark" aria-hidden="true"><span>Z</span></span>
            {showLabels && (
              <span className="console-sidebar-brand-text">
                <span className="flex items-center gap-1.5 min-w-0">
                  <strong>Zhin.js</strong>
                  {developerMode ? (
                    <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium leading-none bg-muted text-muted-foreground border border-border shrink-0">
                      {i18n.t("开发者")}
                    </span>
                  ) : null}
                </span>
                <small>{i18n.t("Bot 工作台")}</small>
              </span>
            )}
          </Link>
          {isMobile ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              onClick={() => setMobileNavOpen(false)}
              aria-label={i18n.t("关闭菜单")}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <div className="pb-4">
            <nav className="console-sidebar-nav" aria-label={i18n.t("主导航")}>
              {primaryGroups.map((groupName) => {
                const items = menuByGroup.get(groupName) ?? []
                if (!items.length) return null

                if (groupName === NAV_GROUPS.ACCOUNTS) {
                  const channelsOpen = !showLabels || channelsSubmenuOpen || isOnChannelRoute
                  return (
                    <div key={i18n.t(groupName)} className="console-nav-group console-nav-submenu">
                      {showLabels ? (
                        <button
                          type="button"
                          aria-expanded={channelsOpen}
                          onClick={toggleChannelsSubmenu}
                          className={cn(
                            "console-nav-item console-nav-submenu-trigger",
                            isOnChannelRoute && !channelsOpen && "is-active",
                          )}
                        >
                          <span className="console-nav-icon">
                            <Radio aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-left">{i18n.t(groupName)}</span>
                          <ChevronRight
                            className={cn("console-nav-submenu-chevron", channelsOpen && "is-open")}
                            aria-hidden="true"
                          />
                        </button>
                      ) : (
                        <div className="console-nav-group-rule" aria-hidden="true" />
                      )}
                      {channelsOpen ? (
                        <div className={cn(showLabels && "console-nav-submenu-list")} role="group" aria-label={i18n.t(groupName)}>
                          {items.map((route, index) =>
                            renderNavLink(route, route.path || `channel-item-${index}`, { isSubitem: showLabels }),
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                }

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
                    const isRouteSelected = navigation.current?.path === route.path || navigation.visible?.path === route.path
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
                              className={cn("console-nav-more-chevron", pluginPagesExpanded && "is-open")}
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
                                  className={cn("console-nav-more-chevron", pluginPagesExpanded && "is-open")}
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
                className="console-sidebar-nav console-sidebar-dev-nav"
                aria-label={i18n.t("开发者工具")}
              >
                <div className="console-nav-group">
                  {showLabels ? (
                    <div className="console-nav-group-label">{i18n.t("开发者工具")}</div>
                  ) : (
                    <div className="console-nav-group-rule" aria-hidden="true" />
                  )}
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
              {desktopSidebarOpen ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
            </button>
          ) : null}
        </div>
      </aside>

      <div className="flex flex-col flex-1 overflow-hidden min-w-0 w-full" inert={pageInert}>
        <div className="console-topbar-chrome">
        <header className="console-topbar">
          <div className="console-topbar-location flex items-center gap-2 min-w-0">
            {isMobile ? (
              <Button
                variant="ghost"
                size="icon-sm"
                ref={mobileMenuButtonRef}
                onClick={toggleSidebar}
                aria-label={mobileNavOpen ? i18n.t("关闭菜单") : i18n.t("打开菜单")}
                aria-expanded={mobileNavOpen}
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </Button>
            ) : null}
            {scopeChatContext ? (
              <nav aria-label={i18n.t("当前位置")} className="console-breadcrumb">
                <Link
                  className="console-breadcrumb-link"
                  to={scopeHref({ level: 'adapter', adapter: scopeChatContext.adapter })}
                >
                  {scopeChatContext.adapter}
                </Link>
                <ChevronRight aria-hidden="true" className="console-breadcrumb-sep" />
                <Link
                  className="console-breadcrumb-link"
                  to={scopeHref({ level: 'endpoint', adapter: scopeChatContext.adapter, endpoint: scopeChatContext.endpoint })}
                  title={i18n.t("返回账号概览")}
                >
                  {scopeChatContext.endpoint}
                </Link>
                <ChevronRight aria-hidden="true" className="console-breadcrumb-sep" />
                <span aria-current="page" className="console-breadcrumb-current">{i18n.t("聊天")}</span>
              </nav>
            ) : navigation.current && !objectPageOwnsBreadcrumb(location.pathname) ? (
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
            ) : null}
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
            {developerMode ? (
              <Tooltip delayDuration={120}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setDeveloperMode(false)}
                    aria-label={i18n.t("开发者模式已开启，点击关闭")}
                    title={i18n.t("开发者模式已开启，点击关闭")}
                    className="console-dev-mode-pill"
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>DEV</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={8}>
                  {i18n.t("开发者模式已开启，点击关闭")}
                </TooltipContent>
              </Tooltip>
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
            <UserMenu
              accountLabel={accountLabel}
              accountHref={me?.user ? CONSOLE_PATHS.account : undefined}
              onSignOut={() => { void signOut(me) }}
            />
          </div>
        </header>
        </div>

        <main
          id="console-main-content"
          ref={mainRef}
          className={cn(
            "console-main flex-1 min-h-0",
            contentFlush ? "flex flex-col overflow-hidden" : "overflow-y-auto overflow-x-hidden",
          )}
        >
          <div
            className={cn(
              "console-main-inner mx-auto w-full min-w-0",
              contentFlush ? "is-flush flex h-full min-h-0 max-w-none flex-col overflow-hidden" : contentFullWidth ? "max-w-none" : "console-content-frame",
            )}
          >
            {!contentFlush ? <InstanceUnavailableBanner /> : null}
            {!contentFlush ? <OnboardingBanner /> : null}
            <div key={location.pathname} className={cn("console-route-view", contentFlush && "flex h-full min-h-0 flex-1 flex-col overflow-hidden")}>
              {deniedPermissions ? <StatusState kind="forbidden" permissions={deniedPermissions} /> : <Outlet />}
            </div>
          </div>
        </main>
      </div>

      {/* Mounted once for every page; opened from the top bar, Ctrl + `, the command center or openLogPanel(). */}
      <LogPanel />
    </div>
  )
}
