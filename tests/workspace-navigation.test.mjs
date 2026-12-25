import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { matchPath } from 'react-router-dom'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { resolveNavigationLocation } from '../console-ui/src/navigation-location.mjs'
import * as commandCenterModel from '../console-ui/src/components/command-center-model.mjs'
import * as sections from '../console-ui/src/navigation-sections.mjs'
import { createConsoleAccess, UNRESTRICTED_ACCESS } from '../console-ui/src/utils/console-access.mjs'
import { CONSOLE_PATHS, clearPluginPageRedirects, registerPluginPageRedirect } from '../console-ui/src/console-routes.mjs'
import * as scopeTree from '../console-ui/src/scope/scope-tree.mjs'
import * as logPanelModel from '../console-ui/src/components/log-panel/log-panel-model.mjs'
import * as logPanelStoreModule from '../console-ui/src/components/log-panel/log-panel-store.mjs'
import * as pluginPages from '../console-ui/src/plugin-pages.mjs'

const require = createRequire(import.meta.url)
const source = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
function compile(code, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', output)(name => Object.hasOwn(mocks, name) ? mocks[name] : name.endsWith('.css') ? {} : require(name), module, module.exports)
  return module.exports
}
const taxonomy = compile(await source('navigation-taxonomy.ts'), { './navigation-sections.mjs': sections, './console-routes.mjs': { CONSOLE_PATHS }, './plugin-pages.mjs': pluginPages })
const navigation = compile(await source('i18n/navigation.ts'), { './locale.mjs': { translate } })
const layoutSource = await source('layouts/dashboard.tsx')
const mobileHookSource = await source('hooks/useIsMobile.ts')
const commandSource = await source('components/ConsoleCommandCenter.tsx')
const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : []
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''
const ui = names => Object.fromEntries(names.map(name => [name, name]))
function fixture({ routes, path = '/chat', mobile = false, locale = 'zh-CN', command = false, runEffects = false, developerMode = false, access = UNRESTRICTED_ACCESS, logPanel = { visible: false, modal: false } }) {
  const slots = [], events = [], saved = new Map()
  let opened = false, cursor = 0, tree, pendingEffects = [], devMode = developerMode
  const listeners = new Map()
  const hooks = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial; return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }] },
    useRef(initial) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }) },
    useMemo(fn) { return fn() },
    useEffect(fn, deps) {
      if (!runEffects) return
      const index = cursor++, previous = slots[index]
      if (!previous || deps.some((value, offset) => !Object.is(value, previous.deps[offset]))) {
        slots[index] = { deps, cleanup: previous?.cleanup }
        pendingEffects.push(() => { previous?.cleanup?.(); slots[index].cleanup = fn() })
      }
    },
    useLayoutEffect() {},
    useSyncExternalStore(_subscribe, snapshot) { return snapshot() },
  }
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const oldWindow = globalThis.window, oldLocalStorage = globalThis.localStorage, oldDocument = globalThis.document
  globalThis.window = {
    localStorage: storage, matchMedia: () => ({ matches: mobile }), innerWidth: mobile ? 390 : 1440,
    addEventListener(type, listener) { const handlers = listeners.get(type) ?? new Set(); handlers.add(listener); listeners.set(type, handlers) },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener) },
  }
  globalThis.document = { body: { style: { overflow: '' } } }
  globalThis.localStorage = storage
  const i18n = { locale, t: (message, values, context) => translate(locale, message, values, context) }
  const mocks = {
    react: hooks,
    'react-router-dom': { Link: 'a', Outlet: 'outlet', useLocation: () => ({ pathname: path, search: '' }), useNavigate: () => value => events.push(value), matchPath },
    'lucide-react': new Proxy({}, { get: (_target, key) => key }),
    '@zhin.js/client': { cn: (...values) => values.filter(Boolean).join(' ') },
    '../hooks/use-console-connected': { useConsoleConnected: () => true },
    '../hooks/useTheme': { useTheme: () => ({ theme: 'light', mode: 'system', toggleTheme() {} }) },
    '../hooks/useDeveloperMode': { useDeveloperMode: () => [devMode, next => { devMode = next }] },
    '../utils/plugin-pages': { getPluginOwnerForPath: () => null, usePinnedPluginPages: () => ({ configured: false, isPinned: () => false, togglePin() {} }) },
    '../utils/console-client': { app: { subscribe() {}, getRoutes: () => routes } },
    '../i18n': { useI18n: () => i18n }, '../i18n/locale.mjs': { translate }, '../i18n/navigation': navigation,
    '../navigation-taxonomy': taxonomy, '../navigation-location.mjs': { resolveNavigationLocation },
    '../components/sidebarMenuIcons': { getSidebarLucideIcon: () => 'icon' }, './sidebarMenuIcons': { getSidebarLucideIcon: () => 'icon' },
    '../components/PlatformGlyph': { PlatformGlyph: 'platform-glyph' },
    '../components/bot-account-card-model.mjs': {
      resolvePlatformMicroBadge: (adapter) => {
        const key = String(adapter ?? '').toLowerCase()
        if (key.includes('qq')) return { code: 'QQ', tone: 1, icon: 'qq' }
        return { code: 'IM', tone: 1, icon: 'generic' }
      },
    },
    '../components/LanguageSelect': { LanguageSelect: 'language-select' }, '../components/UserMenu': { UserMenu: 'user-menu' },
    '@zhin.js/ui': { cn: (...values) => values.filter(Boolean).join(' '), BrandMark: 'brand-mark', CONSOLE_PRODUCT_NAME: 'Zhin Console', ListItemButton: 'button', Button: 'button', buttonVariants: () => '', ScrollArea: 'scroll-area', ...(ui(['Tooltip', 'TooltipTrigger', 'TooltipContent'])), ...(ui(['DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuGroup', 'DropdownMenuItem', 'DropdownMenuLabel'])), ...(ui(['Dialog', 'DialogContent', 'DialogDescription', 'DialogTitle'])), ...(ui(['Aurora', 'Chip', 'IconButton', 'NavIcon', 'NavPill', 'Segmented', 'StatusDot', 'TabBar', 'TabBarItem'])) }, './command-center-model.mjs': commandCenterModel,
    '../utils/auth': { notifyAuthRequired() {}, apiFetch: async () => ({ ok: false, json: async () => null }) },
    '../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' } }, '../components/ConsoleCommandCenter': { ConsoleCommandCenter: 'command-center' },
    '../navigation-sections.mjs': sections, '../hooks/use-console-access': { useConsoleAccess: () => access },
    '../utils/console-auth-api': { signOut() {} }, '../utils/console-auth-model.mjs': { principalLabel: () => '' },
    '../hooks/use-console-session': { useConsoleSession: () => ({ me: null }) },
    '../components/onboarding-banner': { OnboardingBanner: 'onboarding-banner' }, '../components/InstanceUnavailableBanner': { InstanceUnavailableBanner: 'instance-banner' }, '../pages/attention/AttentionBadge': { AttentionBadge: 'attention-badge' }, '../components/ConnectionIndicator': { ConnectionIndicator: 'connection-indicator' }, '../components/StatusState': { StatusState: 'status-state' }, '../console-routes.mjs': { LEGACY_ROUTE_REDIRECTS: {}, isPluginPageRedirect: () => false, CONSOLE_PATHS: { account: '/account' } },
    '../scope/scope-tree.mjs': scopeTree,
    '../components/log-panel/LogPanel': { LogPanel: 'log-panel', LogPanelButton: 'log-panel-button', useLogPanelLayout: () => logPanel },
    './log-panel/log-panel-store.mjs': logPanelStoreModule, './log-panel/log-panel-model.mjs': logPanelModel,
    '../plugin-pages.mjs': pluginPages,
  }
  mocks['../hooks/useIsMobile'] = compile(mobileHookSource, { react: hooks })
  const module = compile(command ? commandSource : layoutSource, mocks)
  return {
    events,
    render({ closed = false } = {}) {
      // The palette lists nothing before its first opening.
      if (command && !closed && !opened) {
        opened = true; cursor = 0
        nodes(module.ConsoleCommandCenter({ routes })).find(node => String(node.props?.className ?? '').includes('console-command-trigger')).props.onClick()
      }
      cursor = 0; tree = command ? module.ConsoleCommandCenter({ routes }) : module.default()
      const effects = pendingEffects; pendingEffects = []; effects.forEach(run => run())
      return tree
    },
    keyDown(event) { listeners.get('keydown')?.forEach(listener => listener(event)) },
    get tree() { return tree },
    close() {
      slots.forEach(slot => slot?.cleanup?.())
      globalThis.window = oldWindow; globalThis.localStorage = oldLocalStorage; globalThis.document = oldDocument
    },
  }
}
const routes = [
  { path: '/chat', name: '会话', meta: { group: '会话', order: 0 } },
  { path: '/scope', name: '账号与会话', meta: { group: '会话', order: 1 } },
  { path: '/scope/:adapter/:endpoint', name: '聊天账号详情', parent: '/scope', meta: { hideInMenu: true, group: '会话' } },
  { path: '/dashboard', name: '总览', meta: { group: '总览', order: 0 } },
  { path: '/agent/sessions', name: '聊天记录', meta: { group: '会话', order: 5, developerOnly: true } },
  { path: '/logs', name: '运行日志', meta: { group: '设置', order: 1 } },
  { path: '/introspection', name: '运行时能力', meta: { group: '开发者工具', order: 1, developerOnly: true } },
  { path: '/secret-diagnostic', name: 'Hidden diagnostic', meta: { group: '总览', hideInMenu: true } },
  { path: '/plugins', name: '插件中心', meta: { group: '插件', order: 0 } },
  { path: '/config', name: '系统设置', meta: { group: '设置', order: 0 } },
  { path: '/ops/config', name: '配置文件', parent: '/config', meta: { group: '设置', order: 1, hideInMenu: true } },
  { path: '/schedules', name: '定时任务', meta: { group: '会话', order: 2 } },
  { path: '/calendar', name: 'Calendar', meta: { group: 'My tools' } },
  { path: '/unclassified', name: 'Another plugin' },
  { path: '/backup', name: 'Backup', meta: { group: 'My tools', section: 'ops', order: 9 } },
]
const nav = (tree, label) => nodes(tree).find(node => node.type === 'nav' && node.props['aria-label'] === label)
const navLinks = tree => nodes(nav(tree, '主导航')).filter(node => node.type === 'a').map(node => node.props.to)
const mobileMenuButton = tree => nodes(tree).find(node => node.type === 'button' && node.props['aria-expanded'] !== undefined && (node.props['aria-label'] === '打开菜单' || node.props['aria-label'] === '关闭菜单'))
const collapseSidebarButton = tree => nodes(tree).find(node => node.type === 'button' && node.props.className === 'console-sidebar-collapse')
const sidebar = tree => nodes(tree).find(node => node.type === 'aside')

test('collapsible sidebar groups follow restored order; developer tools stay hidden in standard mode', () => {
  const f = fixture({ routes })
  try {
    let tree = f.render()
    assert.ok(sidebar(tree).props.className.includes('console-sidebar'))
    assert.ok(!sidebar(tree).props.className.includes('is-collapsed'))
    assert.deepEqual(navLinks(tree), ['/dashboard', '/chat', '/schedules', '/plugins'])
    assert.deepEqual(
      nodes(nav(tree, '设置与开发者模式')).filter(node => node.type === 'a').map(node => node.props.to),
      ['/config', '/logs'],
      '/logs sits next to /config in the standard sidebar footer',
    )
    assert.equal(nav(tree, '开发者工具'), undefined, 'developer tools stay hidden in standard mode')
    assert.equal(nodes(tree).find(node => node.type === 'button' && node.props.className === 'console-dev-mode-pill'), undefined, 'DEV badge stays hidden in standard mode')
    assert.equal(nodes(tree).find(node => node.props?.className === 'console-sidebar-brand').props.to, '/')
    collapseSidebarButton(tree).props.onClick()
    tree = f.render()
    assert.ok(sidebar(tree).props.className.includes('is-collapsed'))
    // Collapsed sidebar items keep accessible aria-label while hiding inline labels.
    for (const link of nodes(nav(tree, '主导航')).filter(node => node.type === 'a')) {
      assert.ok(link.props['aria-label'], `${link.props.to} stays named when collapsed`)
    }
  } finally { f.close() }
  const dev = fixture({ routes, developerMode: true })
  try {
    let devTree = dev.render()
    const devNav = nav(devTree, '开发者工具')
    assert.ok(devNav, 'developer mode reveals developer tools nav')
    assert.deepEqual(nodes(devNav).filter(node => node.type === 'a').map(node => node.props.to), ['/introspection', '/agent/sessions'])
    const devPill = nodes(devTree).find(node => node.type === 'button' && node.props.className === 'console-dev-mode-pill')
    assert.ok(devPill, 'topbar renders clickable DEV pill when developer mode is on')
    assert.equal(devPill.props['aria-label'], '开发者模式已开启，点击关闭')
    assert.equal(devPill.props.title, '开发者模式已开启，点击关闭')
    assert.ok(text(devPill).includes('DEV'))
    devPill.props.onClick()
    devTree = dev.render()
    assert.equal(nodes(devTree).find(node => node.type === 'button' && node.props.className === 'console-dev-mode-pill'), undefined, 'clicking DEV pill turns developer mode off')
  } finally { dev.close() }
})

test('active nav link gets aria-current="page" and is-active class; nested hidden routes keep parent active', () => {
  const withPluginDetail = [
    ...routes,
    { path: '/plugins/:name', name: '插件详情', parent: '/plugins', meta: { hideInMenu: true, group: '插件' } },
  ]
  const f = fixture({ routes: withPluginDetail, path: '/plugins/weather' })
  try {
    const tree = f.render()
    const links = nodes(nav(tree, '主导航')).filter(node => node.type === 'a')
    assert.equal(links.find(node => node.props.to === '/plugins').props['aria-current'], 'page')
    assert.ok(links.find(node => node.props.to === '/plugins').props.className.includes('is-active'))
    assert.equal(links.filter(node => node.props['aria-current'] === 'page').length, 1)
  } finally { f.close() }
})

test('a group with no visible page is hidden for restricted principals', () => {
  const viewer = fixture({ routes, access: createConsoleAccess({ permissions: ['status.view', 'endpoint.view'] }) })
  try {
    const tree = viewer.render()
    assert.deepEqual(navLinks(tree), ['/dashboard', '/chat'])
    assert.deepEqual(
      nodes(nav(tree, '设置与开发者模式')).filter(node => node.type === 'a').map(node => node.props.to),
      ['/logs'],
      'a principal with status.view still sees /logs in the footer',
    )
  } finally { viewer.close() }
  const endpointOnly = fixture({ routes, access: createConsoleAccess({ permissions: ['endpoint.view'] }) })
  try {
    const tree = endpointOnly.render()
    assert.deepEqual(navLinks(tree), ['/chat'])
    assert.equal(nodes(nav(tree, '设置与开发者模式')).some(n => n?.type === 'a'), false)
  } finally { endpointOnly.close() }
})

test('every navigation item is named, and the closed drawer on phones cannot receive focus', () => {
  const wide = fixture({ routes })
  try {
    const tree = wide.render()
    assert.equal(mobileMenuButton(tree), undefined, 'wide screens have no mobile drawer trigger')
    assert.equal(sidebar(tree).props.inert, false)
  } finally { wide.close() }
  const mobile = fixture({ routes, mobile: true })
  try {
    let tree = mobile.render()
    assert.ok(sidebar(tree).props.className.includes('is-mobile'))
    assert.equal(sidebar(tree).props.inert, true)
    assert.equal(sidebar(tree).props['aria-hidden'], true)
    mobileMenuButton(tree).props.onClick()
    tree = mobile.render()
    assert.equal(sidebar(tree).props.inert, false)
    assert.equal(mobileMenuButton(tree).props['aria-expanded'], true)
    assert.equal(nodes(tree).find(node => node.type === 'div' && node.props.inert !== undefined).props.inert, true, 'the page behind the open drawer is inert')
    nodes(nav(tree, '主导航')).find(node => node.type === 'a' && node.props.to === '/chat').props.onClick()
    assert.equal(sidebar(mobile.render()).props.inert, true)
  } finally { mobile.close() }
})

test('breadcrumbs lead back to the menu page and explicit translated plugin titles are preserved', () => {
  const extra = [
    { path: '/plugins/cal/index', name: '日历', meta: { group: '插件', hideInMenu: true, titleI18n: { en: 'Team calendar' }, pluginTab: { kind: 'tab', plugin: 'cal', page: 'index', href: '/plugins/cal/index' } } },
    { path: '/ops/config/detail', name: '配置详情', parent: '/ops/config', meta: { hideInMenu: true, group: '设置' } },
  ]
  const f = fixture({ routes: [...routes, ...extra], path: '/ops/config/detail', locale: 'en' })
  try {
    const tree = f.render(), breadcrumb = nav(tree, translate('en', '当前位置'))
    assert.ok(text(breadcrumb).includes(translate('en', '系统设置')))
  } finally { f.close() }
  const plugins = fixture({ routes: [...routes.filter(route => route.path !== '/unclassified'), ...extra], path: '/plugins', locale: 'en' })
  try {
    let tree = plugins.render()
    const appsBtn = nodes(nav(tree, translate('en', '主导航'))).find(node => node.type === 'button' && text(node).includes('Apps'))
    assert.ok(appsBtn, 'unpinned plugin tab sits under Apps submenu')
    assert.equal(appsBtn.props['aria-expanded'], false)
    appsBtn.props.onClick()
    tree = plugins.render()
    assert.ok(nodes(nav(tree, translate('en', '主导航'))).some(node => node.type === 'a' && text(node) === 'Team calendar'), 'the translated title names its sidebar link')
  } finally { plugins.close() }
})

test('object pages below 全局 keep only their own scope breadcrumb; the top bar drops its one', () => {
  for (const path of ['/scope/qq', '/scope/qq/bot', '/scope/qq/bot/group%3A1']) {
    const f = fixture({ routes, path })
    try {
      const breadcrumbs = nodes(f.render()).filter(node => node.type === 'nav' && node.props?.['aria-label'] === '当前位置')
      assert.equal(breadcrumbs.length, 0, path)
    } finally { f.close() }
  }
})

test('command jumps follow currently registered routes and do not retain removed Host destinations', () => {
  const f = fixture({ routes, path: '/ops/schedules', command: true })
  try {
    const tree = f.render()
    assert.equal(nodes(tree).filter(node => node.type === 'button' && text(node).includes('与 Agent 对话并处理工作')).length, 1, 'the registered workspace appears once in command results')
    assert.ok(!nodes(tree).some(node => node.type === 'button' && text(node).includes('配置 Workroom 关系')))
    const enter = nodes(tree).find(node => node.type === 'button' && text(node).includes('进入会话'))
    enter.props.onClick(); assert.deepEqual(f.events, ['/chat'])
  } finally { f.close() }
  const missing = fixture({ routes: routes.filter(route => route.path !== '/chat'), command: true })
  try { assert.ok(!text(missing.render()).includes('进入会话')) } finally { missing.close() }
})


const builtinShellSource = await source('registerBuiltinShell.tsx')
/** Builtin route records as registered by registerBuiltinShell.tsx (path, name, group, hidden). */
// Pages register `path: P.<key>`; the legacy redirect loop (`path, name: path`) is skipped here.
const builtinRoutes = builtinShellSource.split('app.addRoute(').slice(1).filter(chunk => /path: P\.\w+/.test(chunk)).map(chunk => {
  const group = chunk.match(/group: NAV_GROUPS\.(\w+)/)?.[1]
  return {
    path: CONSOLE_PATHS[chunk.match(/path: P\.(\w+)/)[1]],
    name: chunk.match(/name: '([^']+)'/)[1],
    meta: { group: group ? taxonomy.NAV_GROUPS[group] : undefined, ...(/hideInMenu: true/.test(chunk) ? { hideInMenu: true } : {}) },
  }
})
const paletteRoutes = [{ path: '/chat', name: '会话', meta: { group: '会话', order: 0 } }, ...builtinRoutes]
const paletteItemPaths = tree => nodes(tree).filter(node => node.type === 'button' && node.props.role === 'option').map(node => node.key)
function searchPalette(f, query) {
  f.render()
  nodes(f.tree).find(node => node.type === 'input').props.onChange({ target: { value: query } })
  return paletteItemPaths(f.render())
}

test('the closed command palette lists nothing before its first opening: that work would hold up the first page', () => {
  const f = fixture({ routes: paletteRoutes, path: '/dashboard', command: true })
  try {
    assert.deepEqual(paletteItemPaths(f.render({ closed: true })), [])
    assert.ok(paletteItemPaths(f.render()).length > 20)
  } finally { f.close() }
})

test('command palette lists hidden builtin pages without route parameters but skips detail and legacy redirect routes', () => {
  assert.ok(builtinRoutes.length > 20, 'the builtin route parser found the registered pages')
  const f = fixture({ routes: paletteRoutes, path: '/dashboard', command: true })
  try {
    const paths = paletteItemPaths(f.render())
    for (const path of ['/agent/replay', '/permissions', '/use-cases/group-welcome', '/features/ai/workrooms/catalog', '/features', '/ops/database']) assert.ok(paths.includes(path), `${path} is reachable from the palette`)
    for (const path of ['/plugins/:name', '/scope/:adapter/:endpoint', '/features/global/:plugin', '/scope/:adapter']) assert.ok(!paths.includes(path), `${path} needs parameters and stays out`)
    for (const path of ['/cron', '/assistant/jobs', '/tasks', '/config', '/agent/models']) assert.ok(!paths.includes(path), `${path} is a legacy redirect and stays out`)
    assert.equal(paths.length, new Set(paths).size, 'every destination appears once')
  } finally { f.close() }
})

test('command palette search matches each builtin page by purpose keywords, not only by title', () => {
  const f = fixture({ routes: paletteRoutes, path: '/dashboard', command: true })
  try {
    const expectations = {
      '插话': '/features/ai/ambient', '花费': '/agent/usage', '回归测试': '/scenario-lab', 'API Key': '/features/ai',
      '挑技能': '/features/ai/skills', '为什么没回': '/agent/replay', '权限': '/permissions', '定时': '/ops/schedules', '欢迎': '/use-cases/group-welcome',
      '功能矩阵': '/features', '适配器': '/scope', '会话': '/scope',
    }
    for (const [query, path] of Object.entries(expectations)) assert.ok(searchPalette(f, query).includes(path), `“${query}” finds ${path}`)
    assert.deepEqual(searchPalette(f, '完全无关的词'), [])
  } finally { f.close() }
  const english = fixture({ routes: paletteRoutes, path: '/dashboard', command: true, locale: 'en' })
  try {
    assert.ok(searchPalette(english, 'cost').includes('/agent/usage'), 'English keywords find the usage page')
    assert.ok(searchPalette(english, '插话').includes('/features/ai/ambient'), 'Chinese keywords still match in English')
  } finally { english.close() }
})

/**
 * Plugin pages as `loadConsoleEntries` registers them (ADR 0063 决策 3): the planned tab route, and for an
 * adapter page the hidden redirect at its old path, which `registerPluginPageRedirect` records. Lottery declares the
 * alias 抽奖 for 彩票推荐 (`definePage({ keywords })`), RSS still declares a section.
 */
function pluginPageRoutes() {
  const planned = [
    [{ path: '/lottery', name: '彩票推荐', meta: { titleI18n: { en: 'Lottery picks' } } }, { id: 'index', owner: 'root/lottery', route: '/lottery', meta: { keywords: { 'zh-CN': ['抽奖'], en: ['raffle'] } } }],
    [{ path: '/rss', name: 'RSS 订阅', meta: { section: 'ops' } }, { id: 'index', owner: 'root/rss', route: '/rss', section: 'ops' }],
    [{ path: '/icqq', name: 'ICQQ' }, { id: 'index', owner: 'root/adapter-icqq', route: '/icqq', blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'icqq' } }],
    [{ path: '/sandbox', name: '会话' }, { id: 'index', owner: 'root/sandbox', route: '/sandbox' }],
  ].map(([route, entry]) => taxonomy.planPluginRoute(route, pluginPages.describePluginPage(entry)))
  const out = []
  for (const plan of planned) {
    if (plan.page) out.push(plan.page)
    if (plan.redirect) { registerPluginPageRedirect(plan.redirect.path, plan.redirectTo); out.push(plan.redirect) }
  }
  return out
}

test('unpinned plugin pages collapse under 应用 submenu (default collapsed), while Sandbox stays in 会话', () => {
  const plugins = pluginPageRoutes()
  const f = fixture({ routes: [...routes.filter(route => !['/calendar', '/unclassified', '/backup', '/chat'].includes(route.path)), ...plugins], path: '/dashboard' })
  try {
    let tree = f.render()
    const links = navLinks(tree)
    for (const path of ['/lottery', '/plugins/lottery/index', '/rss', '/plugins/rss/index', '/icqq', '/scope']) assert.ok(!links.includes(path), `${path} starts collapsed or hidden`)
    assert.ok(links.includes('/scope/icqq'), 'installed adapter appears under 渠道 submenu')
    assert.ok(links.includes('/chat'), 'the Sandbox keeps its 会话 entry')
    const appsBtn = nodes(nav(tree, '主导航')).find(node => node.type === 'button' && text(node).includes('应用'))
    assert.ok(appsBtn, 'two unpinned plugin tabs collapse behind 应用 submenu')
    assert.equal(appsBtn.props['aria-expanded'], false, '应用 submenu defaults to collapsed')
    assert.ok(text(appsBtn).includes('2'), 'collapsed 应用 trigger displays compact count badge')
    appsBtn.props.onClick()
    tree = f.render()
    assert.equal(globalThis.localStorage.getItem('zhin.console.nav.apps-collapsed'), '0', 'expanding persists open state')
    assert.ok(navLinks(tree).includes('/plugins/lottery/index'))
    assert.ok(navLinks(tree).includes('/plugins/rss/index'))
  } finally { f.close(); clearPluginPageRedirects() }
})

test('the command palette finds installed plugin pages and commands accurately', () => {
  const plugins = pluginPageRoutes()
  pluginPages.setPluginDirectory(pluginPages.readPluginDirectory({ data: [{ name: 'lottery', instanceKey: 'lottery', packageName: '@zhin.js/plugin-lottery', description: '按规则推荐号码' }] }))
  const f = fixture({ routes: [...paletteRoutes.filter(route => route.path !== '/chat'), ...plugins], path: '/dashboard', command: true })
  try {
    const paths = paletteItemPaths(f.render())
    assert.ok(paths.includes('/plugins/lottery/index') && paths.includes('/plugins/rss/index'), 'plugin pages open at their tab')
    assert.ok(paths.includes('/scope/icqq'), 'the adapter page opens its adapter object page')
    for (const path of ['/lottery', '/rss', '/icqq']) assert.ok(!paths.includes(path), `${path} is not listed`)
    assert.equal(paths.length, new Set(paths).size, 'every destination appears once')
    const group = nodes(f.tree).find(node => node.type === 'section' && node.props['aria-label'] === '插件')
    assert.ok(nodes(group).some(node => node.key === '/plugins/lottery/index'), 'plugin pages are grouped under 插件')
    for (const query of ['抽奖', 'raffle', 'lottery', '@zhin.js/plugin-lottery', '推荐号码', '彩票推荐']) assert.deepEqual(searchPalette(f, query).filter(path => path.startsWith('/plugins/lottery')), ['/plugins/lottery/index'], `“${query}” finds 彩票推荐`)
    assert.ok(searchPalette(f, 'rss').includes('/plugins/rss/index'))
    assert.ok(searchPalette(f, 'icqq').includes('/scope/icqq'))
    searchPalette(f, 'lottery')
    assert.ok(text(f.tree).includes('lottery · 按规则推荐号码'), 'the description names the plugin')
  } finally { f.close() }
  const english = fixture({ routes: plugins, path: '/dashboard', command: true, locale: 'en' })
  try {
    assert.ok(searchPalette(english, '抽奖').includes('/plugins/lottery/index'), 'aliases of every language match in English')
    assert.ok(searchPalette(english, 'Lottery picks').includes('/plugins/lottery/index'), 'the translated title matches')
  } finally { english.close(); clearPluginPageRedirects(); pluginPages.setPluginDirectory(null) }
})

test('mobile Escape leaves a top-level Radix dismissal consumed before closing the drawer on the next Escape', () => {
  const f = fixture({ routes, mobile: true, runEffects: true })
  try {
    let tree = f.render()
    mobileMenuButton(tree).props.onClick()
    assert.equal(sidebar(f.render()).props.inert, false)
    // Radix's document-capture DismissableLayer consumes this same event before window bubbling.
    const menuEscape = new Event('keydown', { cancelable: true })
    Object.defineProperty(menuEscape, 'key', { value: 'Escape' })
    menuEscape.preventDefault()
    f.keyDown(menuEscape)
    assert.equal(sidebar(f.render()).props.inert, false, 'dismissing the menu leaves its drawer and trigger available')
    const drawerEscape = new Event('keydown', { cancelable: true })
    Object.defineProperty(drawerEscape, 'key', { value: 'Escape' })
    f.keyDown(drawerEscape)
    assert.equal(sidebar(f.render()).props.inert, true)
    assert.equal(globalThis.document.body.style.overflow, '', 'closing restores document scrolling')
  } finally { f.close() }
})


test('a group whose single page carries the group name omits its repeated heading', () => {
  const f = fixture({ routes: routes.filter(route => route.path !== '/scope' && route.path !== '/schedules'), mobile: true })
  try {
    const primary = nav(f.render(), '主导航')
    assert.ok(nodes(primary).some(node => node.type === 'a' && node.props.to === '/chat'))
    const headings = nodes(primary).filter(node => node.props?.className === 'console-nav-group-label').map(text)
    assert.ok(!headings.includes('会话'))
    assert.ok(!headings.includes('总览'))
  } finally { f.close() }
})

test('the command palette hides pages the principal cannot see and groups results by section', () => {
  const f = fixture({ routes, path: '/dashboard', command: true, access: createConsoleAccess({ permissions: ['status.view'] }) })
  try {
    const paths = paletteItemPaths(f.render())
    assert.ok(paths.includes('/logs'))
    assert.ok(!paths.includes('/ops/config') && !paths.includes('/plugins'), 'pages outside the granted sections stay out')
  } finally { f.close() }
})

test('the bottom log panel is non-modal on wide screens: the shell keeps the page interactive, only the phone sheet makes it inert', () => {
  const inertOf = tree => ({
    shellContent: nodes(tree).find(node => node.type === 'div' && node.props.inert !== undefined).props.inert,
    sidebar: sidebar(tree).props.inert,
  })
  const closed = fixture({ routes, path: '/dashboard' })
  try {
    const tree = closed.render()
    assert.equal(nodes(tree).filter(node => node.type === 'log-panel').length, 1, 'mounted once in the shell')
    const actions = nodes(tree).find(node => node.props?.className === 'console-topbar-actions')
    assert.ok(nodes(actions).some(node => node.type === 'log-panel-button'), 'the toggle sits with the top-bar actions')
    assert.deepEqual(inertOf(tree), { shellContent: false, sidebar: false })
  } finally { closed.close() }
  const docked = fixture({ routes, path: '/dashboard', logPanel: { visible: true, modal: false } })
  try {
    const tree = docked.render()
    assert.deepEqual(inertOf(tree), { shellContent: false, sidebar: false }, 'no inert while the docked panel is open')
    assert.ok(!nodes(tree).some(node => typeof node.props?.className === 'string' && /scrim/.test(node.props.className) && node.props.className.includes('is-open')), 'no backdrop')
  } finally { docked.close() }
  const sheet = fixture({ routes, path: '/dashboard', mobile: true, logPanel: { visible: true, modal: true } })
  try { assert.deepEqual(inertOf(sheet.render()), { shellContent: true, sidebar: true }, 'the phone sheet is modal') } finally { sheet.close() }
})

test('command center offers 打开日志面板 with its shortcut, runs it in place and hides it from principals who cannot see /logs', () => {
  const oldFrame = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = callback => { callback(); return 1 }
  logPanelStoreModule.closeLogPanel()
  const f = fixture({ routes, path: '/ops/schedules', command: true })
  try {
    const tree = f.render()
    const item = nodes(tree).find(node => node.type === 'button' && node.props.role === 'option' && text(node).includes('打开日志面板'))
    assert.ok(item, 'listed as a quick action')
    assert.ok(nodes(item).some(node => node.type === 'kbd' && text(node) === logPanelModel.LOG_PANEL_SHORTCUT_LABEL), 'shows Ctrl `')
    const footer = nodes(tree).find(node => node.type === 'footer')
    assert.match(text(footer), /Ctrl `日志面板/, 'the footer documents the shortcut')
    item.props.onClick()
    assert.equal(logPanelStoreModule.logPanelStore.get().open, true, 'opens the panel')
    assert.deepEqual(f.events, [], 'and does not navigate')
  } finally { f.close(); logPanelStoreModule.closeLogPanel(); globalThis.requestAnimationFrame = oldFrame }
  const noStatus = fixture({ routes, command: true, access: createConsoleAccess({ permissions: ['ops.schedule.read'] }) })
  try {
    const tree = noStatus.render()
    assert.ok(!text(tree).includes('打开日志面板'))
    assert.ok(!text(nodes(tree).find(node => node.type === 'footer')).includes('日志面板'))
  } finally { noStatus.close() }
  const noLogsRoute = fixture({ routes: routes.filter(route => route.path !== '/logs'), command: true })
  try { assert.ok(!text(noLogsRoute.render()).includes('打开日志面板')) } finally { noLogsRoute.close() }
})

test('the command palette finds installed plugins without a page of their own, only once a query is typed', () => {
  pluginPages.setPluginDirectory(pluginPages.readPluginDirectory({ data: [
    { name: 'weather', instanceKey: 'weather', packageName: '@zhin.js/plugin-weather', description: '查询城市天气' },
    { name: 'sign-in', instanceKey: 'sign-in', description: '每日签到与积分' },
  ] }))
  const f = fixture({ routes: paletteRoutes, path: '/dashboard', command: true })
  try {
    const idle = paletteItemPaths(f.render())
    assert.ok(!idle.some(path => path === '/plugins/weather' || path === '/plugins/sign-in'), 'the idle palette does not list every plugin')
    assert.ok(searchPalette(f, 'weather').includes('/plugins/weather'), '“weather” finds the plugin')
    assert.ok(searchPalette(f, '天气').includes('/plugins/weather'), 'the description matches')
    assert.ok(searchPalette(f, '签到').includes('/plugins/sign-in'), '“签到” finds the sign-in plugin')
  } finally { f.close(); pluginPages.setPluginDirectory(null) }
})

test('访问控制 is collapsed by default and expands automatically when an access route is active', () => {
  const accessRoutes = [
    ...routes,
    { path: '/access/users', name: '用户', meta: { group: '访问控制', order: 0 } },
    { path: '/access/roles', name: 'Console 角色', meta: { group: '访问控制', order: 1 } },
    { path: '/access/tokens', name: 'API 令牌', meta: { group: '访问控制', order: 2 } },
    { path: '/access/audit', name: '审计日志', meta: { group: '访问控制', order: 3 } },
  ]
  const idle = fixture({ routes: accessRoutes, path: '/dashboard' })
  try {
    const tree = idle.render()
    const toggle = nodes(nav(tree, '主导航')).find(node => node.type === 'button' && text(node).includes('访问控制'))
    assert.equal(toggle.props['aria-expanded'], false)
    assert.equal(nodes(nav(tree, '主导航')).some(node => node.type === 'a' && node.props.to === '/access/roles'), false)
  } finally { idle.close() }
  const active = fixture({ routes: accessRoutes, path: '/access/roles' })
  try {
    const tree = active.render()
    const toggle = nodes(nav(tree, '主导航')).find(node => node.type === 'button' && text(node).includes('访问控制'))
    assert.equal(toggle.props['aria-expanded'], true)
    assert.equal(nodes(nav(tree, '主导航')).find(node => node.type === 'a' && node.props.to === '/access/roles').props['aria-current'], 'page')
  } finally { active.close() }
  assert.doesNotMatch(layoutSource, /<Segmented|useNavigate/)
})

test('渠道 renders as a collapsible 2-level submenu without /scope overview and auto-expands for /scope/:adapter routes', () => {
  const adapterEntries = [
    [{ path: '/qq', name: 'QQ', icon: 'Bot' }, { id: 'index', owner: 'root/adapter-qq', route: '/qq', blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'qq' } }],
    [{ path: '/icqq', name: 'ICQQ', icon: 'QrCode' }, { id: 'index', owner: 'root/adapter-icqq', route: '/icqq', blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'icqq' } }],
    [{ path: '/github', name: 'GitHub', icon: 'Github' }, { id: 'index', owner: 'root/adapter-github', route: '/github', blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'github' } }],
    [{ path: '/slack', name: 'Slack', icon: 'Hash' }, { id: 'index', owner: 'root/adapter-slack', route: '/slack', blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'slack' } }],
  ].map(([route, entry]) => taxonomy.planPluginRoute(route, pluginPages.describePluginPage(entry)).redirect)

  const channelRoutes = [
    { path: '/dashboard', name: '总览', meta: { group: '总览', order: 0 } },
    { path: '/chat', name: '会话', meta: { group: '会话', order: 0 } },
    { path: '/scope', name: '账号与会话', meta: { group: '渠道', hideInMenu: true } },
    { path: '/scope/:adapter', name: '适配器详情', parent: '/scope', meta: { group: '渠道', hideInMenu: true } },
    { path: '/scope/:adapter/:endpoint', name: '聊天账号详情', parent: '/scope/:adapter', meta: { group: '渠道', hideInMenu: true } },
    ...adapterEntries,
  ]

  const f = fixture({ routes: channelRoutes, path: '/dashboard' })
  try {
    let tree = f.render()
    const primary = nav(tree, '主导航')
    const toggle = nodes(primary).find(node => node.type === 'button' && text(node).includes('渠道'))
    assert.ok(toggle, '渠道 parent submenu trigger is rendered')
    assert.equal(toggle.props['aria-expanded'], true, '渠道 submenu is expanded by default when channels exist')
    const links = navLinks(tree)
    assert.ok(!links.includes('/scope'), '/scope overview link is excluded from the sidebar')
    assert.deepEqual(
      links.filter(to => to.startsWith('/scope/')),
      ['/scope/qq', '/scope/icqq', '/scope/github', '/scope/slack'],
      'all installed adapters render as child links under 渠道',
    )
    const subitems = nodes(primary).filter(node => node.type === 'a' && node.props.to.startsWith('/scope/'))
    for (const item of subitems) {
      assert.ok(item.props.className.includes('console-nav-subitem'), `${item.props.to} is styled as an indented child item`)
    }

    // Collapse the 渠道 submenu
    toggle.props.onClick()
    tree = f.render()
    const collapsedToggle = nodes(nav(tree, '主导航')).find(node => node.type === 'button' && text(node).includes('渠道'))
    assert.equal(collapsedToggle.props['aria-expanded'], false)
    assert.equal(navLinks(tree).some(to => to.startsWith('/scope/')), false, 'collapsing hides channel child items')

    // Re-expand the 渠道 submenu
    collapsedToggle.props.onClick()
    tree = f.render()
    assert.equal(nodes(nav(tree, '主导航')).find(node => node.type === 'button' && text(node).includes('渠道')).props['aria-expanded'], true)
    assert.equal(navLinks(tree).filter(to => to.startsWith('/scope/')).length, 4)
  } finally { f.close() }

  // Active /scope/:adapter/:endpoint route keeps 渠道 expanded and highlights the matching channel child
  const activeChannel = fixture({ routes: channelRoutes, path: '/scope/qq/bot-1' })
  try {
    globalThis.localStorage.setItem('zhin.console.nav.channels-collapsed', '1')
    const tree = activeChannel.render()
    const primary = nav(tree, '主导航')
    const toggle = nodes(primary).find(node => node.type === 'button' && text(node).includes('渠道'))
    assert.equal(toggle.props['aria-expanded'], true, '渠道 auto-expands on /scope/:adapter... even when previously collapsed')
    const qqLink = nodes(primary).find(node => node.type === 'a' && node.props.to === '/scope/qq')
    assert.equal(qqLink.props['aria-current'], 'page')
    assert.ok(qqLink.props.className.includes('is-active'))
    const icqqLink = nodes(primary).find(node => node.type === 'a' && node.props.to === '/scope/icqq')
    assert.equal(icqqLink.props['aria-current'], undefined)
  } finally { activeChannel.close() }

  // English locale uses "Channels"
  const english = fixture({ routes: channelRoutes, path: '/dashboard', locale: 'en' })
  try {
    const primary = nav(english.render(), translate('en', '主导航'))
    const toggle = nodes(primary).find(node => node.type === 'button' && text(node).includes('Channels'))
    assert.ok(toggle, 'English locale labels the submenu Channels')
  } finally { english.close() }
})

test('应用 submenu auto-expands on child route, supports star-pinning persistence, and localizes to Apps', () => {
  const plugins = pluginPageRoutes()
  const baseRoutes = [
    ...routes.filter(route => !['/calendar', '/unclassified', '/backup', '/chat'].includes(route.path)),
    ...plugins,
  ]

  // 1. Default collapsed, star-pinning moves an app to top-level above 应用 and persists to localStorage
  const f = fixture({ routes: baseRoutes, path: '/dashboard' })
  try {
    let tree = f.render()
    const primary = nav(tree, '主导航')
    const toggle = nodes(primary).find(node => node.type === 'button' && text(node).includes('应用'))
    assert.ok(toggle, '应用 submenu trigger is rendered')
    assert.equal(toggle.props['aria-expanded'], false, '应用 defaults to collapsed')
    assert.ok(
      nodes(toggle).some(node => node.props?.className === 'console-nav-submenu-count' && text(node) === '2'),
      'count badge shows 2 unpinned apps while collapsed',
    )

    // Expand 应用 and verify indented subitems + star pin button
    toggle.props.onClick()
    tree = f.render()
    const expandedPrimary = nav(tree, '主导航')
    const rssLink = nodes(expandedPrimary).find(node => node.type === 'a' && node.props.to === '/plugins/rss/index')
    assert.ok(rssLink, 'RSS appears inside expanded 应用 submenu')
    assert.ok(rssLink.props.className.includes('console-nav-subitem'), 'unpinned child uses console-nav-subitem styling')
    const pinRssBtn = nodes(expandedPrimary).find(node => node.type === 'button' && node.props['aria-label'] === '置顶 RSS 订阅')
    assert.ok(pinRssBtn, 'each child app exposes a star pin button')
    assert.equal(pinRssBtn.props['aria-pressed'], false)

    // Pin RSS -> persists in zhin.console.nav.pinned-apps
    pinRssBtn.props.onClick()
    tree = f.render()
    assert.deepEqual(
      JSON.parse(globalThis.localStorage.getItem('zhin.console.nav.pinned-apps')),
      ['/plugins/rss/index'],
      'pinning persists route path array to zhin.console.nav.pinned-apps',
    )

    // Collapse 应用 -> pinned RSS stays visible as a top-level quick link while Lottery stays tucked inside 应用 (1)
    const openToggle = nodes(nav(tree, '主导航')).find(node => node.type === 'button' && text(node).includes('应用'))
    openToggle.props.onClick()
    tree = f.render()
    assert.equal(globalThis.localStorage.getItem('zhin.console.nav.apps-collapsed'), '1')
    const collapsedPrimary = nav(tree, '主导航')
    const pinnedRssLink = nodes(collapsedPrimary).find(node => node.type === 'a' && node.props.to === '/plugins/rss/index')
    assert.ok(pinnedRssLink, 'pinned RSS stays visible outside collapsed 应用 submenu')
    assert.ok(!pinnedRssLink.props.className.includes('console-nav-subitem'), 'pinned quick link renders at top level')
    assert.ok(!navLinks(tree).includes('/plugins/lottery/index'), 'unpinned Lottery stays collapsed inside 应用')
    const collapsedToggle = nodes(collapsedPrimary).find(node => node.type === 'button' && text(node).includes('应用'))
    assert.ok(
      nodes(collapsedToggle).some(node => node.props?.className === 'console-nav-submenu-count' && text(node) === '1'),
      'count badge updates to 1 remaining unpinned app',
    )

    // Unpin RSS -> returns to collapsed 应用 submenu
    const unpinRssBtn = nodes(collapsedPrimary).find(node => node.type === 'button' && node.props['aria-label'] === '取消置顶 RSS 订阅')
    assert.ok(unpinRssBtn, 'pinned quick link exposes an unpin star button')
    assert.equal(unpinRssBtn.props['aria-pressed'], true)
    unpinRssBtn.props.onClick()
    tree = f.render()
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('zhin.console.nav.pinned-apps')), [])
    assert.ok(!navLinks(tree).includes('/plugins/rss/index'), 'unpinned RSS returns inside collapsed 应用')
  } finally { f.close() }

  // 2. Navigating directly to an unpinned child plugin page auto-expands 应用 even when collapsed in storage
  const activeApp = fixture({ routes: baseRoutes, path: '/plugins/rss/index' })
  try {
    globalThis.localStorage.setItem('zhin.console.nav.apps-collapsed', '1')
    const tree = activeApp.render()
    const primary = nav(tree, '主导航')
    const toggle = nodes(primary).find(node => node.type === 'button' && text(node).includes('应用'))
    assert.equal(toggle.props['aria-expanded'], true, '应用 auto-expands when visiting a child plugin route')
    const rssLink = nodes(primary).find(node => node.type === 'a' && node.props.to === '/plugins/rss/index')
    assert.equal(rssLink.props['aria-current'], 'page')
    assert.ok(rssLink.props.className.includes('is-active'))
  } finally { activeApp.close() }

  // 3. Pre-persisted pinned apps restore on load and English locale labels the submenu "Apps" (not "Apply")
  const english = fixture({ routes: baseRoutes, path: '/dashboard', locale: 'en' })
  try {
    globalThis.localStorage.setItem('zhin.console.nav.pinned-apps', JSON.stringify(['/plugins/lottery/index']))
    const tree = english.render()
    const primary = nav(tree, translate('en', '主导航'))
    const toggle = nodes(primary).find(node => node.type === 'button' && text(node).includes('Apps'))
    assert.ok(toggle, 'English locale labels the submenu Apps')
    assert.ok(!text(toggle).includes('Apply'), 'contextual nav translation avoids verb Apply')
    assert.equal(toggle.props['aria-expanded'], false)
    assert.ok(nodes(primary).some(node => node.type === 'a' && node.props.to === '/plugins/lottery/index'), 'pre-pinned app renders at top level on load')
  } finally { english.close(); clearPluginPageRedirects() }
})
