import { resolveSectionId, sectionById } from './navigation-sections.mjs'
import { CONSOLE_PATHS } from './console-routes.mjs'
import {
  adapterPageHref,
  isDeclarativePageElement,
  isGenericAdapterShellElement,
  normalizePageKeywords,
  pluginPageIdentity,
  pluginPagePath,
  type PluginPageDescriptor,
  type PluginTabMeta,
} from './plugin-pages.mjs'

/**
 * Navigation vocabulary shared by route registration and shell surfaces.
 *
 * Standard Mode exposes a calm primary workspace (overview, conversations,
 * AI hub & plugins, plus IAM access control when permitted) with settings and
 * runtime logs in the footer utility section.
 * Developer tools live behind the Developer Mode toggle while remaining deep-linkable and
 * searchable via Cmd+K. Legacy group values and ADR 0052 section labels remain available
 * to third-party plugins.
 */
export const NAV_GROUPS = {
  OVERVIEW: '总览',
  OPS: '运维',
  ACCESS: '访问控制',
  WORK: '会话',
  TASKS: '任务',
  ACCOUNTS: '聊天账号',
  AI: 'AI 中心',
  PLUGINS: '插件',
  SETTINGS: '设置',
  OPERATIONS: '运行维护',
  DEVELOPER: '开发者工具',
  // Keep published plugin group names unchanged.
  DAILY: '常用',
  BOT: '机器人',
  FEATURES: '功能',
  ADVANCED: '高级',
  OTHER: '其他',
} as const

export const PRIMARY_NAV_GROUP_ORDER = [
  NAV_GROUPS.OVERVIEW,
  NAV_GROUPS.WORK,
  NAV_GROUPS.ACCOUNTS,
  NAV_GROUPS.AI,
  NAV_GROUPS.PLUGINS,
  NAV_GROUPS.ACCESS,
] as const

export const FOOTER_NAV_GROUP_ORDER = [NAV_GROUPS.SETTINGS, NAV_GROUPS.OPERATIONS, NAV_GROUPS.OPS] as const

export const DEVELOPER_NAV_GROUPS = [NAV_GROUPS.OPERATIONS, NAV_GROUPS.DEVELOPER, NAV_GROUPS.OPS] as const

export const NAV_GROUP_ORDER = [...PRIMARY_NAV_GROUP_ORDER, ...FOOTER_NAV_GROUP_ORDER] as const

/** Preserve folding for plugin pages that explicitly use the legacy advanced group and IAM access group. */
export const COLLAPSED_BY_DEFAULT_NAV_GROUPS: readonly string[] = [NAV_GROUPS.ADVANCED, NAV_GROUPS.ACCESS]

/**
 * Routes marked `meta.developerOnly === true` or placed in developer/operations groups
 * are hidden in Standard Mode and revealed when Developer Mode is enabled.
 */
export function isDeveloperRoute(route: { meta?: Record<string, unknown> }): boolean {
  if (route.meta?.developerOnly === true) return true
  const group = route.meta?.group
  return typeof group === 'string' && (DEVELOPER_NAV_GROUPS as readonly string[]).includes(group)
}

/**
 * The Chat / Sandbox workspace is the conversation entry. Other ungrouped plugin
 * pages belong to plugins; explicit provider groups and display metadata are preserved.
 * Legacy `/sandbox` registrations are transparently mapped to `/chat`.
 */
export const PLUGIN_PAGE_PLACEMENT: Readonly<Record<string, { group: string; order: number }>> = {
  '/chat': { group: NAV_GROUPS.WORK, order: 0 },
  '/sandbox': { group: NAV_GROUPS.WORK, order: 0 },
}

export function placePluginRoute<T extends { path?: string; meta?: Record<string, unknown> }>(
  route: T,
  declaredSection?: unknown,
): T {
  if (!route.path) return route
  const normalizedPath = route.path === '/sandbox' ? '/chat' : route.path
  const normalizedRoute = normalizedPath !== route.path ? { ...route, path: normalizedPath } : route
  const placement = PLUGIN_PAGE_PLACEMENT[normalizedPath]
  if (placement) {
    return {
      ...normalizedRoute,
      meta: { ...normalizedRoute.meta, group: placement.group, order: normalizedRoute.meta?.order ?? placement.order },
    }
  }
  const section = resolveSectionId(declaredSection) ?? resolveSectionId(normalizedRoute.meta?.section)
  if (section) {
    const sectionGroup = section === 'features'
      ? NAV_GROUPS.PLUGINS
      : section === 'overview'
        ? NAV_GROUPS.OVERVIEW
        : sectionById(section)!.label
    return { ...normalizedRoute, meta: { ...normalizedRoute.meta, group: sectionGroup } }
  }
  if (normalizedRoute.meta?.group) return normalizedRoute
  return {
    ...normalizedRoute,
    meta: { ...normalizedRoute.meta, group: NAV_GROUPS.PLUGINS, order: normalizedRoute.meta?.order },
  }
}

/**
 * Marks a route registered from `/entries` as a plugin page. An adapter's page
 * (`createAdapterConsolePage`) is the same connection management the account tree embeds under
 * 会话 → 账号与会话, so it leaves the menu. Never mutates the input.
 */
export function markPluginRoute<T extends { path?: string; parent?: string | null; meta?: Record<string, unknown> }>(
  route: T,
  options: { adapterPage?: boolean } = {},
): T {
  if (!route.path) return route
  const meta = { ...route.meta, pluginPage: true }
  if (!options.adapterPage) return { ...route, meta }
  return {
    ...route,
    parent: route.parent ?? CONSOLE_PATHS.scope,
    meta: { ...meta, group: NAV_GROUPS.WORK, section: 'sessions', adapterPage: true, hideInMenu: true },
  }
}

type PluginRouteInput = { path?: string; name?: string; parent?: string | null; icon?: unknown; element?: unknown; requiredPermissions?: string[]; requiredRoles?: string[]; meta?: Record<string, unknown> }

/** Hidden route at an adapter or legacy path; its element is a redirect. */
export interface PluginRedirectRoute {
  path: string
  name: string
  parent: string
  icon?: unknown
  element?: unknown
  requiredPermissions?: string[]
  requiredRoles?: string[]
  meta: Record<string, unknown>
}

export interface PluginRoutePlan<T> {
  /** The route that renders the page: in its menu place (Chat, project pages) or as a plugin detail tab. */
  page?: T
  /** A legacy top-level path redirected to its new target (`redirectTo`). */
  redirect?: PluginRedirectRoute
  redirectTo?: string
  /** A custom adapter workbench registered directly on `/scope/<adapter>` without a separate redirect path. */
  workbench?: PluginRedirectRoute
  /** A `metadata.section` the page still declares; ignored for plugin detail tabs (warn once). */
  sectionIgnored?: string
}

/**
 * Where a page registered from `/entries` goes (bridging ADR 0063 tab routes with
 * Standard Mode `/chat` + expandable `更多 (+N)` plugin sidebar):
 * - `/sandbox` and `/chat` normalize to `/chat` in 会话 (`order: 0`), with `/sandbox`
 *   registered as a redirect only when the sandbox/chat plugin itself loads (preserving
 *   `default-entry.mjs` fallback to `/dashboard` on hosts without sandbox);
 * - an adapter's connection page redirects to `/scope/<adapter>`;
 * - every other plugin page becomes `/plugins/<plugin>/<page>`, also surfaced under 插件
 *   in the sidebar behind `更多 (+N)` / pinned via `usePinnedPluginPages()`.
 */
export function planPluginRoute<T extends PluginRouteInput>(
  route: T,
  page?: PluginPageDescriptor | null,
  options: { adapterKey?: string; genericAdapterShell?: boolean } = {},
): PluginRoutePlan<T> {
  if (!route.path) return { page: route }
  const access = {
    ...(route.requiredPermissions !== undefined ? { requiredPermissions: route.requiredPermissions } : {}),
    ...(route.requiredRoles !== undefined ? { requiredRoles: route.requiredRoles } : {}),
  }
  if (Object.hasOwn(PLUGIN_PAGE_PLACEMENT, route.path)) {
    return {
      page: markPluginRoute(placePluginRoute(route, page?.section)),
      redirect: {
        path: '/sandbox',
        name: route.name ?? '会话',
        parent: '/chat',
        ...(route.icon != null ? { icon: route.icon } : {}),
        ...access,
        meta: { group: NAV_GROUPS.WORK, section: 'sessions', hideInMenu: true, pluginPage: true },
      },
      redirectTo: '/chat',
    }
  }
  const identity = page ? (page.plugin && page.page ? { plugin: page.plugin, page: page.page } : null) : pluginPageIdentity(route.path)
  if (!identity) return { page: markPluginRoute(placePluginRoute(route, page?.section)) }
  const { group: _group, section: declared, order, hideInMenu, fullWidth: _fullWidth, keywords, ...meta } = route.meta ?? {}
  const sectionIgnored = page?.section ?? (typeof declared === 'string' && declared ? declared : undefined)
  const name = route.name ?? identity.page
  const base = {
    plugin: identity.plugin,
    page: identity.page,
    legacyPath: route.path,
    keywords: normalizePageKeywords(page?.keywords, keywords),
    ...(page?.description ? { description: page.description } : {}),
    ...(page?.packageName ? { packageName: page.packageName } : {}),
    ...(page?.pluginDescription ? { pluginDescription: page.pluginDescription } : {}),
  }
  const surface = typeof meta.surface === 'string' && meta.surface.trim() ? meta.surface.trim() : page?.surface
  const metaAdapterKey = typeof meta.adapterKey === 'string' && meta.adapterKey.trim() ? meta.adapterKey.trim() : undefined
  const metaPageComponent = meta.PageComponent
  const hasCustomSurface = surface === 'workbench'
  const scopeMatch = route.path.match(/^\/scope\/([^/?#]+)/)
  const scopePathAdapter = scopeMatch?.[1] ? decodeURIComponent(scopeMatch[1]) : undefined
  const adapterKey = options.adapterKey
    ?? metaAdapterKey
    ?? page?.adapterKey
    ?? (hasCustomSurface ? (scopePathAdapter ?? identity.plugin.replace(/^adapter-/, '')) : undefined)
  if (adapterKey) {
    const href = adapterPageHref(adapterKey)
    const isGenericShell = options.genericAdapterShell === true
      || isGenericAdapterShellElement(route.element)
      || page?.blueprintKind === 'zhin.console.adapter-page'
    const isDeclarative = isDeclarativePageElement(route.element)
      || page?.blueprintKind === 'zhin.console.page-blueprint'
    const hasCustomContent = route.element != null || metaPageComponent != null
    const isCustomWorkbench = !isGenericShell && (hasCustomSurface || (hasCustomContent && !isDeclarative))
    const workbenchDescription = page?.description
      ?? (typeof meta.description === 'string' && meta.description.trim() ? meta.description.trim() : undefined)
    const pluginTab: PluginTabMeta = {
      ...base,
      kind: 'adapter',
      href,
      adapterKey,
      ...(isCustomWorkbench ? { workbench: true } : {}),
      ...(isCustomWorkbench && hideInMenu === true ? { hidden: true } : {}),
    }
    const routeMeta: Record<string, unknown> = {
      ...meta,
      ...(order !== undefined ? { order } : {}),
      group: isCustomWorkbench ? NAV_GROUPS.ACCOUNTS : NAV_GROUPS.WORK,
      section: 'sessions',
      hideInMenu: true,
      pluginPage: true,
      adapterPage: true,
      ...(isCustomWorkbench ? {
        adapterWorkbench: true,
        adapterKey,
        ...(route.element !== undefined ? { workbenchElement: route.element } : {}),
        ...(metaPageComponent !== undefined ? { PageComponent: metaPageComponent } : {}),
        workbenchTitle: name,
        ...(workbenchDescription ? { workbenchDescription } : {}),
        ...(route.icon != null ? { workbenchIcon: route.icon } : {}),
      } : {}),
      pluginTab,
    }
    const plannedRoute: PluginRedirectRoute = {
      path: route.path,
      name,
      parent: CONSOLE_PATHS.scope,
      ...(route.icon != null ? { icon: route.icon } : {}),
      ...access,
      meta: routeMeta,
    }
    if (isCustomWorkbench && route.path === href) {
      return {
        workbench: {
          ...plannedRoute,
          ...(route.element !== undefined ? { element: route.element } : {}),
        },
        ...(sectionIgnored ? { sectionIgnored } : {}),
      }
    }
    return {
      redirect: plannedRoute,
      redirectTo: href,
      ...(sectionIgnored ? { sectionIgnored } : {}),
    }
  }
  const path = pluginPagePath(identity.plugin, identity.page)
  const pluginTab: PluginTabMeta = { ...base, kind: 'tab', href: path, ...(hideInMenu === true ? { hidden: true } : {}) }
  return {
    page: {
      ...route,
      path,
      parent: CONSOLE_PATHS.plugins,
      meta: { ...meta, ...(order !== undefined ? { order } : {}), group: NAV_GROUPS.PLUGINS, hideInMenu: true, pluginPage: true, pluginTab },
    },
    ...(sectionIgnored ? { sectionIgnored } : {}),
  }
}

export const COMMAND_GROUP_ORDER = [
  '快捷动作',
  ...NAV_GROUP_ORDER,
  NAV_GROUPS.DEVELOPER,
] as const
