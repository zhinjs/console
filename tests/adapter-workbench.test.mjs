import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { matchPath } from 'react-router-dom'
import * as sections from '../console-ui/src/navigation-sections.mjs'
import * as routesModule from '../console-ui/src/console-routes.mjs'
import * as pluginPages from '../console-ui/src/plugin-pages.mjs'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { resolveNavigationLocation } from '../console-ui/src/navigation-location.mjs'
import * as scopeTree from '../console-ui/src/scope/scope-tree.mjs'
import * as commandCenterModel from '../console-ui/src/components/command-center-model.mjs'
import * as logPanelModel from '../console-ui/src/components/log-panel/log-panel-model.mjs'
import * as logPanelStoreModule from '../console-ui/src/components/log-panel/log-panel-store.mjs'
import { UNRESTRICTED_ACCESS } from '../console-ui/src/utils/console-access.mjs'

const require = createRequire(import.meta.url)
const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

function compile(code, mocks) {
  const mod = { exports: {} }
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  new Function('require', 'module', 'exports', js)(
    name => (Object.hasOwn(mocks, name) ? mocks[name] : name.endsWith('.css') ? {} : require(name)),
    mod,
    mod.exports,
  )
  return mod.exports
}

const taxonomy = compile(read('navigation-taxonomy.ts'), {
  './navigation-sections.mjs': sections,
  './console-routes.mjs': routesModule,
  './plugin-pages.mjs': pluginPages,
})

test('describePluginPage recognizes custom workbench metadata and adapter packages without breaking blueprints', () => {
  const customEntry = pluginPages.describePluginPage({
    id: 'index',
    owner: 'root/adapter-icqq',
    route: '/icqq',
    packageName: '@zhin.js/adapter-icqq',
    meta: { surface: 'workbench' },
  })
  assert.equal(customEntry?.adapterKey, 'icqq')
  assert.equal(customEntry?.surface, 'workbench')

  const inferredPkgEntry = pluginPages.describePluginPage({
    id: 'index',
    owner: 'root/qq',
    route: '/qq',
    packageName: '@zhin.js/adapter-qq',
  })
  assert.equal(inferredPkgEntry?.adapterKey, 'qq')

  const blueprintPlugin = pluginPages.describePluginPage({
    id: 'index',
    owner: 'root/bilibili',
    route: '/bilibili',
    blueprint: { kind: 'zhin.console.page-blueprint' },
  })
  assert.equal(blueprintPlugin?.adapterKey, undefined)
  assert.equal(blueprintPlugin?.blueprintKind, 'zhin.console.page-blueprint')
})

test('planPluginRoute distinguishes custom TSX adapter workbenches from generic AdapterConsolePage shells', () => {
  pluginPages.clearAdapterWorkbenches()
  const CustomComponent = () => null
  const customElement = { $$typeof: Symbol.for('react.transitional.element'), type: CustomComponent, props: {} }
  const genericElement = pluginPages.markGenericAdapterShellElement({ $$typeof: Symbol.for('react.transitional.element'), type: () => null, props: { adapterKey: 'qq' } })

  const genericDescriptor = pluginPages.describePluginPage({
    id: 'index',
    owner: 'root/adapter-qq',
    route: '/qq',
    blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'qq' },
  })
  const genericPlan = taxonomy.planPluginRoute({ path: '/qq', name: 'QQ', element: genericElement }, genericDescriptor, { adapterKey: 'qq' })
  assert.equal(genericPlan.redirectTo, '/scope/qq')
  assert.equal(genericPlan.redirect.meta.adapterWorkbench, undefined)
  assert.equal(genericPlan.redirect.meta.pluginTab.workbench, undefined)

  const icqqDescriptor = pluginPages.describePluginPage({
    id: 'index',
    owner: 'root/adapter-icqq',
    route: '/icqq',
    packageName: '@zhin.js/adapter-icqq',
  })
  const icqqPlan = taxonomy.planPluginRoute({ path: '/icqq', name: 'ICQQ 工作台', element: customElement }, icqqDescriptor)
  assert.equal(icqqPlan.page, undefined)
  assert.equal(icqqPlan.redirectTo, '/scope/icqq')
  assert.equal(icqqPlan.redirect.meta.group, taxonomy.NAV_GROUPS.ACCOUNTS)
  assert.equal(icqqPlan.redirect.meta.adapterWorkbench, true)
  assert.equal(icqqPlan.redirect.meta.workbenchElement, customElement)
  assert.equal(icqqPlan.redirect.meta.pluginTab.workbench, true)

  const foundFromRoutes = pluginPages.findAdapterWorkbench([genericPlan.redirect, icqqPlan.redirect], 'icqq')
  assert.equal(foundFromRoutes?.adapterKey, 'icqq')
  assert.equal(foundFromRoutes?.element, customElement)
  assert.equal(pluginPages.findAdapterWorkbench([genericPlan.redirect], 'qq'), null)

  // Direct registration on `/scope/<adapter>` returns `plan.workbench` with `PageComponent` support
  const PageComponent = () => null
  const directPlan = taxonomy.planPluginRoute(
    { path: '/scope/github', name: 'GitHub 工作台', meta: { surface: 'workbench', adapterKey: 'github', PageComponent } },
    null,
  )
  assert.equal(directPlan.redirect, undefined)
  assert.ok(directPlan.workbench)
  pluginPages.registerAdapterWorkbench('github', directPlan.workbench)
  try {
    const foundDirect = pluginPages.findAdapterWorkbench([], 'github')
    assert.equal(foundDirect?.adapterKey, 'github')
    assert.equal(foundDirect?.PageComponent, PageComponent)
    assert.equal(pluginPages.hasCustomAdapterWorkbench([], 'github'), true)
  } finally {
    pluginPages.clearAdapterWorkbenches()
  }
})

test('adapter-page renders expanded connection management without <details> and delegates custom workbenches directly', () => {
  const adapterPage = read('pages/scope/adapter-page.tsx')
  assert.doesNotMatch(adapterPage, /<details\b|details\.console-connection-manager/)
  assert.match(adapterPage, /findAdapterWorkbench\(routes, scope\.adapter\)/)
  assert.match(adapterPage, /CustomAdapterWorkbenchPanel/)
  assert.match(adapterPage, /连接与平台管理/)

  const overviewPanels = read('pages/scope/overview-panels.tsx')
  assert.doesNotMatch(overviewPanels, /details\.console-connection-manager/)
  assert.match(overviewPanels, /hasCustomAdapterWorkbench\(routes,/)

  const endpointAccess = read('pages/scope/endpoint-access.tsx')
  assert.match(endpointAccess, /hasCustomAdapterWorkbench\(routes, adapter\)/)
  assert.match(endpointAccess, /前往工作台登录/)
})

test('sidebar mounts installed adapters under 渠道 2-level submenu linking to /scope/<adapter> without /scope overview', () => {
  const CustomComponent = () => null
  const customElement = { $$typeof: Symbol.for('react.transitional.element'), type: CustomComponent, props: {} }
  const icqqPlan = taxonomy.planPluginRoute(
    { path: '/icqq', name: 'ICQQ 工作台', icon: 'QrCode', element: customElement, meta: { surface: 'workbench', adapterKey: 'icqq' } },
    pluginPages.describePluginPage({ id: 'index', owner: 'root/adapter-icqq', route: '/icqq', meta: { surface: 'workbench', adapterKey: 'icqq' } }),
  )
  const genericPlan = taxonomy.planPluginRoute(
    { path: '/qq', name: 'QQ', icon: 'Bot' },
    pluginPages.describePluginPage({ id: 'index', owner: 'root/adapter-qq', route: '/qq', blueprint: { kind: 'zhin.console.adapter-page', adapterKey: 'qq' } }),
  )
  const routes = [
    { path: '/dashboard', name: '总览', meta: { group: '总览', order: 0 } },
    { path: '/scope', name: '机器人与账号', meta: { group: '渠道', hideInMenu: true } },
    { path: '/scope/:adapter', name: '适配器', parent: '/scope', meta: { group: '渠道', hideInMenu: true } },
    icqqPlan.redirect,
    genericPlan.redirect,
  ]

  const hooks = {
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useRef: init => ({ current: init }),
    useMemo: fn => fn(),
    useEffect: () => {},
    useLayoutEffect: () => {},
    useSyncExternalStore: (_sub, snap) => snap(),
  }
  const navigation = compile(read('i18n/navigation.ts'), { './locale.mjs': { translate } })
  const ui = names => Object.fromEntries(names.map(name => [name, name]))
  const mocks = {
    react: hooks,
    'react-router-dom': { Link: 'a', Outlet: 'outlet', useLocation: () => ({ pathname: '/scope/icqq', search: '' }), useNavigate: () => () => {}, matchPath },
    'lucide-react': new Proxy({}, { get: (_t, key) => key }),
    '@zhin.js/client': { cn: (...v) => v.filter(Boolean).join(' ') },
    '../hooks/use-console-connected': { useConsoleConnected: () => true },
    '../hooks/useTheme': { useTheme: () => ({ theme: 'light', mode: 'system', toggleTheme() {} }) },
    '../hooks/useDeveloperMode': { useDeveloperMode: () => [false, () => {}] },
    '../hooks/useIsMobile': { useIsMobile: () => false },
    '../utils/plugin-pages': { getPluginOwnerForPath: () => null, usePinnedPluginPages: () => ({ configured: false, isPinned: () => false, togglePin() {} }) },
    '../utils/console-client': { app: { subscribe() {}, getRoutes: () => routes } },
    '../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (msg, vals) => translate('zh-CN', msg, vals) }) },
    '../i18n/locale.mjs': { translate },
    '../i18n/navigation': navigation,
    '../navigation-taxonomy': taxonomy,
    '../navigation-location.mjs': { resolveNavigationLocation },
    '../components/sidebarMenuIcons': { getSidebarLucideIcon: () => 'icon' },
    '../components/PlatformGlyph': { PlatformGlyph: 'platform-glyph' },
    '../components/bot-account-card-model.mjs': {
      resolvePlatformMicroBadge: (adapter) => {
        const key = String(adapter ?? '').toLowerCase()
        if (key.includes('qq')) return { code: 'QQ', tone: 1, icon: 'qq' }
        return { code: 'IM', tone: 1, icon: 'generic' }
      },
    },
    '../components/LanguageSelect': { LanguageSelect: 'language-select' },
    '../components/UserMenu': { UserMenu: 'user-menu' },
    '@zhin.js/console-ui': { cn: (...v) => v.filter(Boolean).join(' '), BrandMark: 'brand-mark', CONSOLE_PRODUCT_NAME: 'Zhin Console', ListItemButton: 'button', Button: 'button', buttonVariants: () => '', ScrollArea: 'scroll-area', ...(ui(['Tooltip', 'TooltipTrigger', 'TooltipContent', 'DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuGroup', 'DropdownMenuItem', 'DropdownMenuLabel', 'Dialog', 'DialogContent', 'DialogDescription', 'DialogTitle', 'Aurora', 'Chip', 'IconButton', 'NavIcon', 'NavPill', 'Segmented', 'StatusDot', 'TabBar', 'TabBarItem'])) },
    '../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' } },
    '../components/ConsoleCommandCenter': { ConsoleCommandCenter: 'command-center' },
    './command-center-model.mjs': commandCenterModel,
    '../navigation-sections.mjs': sections,
    '../hooks/use-console-access': { useConsoleAccess: () => UNRESTRICTED_ACCESS },
    '../utils/console-auth-api': { signOut() {} },
    '../utils/console-auth-model.mjs': { principalLabel: () => '' },
    '../hooks/use-console-session': { useConsoleSession: () => ({ me: null }) },
    '../components/onboarding-banner': { OnboardingBanner: 'onboarding-banner' },
    '../components/InstanceUnavailableBanner': { InstanceUnavailableBanner: 'instance-banner' },
    '../pages/attention/AttentionBadge': { AttentionBadge: 'attention-badge' },
    '../components/ConnectionIndicator': { ConnectionIndicator: 'connection-indicator' },
    '../components/StatusState': { StatusState: 'status-state' },
    '../console-routes.mjs': { LEGACY_ROUTE_REDIRECTS: {}, isPluginPageRedirect: () => false, CONSOLE_PATHS: { account: '/account', scope: '/scope', scopeAdapter: '/scope/:adapter' } },
    '../scope/scope-tree.mjs': scopeTree,
    '../components/log-panel/LogPanel': { LogPanel: 'log-panel', LogPanelButton: 'log-panel-button', useLogPanelLayout: () => ({ visible: false, modal: false }) },
    './log-panel/log-panel-store.mjs': logPanelStoreModule,
    './log-panel/log-panel-model.mjs': logPanelModel,
    '../plugin-pages.mjs': pluginPages,
    '../utils/auth': { notifyAuthRequired() {}, apiFetch: async () => ({ ok: false, json: async () => null }) },
  }
  const layout = compile(read('layouts/dashboard.tsx'), mocks)
  const tree = layout.default()
  const walk = node => (node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(walk)] : [])
  const nav = walk(tree).find(n => n.type === 'nav' && n.props?.['aria-label'] === '主导航')
  const submenuGroup = walk(nav).find(n => n.props?.role === 'group' && n.props?.['aria-label'] === '渠道')
  assert.ok(submenuGroup, 'channels render inside a 渠道 submenu group')
  const links = walk(nav).filter(n => n.type === 'a')
  const icqqLink = links.find(l => l.props?.to === '/scope/icqq')
  const qqLink = links.find(l => l.props?.to === '/scope/qq')
  assert.ok(icqqLink, 'custom TSX workbench adapter appears in 渠道 submenu pointing to /scope/icqq')
  assert.ok(qqLink, 'generic adapter appears in 渠道 submenu pointing to /scope/qq')
  assert.equal(icqqLink.props['aria-current'], 'page', 'active on /scope/icqq')
  assert.equal(qqLink.props['aria-current'], undefined, 'inactive sibling channel is not highlighted')
  assert.ok(!links.some(l => l.props?.to === '/scope'), '/scope overview link never appears in sidebar')
})
