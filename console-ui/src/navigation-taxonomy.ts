import { resolveSectionId, sectionById } from './navigation-sections.mjs'
import { CONSOLE_PATHS } from './console-routes.mjs'

/**
 * Navigation vocabulary shared by route registration and shell surfaces.
 *
 * Standard Mode exposes a calm primary workspace (overview, conversations,
 * AI hub & plugins, plus IAM access control when permitted) with settings in the footer.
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
  if (normalizedRoute.meta?.group) return normalizedRoute
  const placement = PLUGIN_PAGE_PLACEMENT[normalizedPath]
  if (placement) {
    return {
      ...normalizedRoute,
      meta: { ...normalizedRoute.meta, group: placement.group, order: normalizedRoute.meta?.order ?? placement.order },
    }
  }
  const section = resolveSectionId(declaredSection) ?? resolveSectionId(normalizedRoute.meta?.section)
  if (section) {
    const sectionGroup = section === 'features' ? NAV_GROUPS.PLUGINS : sectionById(section)!.label
    return { ...normalizedRoute, meta: { ...normalizedRoute.meta, group: sectionGroup } }
  }
  return {
    ...normalizedRoute,
    meta: { ...normalizedRoute.meta, group: NAV_GROUPS.PLUGINS, order: normalizedRoute.meta?.order },
  }
}

/**
 * Marks a route registered from `/entries` as a plugin page (the 功能 menu lists it under
 * 插件页面). An adapter's page (`createAdapterConsolePage`) is the same connection management the
 * account tree embeds under 会话 → 账号与会话, so it leaves the menu: the route stays registered
 * (old links, the command palette and the adapter object page still reach it) and its breadcrumb
 * parent becomes 会话 → 账号与会话 (zhinjs/zhin#1250 `console-nav-ia`). Never mutates the input.
 */
export function markPluginRoute<T extends { path?: string; parent?: string | null; meta?: Record<string, unknown> }>(route: T, options: { adapterPage?: boolean } = {}): T {
  if (!route.path) return route
  const meta = { ...route.meta, pluginPage: true }
  if (!options.adapterPage) return { ...route, meta }
  return { ...route, parent: route.parent ?? CONSOLE_PATHS.scope, meta: { ...meta, group: NAV_GROUPS.WORK, section: 'sessions', adapterPage: true, hideInMenu: true } }
}

export const COMMAND_GROUP_ORDER = [
  '快捷动作',
  ...NAV_GROUP_ORDER,
  NAV_GROUPS.DEVELOPER,
] as const
