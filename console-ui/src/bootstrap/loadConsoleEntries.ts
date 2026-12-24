import { translate } from '../i18n/locale.mjs'
import * as React from 'react'
import {
  AdapterConsolePage,
  DeclarativePageView,
  fetchConsoleEntries,
  registerConsolePluginsFromEntries,
  type DeclarativePageComponentProps,
  type DeclarativePageSpec,
  type LoadConsoleEntriesOptions,
} from '@zhin.js/client'
import type { ConsoleEntriesResponse, PluginRegisterHostApi } from '@zhin.js/console/entries'
import { app } from '../utils/console-client'
import { createHostRegistration } from './host-registration.mjs'
import { ensureConsoleUiShared } from './console-ui-shared-module'
import { setConsoleEntriesReset } from './entries-reset'
import { apiFetch, getApiBase, getToken } from '../utils/auth'
import { planPluginRoute } from '../navigation-taxonomy'
import { withSandboxConversationDetails } from './sandbox-conversation-details'
import { clearPluginPageRedirects, registerPluginPageRedirect } from '../console-routes.mjs'
import {
  clearAdapterWorkbenches,
  describePluginPage,
  markDeclarativePageElement,
  markGenericAdapterShellElement,
  readPluginDirectory,
  registerAdapterWorkbench,
  setPluginDirectory,
  warnIgnoredSection,
  type PluginPageDescriptor,
  type PluginTabMeta,
} from '../plugin-pages.mjs'
import { LegacyRedirect } from '../components/legacy-redirect'
import type { PluginDetailPageProps } from '../pages/plugin-detail'
import { lazyPage } from '../lazy-page'

// Loaded with the first plugin page tab opened, not in the first screen (#64 `route-code-splitting-rest`).
const PluginDetailPage = lazyPage<PluginDetailPageProps>(() => import('../pages/plugin-detail'))

const g = globalThis as unknown as {
  __ZHIN_RENDER_BLUEPRINT__?: (specOrBp: unknown, pageProps?: DeclarativePageComponentProps) => React.ReactElement
  __ZHIN_RENDER_ADAPTER_PAGE__?: (bpOrKey: string | { adapterKey?: unknown }) => React.ReactElement
}
if (!g.__ZHIN_RENDER_BLUEPRINT__) {
  g.__ZHIN_RENDER_BLUEPRINT__ = (specOrBp, pageProps) => {
    const raw = specOrBp as { reviewSpec?: unknown; spec?: DeclarativePageSpec } | null | undefined
    const spec = (raw && typeof raw === 'object' && raw.reviewSpec != null
      ? raw
      : (raw && typeof raw === 'object' ? (raw.spec ?? raw) : specOrBp)) as DeclarativePageSpec
    return React.createElement(DeclarativePageView as unknown as React.ComponentType<Record<string, unknown>>, { spec, pageProps })
  }
}
if (!g.__ZHIN_RENDER_ADAPTER_PAGE__) {
  g.__ZHIN_RENDER_ADAPTER_PAGE__ = (bpOrKey) => {
    const adapterKey = typeof bpOrKey === 'string'
      ? bpOrKey
      : String((bpOrKey as { adapterKey?: unknown } | null | undefined)?.adapterKey ?? '')
    return React.createElement(AdapterConsolePage as unknown as React.ComponentType<Record<string, unknown>>, { adapterKey })
  }
}

type AddToolInput = Parameters<typeof app.addTool>[0]

const registeredToolIds = new Set<string>()

/** StrictMode / HMR 可能重复 register；已存在的 tool id 静默跳过 */
function idempotentAddTool(input: AddToolInput): string {
  if (input.id && registeredToolIds.has(input.id)) {
    return input.id
  }
  try {
    const id = app.addTool(input)
    registeredToolIds.add(id)
    return id
  } catch (error) {
    if (
      input.id &&
      error instanceof Error &&
      error.message.includes('already exists')
    ) {
      registeredToolIds.add(input.id)
      return input.id
    }
    throw error
  }
}

export const hostRegistrations = createHostRegistration({
  addRoute: app.addRoute.bind(app),
  removeRoute: app.removeRoute.bind(app),
  readRoutes: () => app.getRoutes(),
  addTool: idempotentAddTool,
})

function entriesUrlForApiBase(apiBase: string): string {
  const base = apiBase.replace(/\/$/, '')
  return base ? `${base}/entries` : '/entries'
}

/** 成功加载后复用同一 Promise，避免 React StrictMode 二次 effect 重复注册插件 */
let entriesLoadPromise: Promise<void> | null = null

/**
 * What `/entries` says about each page, by the path the page registers (its old top-level path):
 * owner, declared section, keywords, adapter key. Read when the page registers (ADR 0063 决策 3).
 */
const pageDescriptors = new Map<string, PluginPageDescriptor>()

async function doLoadConsoleEntries(options?: LoadConsoleEntriesOptions, locale: 'zh-CN' | 'en' = 'zh-CN', answered?: ConsoleEntriesResponse | null): Promise<void> {
  const apiBase = getApiBase()
  const session = hostRegistrations.capture()
  const requestedApi = options?.hostApi
  const hostApi: PluginRegisterHostApi = {
    React,
    addRoute: (input) => {
      if (!session.active()) return
      const route = input as Parameters<typeof app.addRoute>[0]
      // An adapter page from the SDK's convention loader is an AdapterConsolePage element; one built by
      // the Host's page manager says so in its entry's blueprint (`describePluginPage`).
      const isGenericShell = React.isValidElement<{ adapterKey?: unknown }>(route.element) && route.element.type === AdapterConsolePage
      if (isGenericShell) {
        markGenericAdapterShellElement(route.element)
      } else if (React.isValidElement(route.element) && route.element.type === DeclarativePageView) {
        markDeclarativePageElement(route.element)
      }
      const adapterKey = isGenericShell
        ? String((route.element as React.ReactElement<{ adapterKey?: unknown }>).props.adapterKey ?? '') || undefined
        : undefined
      const plan = planPluginRoute(route, pageDescriptors.get(route.path), { adapterKey })
      const add = (next: Parameters<typeof app.addRoute>[0]) => {
        if (requestedApi) requestedApi.addRoute(next as Parameters<typeof requestedApi.addRoute>[0])
        else session.addRoute(next)
      }
      if (plan.sectionIgnored) warnIgnoredSection(route.path, plan.sectionIgnored)
      if (plan.page) {
        const tab = (plan.page.meta as { pluginTab?: PluginTabMeta } | undefined)?.pluginTab
        // A tab renders inside the plugin detail page: its header, the plugin's tabs, then the page.
        add(withSandboxConversationDetails(tab
          ? { ...plan.page, element: React.createElement(PluginDetailPage, { plugin: tab.plugin, tab: { href: tab.href, content: route.element } }) }
          : plan.page))
      }
      if (plan.workbench) {
        const workbenchKey = String((plan.workbench.meta as { adapterKey?: unknown } | undefined)?.adapterKey ?? '')
        if (workbenchKey) registerAdapterWorkbench(workbenchKey, plan.workbench)
      }
      if (plan.redirect && plan.redirectTo) {
        registerPluginPageRedirect(plan.redirect.path, plan.redirectTo)
        add({ ...plan.redirect, element: React.createElement(LegacyRedirect) } as Parameters<typeof app.addRoute>[0])
      }
    },
    addTool: (input) => {
      if (!session.active()) throw new Error('Host connection changed; stale tool registration ignored')
      return requestedApi ? requestedApi.addTool(input as Parameters<typeof requestedApi.addTool>[0]) : session.addTool(input as AddToolInput)
    },
  }

  const resolvedLocale = options?.locale ?? locale
  const fetchInit = options?.fetchInit ??
    (() => {
      const token = getToken()
      const headers: Record<string, string> = {}
      if (token) headers.Authorization = `Bearer ${token}`
      return { headers }
    })
  options?.beforeLoad?.()
  // Fetched here rather than by the SDK loader so an entry's `section` (ADR 0052) reaches
  // placement: the SDK's convention-page adapter does not forward it.
  let response: Awaited<ReturnType<typeof fetchConsoleEntries>>
  try {
    response = answered ?? await fetchConsoleEntries({ entriesUrl: options?.entriesUrl ?? entriesUrlForApiBase(apiBase), signal: options?.signal, fetchInit })
  } catch (error) {
    const status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 0
    console.warn(
      `[zhin-console] GET ${entriesUrlForApiBase(apiBase)} failed (HTTP ${status}). ` +
        translate(locale, "确认 Host 已启动、API Base 与 corsOrigins 一致。"),
    )
    options?.onFetchError?.(status)
    return
  }
  const entries = response.entries ?? []
  if (!entries.length) {
    console.warn('[zhin-console] /entries returned empty list.')
    options?.onEmpty?.()
    return
  }
  for (const entry of entries) {
    const page = describePluginPage(entry)
    if (page) pageDescriptors.set(page.legacyPath, page)
  }
  await ensureConsoleUiShared()
  await registerConsolePluginsFromEntries(entries, hostApi, (entry, error) => {
    console.error(`[zhin-console] Failed to load plugin "${entry.id}":`, error)
    options?.onEntryError?.(entry, error)
  }, options?.assetOrigin ?? apiBase, resolvedLocale)
  if (session.active() && [...pageDescriptors.values()].some(page => page.plugin && !(page.packageName && page.pluginDescription))) void loadPluginDirectory(session.active)
}

/**
 * Package names and descriptions for the command palette's plugin pages, which `/entries` does not
 * carry (yet). Best effort: without them plugin pages are still found by plugin name, title and aliases.
 */
async function loadPluginDirectory(active: () => boolean): Promise<void> {
  try {
    const response = await apiFetch('/api/plugins')
    if (!response.ok || !active()) return
    setPluginDirectory(readPluginDirectory(await response.json()))
  } catch {
    // The palette keeps working with what `/entries` provided.
  }
}

/** `answered`: the `/entries` answer when it was asked for already (`entries-request.ts`). */
export function loadConsoleEntries(options?: LoadConsoleEntriesOptions, locale: 'zh-CN' | 'en' = 'zh-CN', answered?: ConsoleEntriesResponse | null): Promise<void> {
  if (entriesLoadPromise) return entriesLoadPromise
  const pending = doLoadConsoleEntries(options, locale, answered).catch((err) => {
    if (entriesLoadPromise === pending) entriesLoadPromise = null
    throw err
  })
  entriesLoadPromise = pending
  return pending
}

/** 登出 / 换 Host 后清空插件加载缓存，下次登录会重新拉 /entries */
export function resetConsoleEntries(): void {
  entriesLoadPromise = null
  pageDescriptors.clear()
  clearPluginPageRedirects()
  clearAdapterWorkbenches()
  setPluginDirectory(null)
  hostRegistrations.reset()
  // Published SDK has no removeTool. Preserve known IDs to avoid duplicate
  // registrations; stale asynchronous calls are rejected by the epoch guard.
}
setConsoleEntriesReset(resetConsoleEntries)
