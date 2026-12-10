import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { matchPath } from 'react-router-dom'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { resolveNavigationLocation } from '../console-ui/src/navigation-location.mjs'

const require = createRequire(import.meta.url)
const source = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
function compile(code, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', output)(name => Object.hasOwn(mocks, name) ? mocks[name] : name.endsWith('.css') ? {} : require(name), module, module.exports)
  return module.exports
}
const taxonomy = compile(await source('navigation-taxonomy.ts'), {})
const navigation = compile(await source('i18n/navigation.ts'), { './locale.mjs': { translate } })
const layoutSource = await source('layouts/dashboard.tsx')
const mobileHookSource = await source('hooks/useIsMobile.ts')
const devModeHookSource = await source('hooks/useDeveloperMode.ts')
const pluginPagesSource = await source('utils/plugin-pages.ts')
const commandSource = await source('components/ConsoleCommandCenter.tsx')
const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : []
const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''
const ui = names => Object.fromEntries(names.map(name => [name, name]))

function fixture({ routes, path = '/chat', mobile = false, collapsed = false, developerMode = false, locale = 'zh-CN', command = false, runEffects = false }) {
  const slots = [], events = []
  const initialEntries = []
  if (collapsed) initialEntries.push(['zhin.console.nav.collapsed', '1'])
  if (developerMode) initialEntries.push(['zhin.console.developer-mode', '1'])
  const saved = new Map(initialEntries)
  let cursor = 0, tree, pendingEffects = []
  const listeners = new Map()
  const hooks = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial; return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }] },
    useRef(initial) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }) },
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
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
  const i18n = { locale, t: (message, values) => translate(locale, message, values) }
  const mocks = {
    react: hooks,
    'react-router-dom': { Link: 'a', Outlet: 'outlet', useLocation: () => ({ pathname: path, search: '' }), useNavigate: () => value => events.push(value), matchPath },
    'lucide-react': new Proxy({}, { get: (_target, key) => key }),
    '@zhin.js/client': { app: { subscribe() {}, _getRoutes: () => routes }, cn: (...values) => values.filter(Boolean).join(' '), useWebSocket: () => ({ connected: true }) },
    '../i18n': { useI18n: () => i18n }, '../i18n/locale.mjs': { translate }, '../i18n/navigation': navigation,
    '../navigation-taxonomy': taxonomy, '../navigation-location.mjs': { resolveNavigationLocation },
    '../components/sidebarMenuIcons': { getSidebarLucideIcon: () => 'icon' }, './sidebarMenuIcons': { getSidebarLucideIcon: () => 'icon' },
    '../components/LanguageSelect': { LanguageSelect: 'language-select' }, '../components/ThemeToggle': { ThemeToggle: 'theme-toggle' },
    '../components/ui/button': { Button: 'button', buttonVariants: () => '' }, '../components/ui/scroll-area': { ScrollArea: 'scroll-area' },
    '../components/ui/tooltip': ui(['Tooltip', 'TooltipTrigger', 'TooltipContent']),
    './ui/dialog': ui(['Dialog', 'DialogContent', 'DialogDescription', 'DialogTitle']),
    '../utils/auth': { notifyAuthRequired() {} }, '../utils/demo-mode': { isDemoMode: () => false },
    '../components/DemoOnboarding': { reopenDemoOnboarding() {} }, '../components/ConsoleCommandCenter': { ConsoleCommandCenter: 'command-center' },
  }
  mocks['../hooks/useIsMobile'] = compile(mobileHookSource, { react: hooks })
  mocks['../hooks/useDeveloperMode'] = compile(devModeHookSource, { react: hooks })
  mocks['../utils/plugin-pages'] = compile(pluginPagesSource, { react: hooks, '@zhin.js/client': mocks['@zhin.js/client'] })
  const module = compile(command ? commandSource : layoutSource, mocks)
  return {
    events,
    saved,
    render() {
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
  { path: '/dashboard', name: '总览', meta: { group: '总览', order: 0 } },
  { path: '/chat', name: '会话', meta: { group: '会话', order: 0 } },
  { path: '/endpoints', name: '聊天账号', meta: { group: '聊天账号', order: 0, hideInMenu: true } },
  { path: '/endpoints/:adapter/:endpointId', name: '账号会话', parent: '/endpoints', meta: { group: '聊天账号', hideInMenu: true } },
  { path: '/ai', name: 'AI 中心', meta: { group: 'AI 中心', order: 0 } },
  { path: '/agent/models', name: '个人模型', parent: '/ai', meta: { group: 'AI 中心', hideInMenu: true } },
  { path: '/plugins', name: '插件中心', meta: { group: '插件', order: 0 } },
  { path: '/config', name: '系统设置', meta: { group: '设置', order: 0 } },
  { path: '/logs', name: '运行记录', meta: { group: '运行维护', order: 0, developerOnly: true } },
  { path: '/database', name: '数据库', meta: { group: '运行维护', order: 1, developerOnly: true } },
  { path: '/secret-diagnostic', name: 'Hidden diagnostic', meta: { group: '运行维护', hideInMenu: true, developerOnly: true } },
  { path: '/calendar', name: 'Calendar', meta: { group: 'My tools' } },
  { path: '/unclassified', name: 'Another plugin' },
  { path: '/:adapter/:endpointId', name: '账号会话', meta: { group: '总览', hideInMenu: true, fullWidth: true } },
]

const nav = (tree, label) => nodes(tree).find(node => node.type === 'nav' && node.props['aria-label'] === label)

test('standard mode hides developer routes while keeping 5-entry IA, settings link, dev switch and third-party plugins', () => {
  const f = fixture({ routes })
  try {
    const tree = f.render()
    const primary = nav(tree, '主导航')
    const devNav = nav(tree, '开发者工具')
    const secondary = nav(tree, '设置与开发者模式')
    assert.deepEqual(
      nodes(primary).filter(node => node.type === 'a').map(node => node.props.to),
      ['/dashboard', '/chat', '/ai', '/plugins', '/calendar'],
    )
    assert.equal(devNav, undefined, 'developer tools section is hidden in Standard Mode')
    assert.deepEqual(nodes(secondary).filter(node => node.type === 'a').map(node => node.props.to), ['/config'])
    const toggle = nodes(secondary).find(node => node.type === 'button' && node.props.role === 'switch')
    assert.equal(toggle.props['aria-label'], '开发者模式')
    assert.equal(toggle.props['aria-checked'], false)
    assert.equal(nodes(tree).find(node => node.props?.className === 'console-sidebar-brand').props.to, '/')
  } finally { f.close() }
})

test('toggling Developer Mode reveals developer tools section and persists preference', () => {
  const f = fixture({ routes })
  try {
    let tree = f.render()
    assert.equal(nav(tree, '开发者工具'), undefined)
    const toggle = nodes(nav(tree, '设置与开发者模式')).find(node => node.type === 'button' && node.props.role === 'switch')
    toggle.props.onClick()
    tree = f.render()
    assert.equal(f.saved.get('zhin.console.developer-mode'), '1')
    const updatedToggle = nodes(nav(tree, '设置与开发者模式')).find(node => node.type === 'button' && node.props.role === 'switch')
    assert.equal(updatedToggle.props['aria-checked'], true)
    const devNav = nav(tree, '开发者工具')
    assert.ok(devNav, 'developer tools section appears when Developer Mode is enabled')
    assert.deepEqual(nodes(devNav).filter(node => node.type === 'a').map(node => node.props.to), ['/logs', '/database'])
    const brand = nodes(tree).find(node => node.props?.className === 'console-sidebar-brand')
    assert.ok(text(brand).includes('开发者'), 'brand header displays subtle developer badge')
  } finally { f.close() }
})

test('nested URLs select their parent hub and deep-linking a developer route reveals it in sidebar', () => {
  const account = fixture({ routes, path: '/endpoints/qq/bot' })
  try {
    const tree = account.render()
    assert.equal(nodes(nav(tree, '主导航')).some(node => node.props?.to === '/endpoints'), false, 'hidden /endpoints route stays absent from sidebar even on deep link')
    assert.equal(text(nav(tree, '当前位置')), '聊天账号账号会话')
  } finally { account.close() }

  const aiSub = fixture({ routes, path: '/agent/models' })
  try { assert.equal(nodes(nav(aiSub.render(), '主导航')).find(node => node.props?.['aria-current'] === 'page').props.to, '/ai') } finally { aiSub.close() }

  const devDeepLink = fixture({ routes, path: '/logs', developerMode: false })
  try {
    const devNav = nav(devDeepLink.render(), '开发者工具')
    assert.ok(devNav, 'deep-linking a developer route temporarily reveals developer navigation')
    assert.equal(nodes(devNav).find(node => node.props?.['aria-current'] === 'page').props.to, '/logs')
  } finally { devDeepLink.close() }

  const adapterEndpoint = fixture({ routes: [...routes, { path: '/kook', name: 'KOOK', meta: { group: '插件' } }], path: '/kook/full-bot-kook' })
  try {
    const tree = adapterEndpoint.render()
    assert.equal(text(nav(tree, '当前位置')), 'KOOKfull-bot-kook')
    assert.equal(nodes(nav(tree, '主导航')).find(node => node.props?.['aria-current'] === 'page')?.props?.to, '/kook')
    const routeView = nodes(tree).find(node => node.props?.className?.includes('console-route-view'))
    assert.ok(routeView?.props?.className?.includes('console-page-flush'), 'adapter endpoint detail renders flush')
    assert.ok(routeView?.props?.className?.includes('max-w-none'), 'adapter endpoint detail renders full width')
  } finally { adapterEndpoint.close() }
})

test('collapsed navigation retains named controls and mobile hidden navigation cannot receive focus', () => {
  const compact = fixture({ routes, collapsed: true })
  try {
    const tree = compact.render(), secondary = nav(tree, '设置与开发者模式')
    assert.equal(nodes(secondary).find(node => node.type === 'a' && node.props.to === '/config').props['aria-label'], '系统设置')
    assert.equal(nodes(secondary).find(node => node.type === 'button' && node.props.role === 'switch').props['aria-label'], '开发者模式')
    assert.equal(nodes(nav(tree, '主导航')).find(node => node.type === 'a' && node.props.to === '/calendar').props['aria-label'], 'Calendar')
  } finally { compact.close() }

  const mobile = fixture({ routes, mobile: true })
  try {
    let tree = mobile.render()
    assert.equal(nodes(tree).find(node => node.type === 'aside').props.inert, true)
    nodes(tree).find(node => node.type === 'button' && node.props['aria-label'] === '打开菜单').props.onClick()
    tree = mobile.render()
    assert.equal(nodes(tree).find(node => node.type === 'aside').props.inert, false)
    assert.equal(nodes(tree).find(node => node.props?.className === 'flex flex-col flex-1 overflow-hidden min-w-0 w-full').props.inert, true)
    nodes(nav(tree, '设置与开发者模式')).find(node => node.type === 'a').props.onClick()
    assert.equal(nodes(mobile.render()).find(node => node.type === 'aside').props.inert, true)
  } finally { mobile.close() }
})

test('explicit legacy Advanced plugin groups retain their collapsed preference', () => {
  const f = fixture({ routes: [...routes, { path: '/legacy', name: 'Legacy tools', meta: { group: '高级' } }] })
  try {
    let primary = nav(f.render(), '主导航')
    assert.ok(!nodes(primary).some(node => node.type === 'a' && node.props.to === '/legacy'))
    nodes(primary).find(node => node.type === 'button' && text(node) === '高级').props.onClick()
    primary = nav(f.render(), '主导航')
    assert.ok(nodes(primary).some(node => node.type === 'a' && node.props.to === '/legacy'))
  } finally { f.close() }
})

test('breadcrumbs omit repeated group names and explicit translated plugin titles are preserved', () => {
  const f = fixture({ routes: [...routes, { path: '/translated', name: '日历', meta: { group: '插件', titleI18n: { en: 'Team calendar' } } }], path: '/endpoints', locale: 'en' })
  try {
    let tree = f.render(), breadcrumb = nav(tree, translate('en', '当前位置'))
    assert.equal(text(breadcrumb), 'Chat accounts')
    const moreBtn = nodes(nav(tree, translate('en', '主导航'))).find(node => node.type === 'button' && text(node).includes('More ('))
    assert.ok(moreBtn, 'translated plugin page is folded under More by default')
    moreBtn.props.onClick()
    tree = f.render()
    assert.ok(nodes(nav(tree, translate('en', '主导航'))).some(node => node.type === 'a' && text(node) === 'Team calendar'))
  } finally { f.close() }
})

test('command center supports new AI hub, tags developer routes, and omits unregistered destinations', () => {
  const f = fixture({ routes, path: '/plugins', command: true })
  try {
    const tree = f.render()
    assert.equal(nodes(tree).filter(node => node.type === 'button' && text(node).includes('与 Agent 对话并处理工作')).length, 1, 'the registered workspace appears once in command results')
    const aiHub = nodes(tree).find(node => node.type === 'button' && text(node).includes('管理模型策略、群聊插话、技能助手与 AI 用量'))
    assert.ok(aiHub, 'AI hub appears in command center with description')
    const devRoute = nodes(tree).find(node => node.type === 'button' && text(node).includes('数据库'))
    assert.ok(devRoute, 'developer routes remain searchable via Cmd+K even in Standard Mode')
    assert.ok(text(devRoute).includes('开发者'), 'developer route displays subtle developer tag')
    const enter = nodes(tree).find(node => node.type === 'button' && text(node).includes('进入会话'))
    enter.props.onClick(); assert.deepEqual(f.events, ['/chat'])
  } finally { f.close() }

  const missing = fixture({ routes: routes.filter(route => route.path !== '/chat'), command: true })
  try { assert.ok(!text(missing.render()).includes('进入会话')) } finally { missing.close() }
})

test('mobile Escape leaves a top-level Radix dismissal consumed before closing the drawer on the next Escape', () => {
  const f = fixture({ routes, mobile: true, runEffects: true })
  try {
    let tree = f.render()
    nodes(tree).find(node => node.type === 'button' && node.props['aria-label'] === '打开菜单').props.onClick()
    assert.equal(nodes(f.render()).find(node => node.type === 'aside').props.inert, false)
    // Radix's document-capture DismissableLayer consumes this same event before window bubbling.
    const menuEscape = new Event('keydown', { cancelable: true })
    Object.defineProperty(menuEscape, 'key', { value: 'Escape' })
    menuEscape.preventDefault()
    f.keyDown(menuEscape)
    assert.equal(nodes(f.render()).find(node => node.type === 'aside').props.inert, false, 'dismissing the menu leaves its drawer and trigger available')
    const drawerEscape = new Event('keydown', { cancelable: true })
    Object.defineProperty(drawerEscape, 'key', { value: 'Escape' })
    f.keyDown(drawerEscape)
    assert.equal(nodes(f.render()).find(node => node.type === 'aside').props.inert, true)
    assert.equal(globalThis.document.body.style.overflow, '', 'closing restores document scrolling')
  } finally { f.close() }
})

test('single-item and same-named primary groups omit redundant headings while distinct multi-item groups keep theirs', () => {
  const f = fixture({ routes: [...routes, { path: '/agent/sessions', name: '聊天记录', meta: { group: '会话', order: 1 } }] })
  try {
    const primary = nav(f.render(), '主导航')
    assert.deepEqual(
      nodes(primary).filter(node => node.type === 'a').map(node => node.props.to),
      ['/dashboard', '/chat', '/agent/sessions', '/ai', '/plugins', '/calendar'],
    )
    const headings = nodes(primary).filter(node => node.props?.className === 'console-nav-group-label').map(text)
    assert.ok(!headings.includes('会话'), 'same-named group omits redundant heading')
    assert.ok(!headings.includes('总览'), 'single-item group omits redundant heading')
    assert.ok(!headings.includes('插件'), 'plugin custom pages converge cleanly under More button without redundant group heading')
  } finally { f.close() }
})

test('plugin group converges unpinned custom pages under More and expands in-place, while topbar shows pin and plugin detail controls on owned plugin pages', () => {
  const manyPluginRoutes = [
    ...routes,
    { path: '/plugin-a', name: 'Plugin A', meta: { group: '插件', order: 1 } },
    { path: '/plugin-b', name: 'Plugin B', meta: { group: '插件', order: 2 } },
    { path: '/plugin-c', name: 'Plugin C', meta: { group: '插件', order: 3 } },
    { path: '/plugin-d', name: 'Plugin D', meta: { group: '插件', order: 4 } },
  ]
  const oldOwners = globalThis.__ZHIN_PAGE_OWNERS__
  globalThis.__ZHIN_PAGE_OWNERS__ = { '/plugin-d': 'root/my-plugin' }
  const f = fixture({ routes: manyPluginRoutes, path: '/dashboard' })
  try {
    let primary = nav(f.render(), '主导航')
    const collapsedPaths = nodes(primary).filter(node => node.type === 'a').map(node => node.props.to)
    assert.ok(collapsedPaths.includes('/plugins'))
    assert.ok(!collapsedPaths.includes('/plugin-a'))
    assert.ok(!collapsedPaths.includes('/plugin-b'))
    assert.ok(!collapsedPaths.includes('/plugin-c'))
    assert.ok(!collapsedPaths.includes('/plugin-d'))
    assert.ok(!collapsedPaths.includes('/unclassified'))

    const moreBtn = nodes(primary).find(node => node.type === 'button' && text(node).includes('更多 (+5)'))
    assert.ok(moreBtn, 'renders compact expand button with hidden count')
    moreBtn.props.onClick()
    primary = nav(f.render(), '主导航')
    const expandedPaths = nodes(primary).filter(node => node.type === 'a').map(node => node.props.to)
    assert.ok(expandedPaths.includes('/plugin-a'))
    assert.ok(expandedPaths.includes('/plugin-d'))
    assert.ok(expandedPaths.includes('/unclassified'))
    const collapseBtn = nodes(primary).find(node => node.type === 'button' && text(node).includes('收起'))
    assert.ok(collapseBtn, 'renders collapse button when expanded')
  } finally {
    f.close()
  }

  const owned = fixture({ routes: manyPluginRoutes, path: '/plugin-d' })
  try {
    let tree = owned.render()
    const pinBtn = nodes(tree).find(node => node.type === 'button' && node.props['aria-label'] === '固定到侧栏')
    assert.ok(pinBtn, 'topbar renders pin control on plugin custom page')
    assert.equal(pinBtn.props['aria-pressed'], false)
    const detailLink = nodes(tree).find(node => node.type === 'a' && node.props.to === '/plugins/my-plugin')
    assert.ok(detailLink, 'topbar renders plugin detail link for owned plugin page')

    pinBtn.props.onClick()
    tree = owned.render()
    const pinnedBtn = nodes(tree).find(node => node.type === 'button' && node.props['aria-label'] === '已固定')
    assert.ok(pinnedBtn, 'pin control switches to pinned state after click')
    assert.equal(pinnedBtn.props['aria-pressed'], true)
    assert.equal(owned.saved.get('zhin.console.pinned-plugin-pages'), JSON.stringify(['/plugin-d']))
  } finally {
    owned.close()
    if (oldOwners === undefined) delete globalThis.__ZHIN_PAGE_OWNERS__
    else globalThis.__ZHIN_PAGE_OWNERS__ = oldOwners
  }
})
