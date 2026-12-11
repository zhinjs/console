import { useCallback, useEffect, useState } from 'react'
import type { ConsoleRouteRecord } from '@zhin.js/client'
import { adapterHref } from '../console-routes.mjs'
import { listAdapterWorkbenches } from '../plugin-pages.mjs'
import { app } from './console-client'

export const PINNED_PLUGIN_PAGES_KEY = 'zhin.console.pinned-plugin-pages'
const PINNED_EVENT = 'zhin:pinned-plugin-pages-changed'

const BUILTIN_CONSOLE_PATHS = new Set([
  '/dashboard',
  '/attention',
  '/plugins',
  '/marketplace',
  '/config',
  '/env',
  '/files',
  '/database',
  '/logs',
  '/schedules',
  '/cron',
  '/assistant/jobs',
  '/tasks',
  '/endpoints',
  '/introspection',
  '/scenario-lab',
  '/permissions',
  '/welcome',
  '/use-cases/group-welcome',
  '/ai',
  '/chat',
  '/sandbox',
  '/chat-members',
  '/onboarding',
  '/account',
  '/features',
  '/scope',
  '/terminal',
  '/agent/workbench',
  '/agent/sessions',
  '/agent/models',
  '/agent/ambient',
  '/agent/skills',
  '/agent/usage',
  '/agent/replay',
  '/agent/workrooms',
  '/agent/workrooms/catalog',
])

export interface PluginPageLink {
  readonly path: string
  readonly title: string
  readonly icon?: unknown
  readonly owner: string
}

function readPageOwnersMap(): Record<string, string> {
  if (typeof globalThis === 'undefined') return {}
  const raw = (globalThis as Record<string, unknown>).__ZHIN_PAGE_OWNERS__
  if (!raw || typeof raw !== 'object') return {}
  return raw as Record<string, string>
}

export function normalizePluginInstanceKey(ownerOrName: string): string {
  const trimmed = ownerOrName.trim()
  if (!trimmed) return ''
  return trimmed.startsWith('root/') ? trimmed.slice('root/'.length) : trimmed
}

export function isBuiltinConsolePath(path: string): boolean {
  const clean = path.split('?')[0]?.split('#')[0] ?? path
  if (BUILTIN_CONSOLE_PATHS.has(clean)) return true
  if (
    clean.startsWith('/endpoints/')
    || clean.startsWith('/scope/')
    || clean.startsWith('/features/')
    || clean.startsWith('/ops/')
    || clean.startsWith('/access/')
  ) {
    return true
  }
  // `/plugins/:name` (2 segments) is the builtin PluginDetailPage overview;
  // `/plugins/:name/:page` (3+ segments) is a plugin-contributed tab route (`planPluginRoute`).
  if (clean.startsWith('/plugins/')) {
    const segments = clean.split('/').filter(Boolean)
    return segments.length <= 2
  }
  return false
}

function ownerMatchesPlugin(owner: string, pluginName: string, packageName?: string): boolean {
  const normOwner = normalizePluginInstanceKey(owner).toLowerCase()
  const normPlugin = normalizePluginInstanceKey(pluginName).toLowerCase()
  if (!normOwner || !normPlugin) return false
  if (owner.toLowerCase() === pluginName.toLowerCase()) return true
  if (normOwner === normPlugin) return true
  if (packageName) {
    const shortPkg = packageName.replace(/^@[^/]+\//, '').replace(/^(?:adapter|plugin)-/, '').toLowerCase()
    if (shortPkg && normOwner === shortPkg) return true
  }
  return false
}

/**
 * Resolves all registered Console custom pages owned by a given plugin instance (or package).
 * Bridges `planPluginRoute` (`meta.pluginTab`), `globalThis.__ZHIN_PAGE_OWNERS__`, and `app.getRoutes()`.
 */
export function getPluginRoutesForOwner(
  pluginName: string,
  options?: {
    readonly packageName?: string
    readonly routes?: readonly ConsoleRouteRecord[]
  },
): PluginPageLink[] {
  const owners = readPageOwnersMap()
  const routes = options?.routes ?? (typeof app?.getRoutes === 'function' ? app.getRoutes() : [])
  const seen = new Set<string>()
  const result: PluginPageLink[] = []

  const routeByPath = new Map<string, ConsoleRouteRecord>()
  for (const r of routes) {
    if (r?.path && !routeByPath.has(r.path)) routeByPath.set(r.path, r)
  }

  // 0. Plugin tab and adapter workbench routes planned by `planPluginRoute` (`/plugins/<plugin>/<page>` or `/scope/<adapter>`)
  for (const r of routes) {
    if (!r?.path || isBuiltinConsolePath(r.path)) continue
    const meta = r.meta as {
      pluginTab?: { kind?: string; plugin?: string; adapterKey?: string; href?: string; hidden?: boolean }
      title?: unknown
      icon?: unknown
    } | undefined
    const tab = meta?.pluginTab
    if (!tab || (tab.kind !== 'tab' && tab.kind !== 'adapter') || tab.hidden || !tab.plugin) continue
    const targetPath = tab.kind === 'adapter' && tab.href ? tab.href : r.path
    if (seen.has(targetPath)) continue
    const matches = ownerMatchesPlugin(tab.plugin, pluginName, options?.packageName)
      || (tab.kind === 'adapter' && Boolean(tab.adapterKey) && ownerMatchesPlugin(tab.adapterKey!, pluginName, options?.packageName))
    if (!matches) continue
    seen.add(targetPath)
    result.push({
      path: targetPath,
      title: String(meta.title || r.name || targetPath),
      icon: meta.icon ?? r.icon,
      owner: `root/${normalizePluginInstanceKey(tab.plugin)}`,
    })
  }
  for (const wb of listAdapterWorkbenches(routes)) {
    const meta = wb.route.meta as { pluginTab?: { plugin?: string; href?: string; hidden?: boolean }; title?: unknown } | undefined
    const targetPath = meta?.pluginTab?.href ?? adapterHref(wb.adapterKey)
    if (meta?.pluginTab?.hidden || seen.has(targetPath)) continue
    const ownerPlugin = meta?.pluginTab?.plugin ?? wb.adapterKey
    const matches = ownerMatchesPlugin(ownerPlugin, pluginName, options?.packageName)
      || ownerMatchesPlugin(wb.adapterKey, pluginName, options?.packageName)
    if (!matches) continue
    seen.add(targetPath)
    result.push({
      path: targetPath,
      title: String(meta?.title || wb.title || wb.adapterKey),
      icon: wb.icon,
      owner: `root/${normalizePluginInstanceKey(ownerPlugin)}`,
    })
  }

  // 1. Primary authoritative mapping from `__ZHIN_PAGE_OWNERS__`
  for (const [routePath, owner] of Object.entries(owners)) {
    if (!routePath || seen.has(routePath) || isBuiltinConsolePath(routePath)) continue
    if (!ownerMatchesPlugin(owner, pluginName, options?.packageName)) continue
    const record = routeByPath.get(routePath)
    if (!record) continue
    const meta = record.meta as Record<string, unknown> | undefined
    seen.add(routePath)
    result.push({
      path: routePath,
      title: String(meta?.title || record.name || routePath),
      icon: meta?.icon ?? record.icon,
      owner,
    })
  }

  // 2. Fallback: direct route path convention (`/<instanceKey>`) if registered in `app.getRoutes()`
  const normKey = normalizePluginInstanceKey(pluginName)
  if (normKey) {
    const conventionPath = `/${normKey}`
    if (!seen.has(conventionPath) && !isBuiltinConsolePath(conventionPath)) {
      const record = routeByPath.get(conventionPath)
      if (record) {
        const meta = record.meta as Record<string, unknown> | undefined
        seen.add(conventionPath)
        result.push({
          path: conventionPath,
          title: String(meta?.title || record.name || normKey),
          icon: meta?.icon ?? record.icon,
          owner: owners[conventionPath] ?? `root/${normKey}`,
        })
      }
    }
  }

  return result
}

/**
 * Reverse lookup: given the current pathname, returns the owning plugin instance key
 * if the user is currently viewing a plugin-registered custom page.
 */
export function getPluginOwnerForPath(
  pathname: string,
  routes?: readonly ConsoleRouteRecord[],
): { readonly owner: string; readonly instanceKey: string } | null {
  const clean = pathname.split('?')[0]?.split('#')[0] ?? pathname
  if (!clean || isBuiltinConsolePath(clean)) return null
  const allRoutes = routes ?? (typeof app?.getRoutes === 'function' ? app.getRoutes() : [])
  for (const r of allRoutes) {
    if (r?.path !== clean) continue
    const tab = (r.meta as { pluginTab?: { kind?: string; plugin?: string; hidden?: boolean } } | undefined)?.pluginTab
    if (tab?.kind === 'tab' && typeof tab.plugin === 'string' && tab.plugin) {
      const instanceKey = normalizePluginInstanceKey(tab.plugin)
      return {
        owner: `root/${instanceKey}`,
        instanceKey,
      }
    }
  }
  const owners = readPageOwnersMap()
  const direct = owners[clean]
  if (direct) {
    return {
      owner: direct,
      instanceKey: normalizePluginInstanceKey(direct),
    }
  }
  return null
}

function readStoredPins(): { readonly configured: boolean; readonly paths: string[] } {
  try {
    if (typeof localStorage === 'undefined') return { configured: false, paths: [] }
    const raw = localStorage.getItem(PINNED_PLUGIN_PAGES_KEY)
    if (raw === null) return { configured: false, paths: [] }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return { configured: false, paths: [] }
    return {
      configured: true,
      paths: parsed.filter((item): item is string => typeof item === 'string' && item.length > 0),
    }
  } catch {
    return { configured: false, paths: [] }
  }
}

function writeStoredPins(paths: readonly string[]): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(PINNED_PLUGIN_PAGES_KEY, JSON.stringify(paths))
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(PINNED_EVENT, { detail: paths }))
    }
  } catch {
    // Storage unavailable in private/sandboxed environments
  }
}

export function usePinnedPluginPages() {
  const [state, setState] = useState<{ readonly configured: boolean; readonly paths: string[] }>(() => readStoredPins())

  useEffect(() => {
    if (typeof window === 'undefined') return
    const sync = () => setState(readStoredPins())
    window.addEventListener(PINNED_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(PINNED_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const isPinned = useCallback((path: string) => state.paths.includes(path), [state.paths])

  const togglePin = useCallback((path: string) => {
    const current = readStoredPins()
    const exists = current.paths.includes(path)
    const next = exists
      ? current.paths.filter((item) => item !== path)
      : [...current.paths, path]
    writeStoredPins(next)
    setState({ configured: true, paths: next })
  }, [])

  return {
    configured: state.configured,
    pinnedPaths: state.paths,
    isPinned,
    togglePin,
  }
}
