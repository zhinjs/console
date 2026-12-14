import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'
import * as engagementsModel from '../console-ui/src/pages/engagements-model.mjs'
import * as featureDisabled from '../console-ui/src/utils/feature-disabled.mjs'
import * as consoleRoutes from '../console-ui/src/console-routes.mjs'
import * as workbenchModel from '../console-ui/src/pages/agent-workbench-model.mjs'
import * as mcpStatus from '../console-ui/src/pages/introspection/mcp-status-model.mjs'
import * as instanceSections from '../console-ui/src/pages/ops/instance-sections.mjs'
import * as sessionLabels from '../console-ui/src/utils/session-label.mjs'
import * as recentSessions from '../console-ui/src/pages/agent-session-recent.mjs'

const { introspectionTotal, fetchAllIntrospection } = workbenchModel
const require = createRequire(import.meta.url)
const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
const read = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
function compile(source, mocks, extras = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(source, { compilerOptions }).outputText
  new Function('require', 'exports', 'module', ...Object.keys(extras), code)(name => isLocaleImport(name) ? localeModule : Object.hasOwn(mocks, name) ? mocks[name] : require(name), module.exports, module, ...Object.values(extras))
  return module.exports
}

/** Minimal hook runtime: re-renders until state settles, runs effects after each pass. */
function hookRuntime() {
  let slots = [], cursor = 0, dirty = false
  const effects = []
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]))
  const hooks = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial; return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; dirty = true }] },
    useRef(initial) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }) },
    useCallback(fn, deps) { const index = cursor++; if (!equal(slots[index]?.deps, deps)) slots[index] = { deps, value: fn }; return slots[index].value },
    useMemo(fn, deps) { const index = cursor++; if (!equal(slots[index]?.deps, deps)) slots[index] = { deps, value: fn() }; return slots[index].value },
    useEffect(effect, deps) { const index = cursor++; if (!equal(slots[index]?.deps, deps)) { const old = slots[index]; slots[index] = { deps, cleanup: old?.cleanup }; effects.push(() => { old?.cleanup?.(); slots[index].cleanup = effect() }) } },
  }
  return {
    hooks,
    mount(component) {
      let tree
      const render = () => { let count = 0; do { assert.ok(++count < 30); dirty = false; cursor = 0; tree = component(); effects.splice(0).forEach(effect => effect()) } while (dirty); return tree }
      return {
        render,
        async settle() { for (let count = 0; count < 30; count++) { await new Promise(resolve => setImmediate(resolve)); if (dirty || effects.length) render() } return tree },
        get tree() { return tree },
        close() { slots.forEach(slot => slot?.cleanup?.()); slots = [] },
      }
    },
  }
}
const elements = node => node && typeof node === 'object' ? [node, ...[node.props?.children, node.props?.actions].flat(Infinity).flatMap(elements)] : []
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''
const ofType = (tree, type) => elements(tree).filter(node => node.type === type)

// ---------------------------------------------------------------------------
// Workroom collaboration records (Engagements)
// ---------------------------------------------------------------------------

const workroomSource = await read('pages/workrooms.tsx')
function workroomFixture(initial) {
  const runtime = hookRuntime()
  const params = new URLSearchParams()
  const state = { engagements: [], loading: true, error: null, reloads: 0, ...initial }
  const module = compile(workroomSource + '\nexport { WorkroomBoardPage };', {
    react: runtime.hooks,
    'react-router-dom': { Link: 'a', useSearchParams: () => [params, () => {}] },
    'lucide-react': new Proxy({}, { get: () => 'i' }),
    '@zhin.js/client': {
      cn: (...classes) => classes.filter(Boolean).join(' '),
      useEngagements: () => ({ engagements: state.engagements, loading: state.loading, error: state.error, reload: async () => { state.reloads++ } }),
      useEngagementDetail: () => ({ detail: null, loading: false, error: null, reload: async () => {} }),
      useVenues: () => ({ venues: [] }),
    },
    '../hooks/visible-polling.mjs': { startVisiblePolling: () => () => {} },
    '@zhin.js/console-ui': { cn: (...classes) => classes.filter(Boolean).join(' '), PageHeader: 'page-header', PageShell: 'page-shell', ErrorAlert: 'error-alert', EmptyState: 'empty-state', Badge: 'span', Button: 'button', Card: 'article', CardContent: 'section', Skeleton: 'skeleton', ListItemButton: 'list-item', Sheet: 'sheet', SheetContent: 'sheet-content', SheetDescription: 'p', SheetHeader: 'header', SheetTitle: 'h2' }, '../components/StatusState': { StatusState: 'status-state' },
    '../hooks/useIsMobile': { useIsMobile: () => false },
    '../utils/console-access.mjs': { hasConsolePermission: () => true },
    './engagements-model.mjs': engagementsModel, '../utils/feature-disabled.mjs': featureDisabled, '../console-routes.mjs': consoleRoutes,
  })
  const view = runtime.mount(() => module.WorkroomBoardPage())
  view.render()
  // The page shows its skeleton until the first load finishes: finish it with the given outcome.
  const finish = async (outcome) => { Object.assign(state, { loading: false }, outcome); view.render(); await view.settle() }
  return Object.assign(view, { state, finish })
}
// The empty guidance is an EmptyState or a StatusState of kind "empty"; every other StatusState is an error.
const emptyTitles = tree => [...ofType(tree, 'empty-state'), ...ofType(tree, 'status-state').filter(node => node.props.kind === 'empty')].map(node => node.props.title)

test('Workroom collaboration read failure shows an error with retry, not the "no records yet" empty state', async () => {
  const f = workroomFixture()
  await f.finish({ error: '连接已断开' })
  assert.ok(!emptyTitles(f.tree).includes('还没有协作记录'), 'a failed read must not claim there are no records')
  const alerts = ofType(f.tree, 'status-state')
  assert.equal(alerts.length, 1, 'one error state, not a banner plus a second empty panel')
  assert.match(alerts[0].props.error, /连接已断开/)
  assert.equal(typeof alerts[0].props.onRetry, 'function')
  alerts[0].props.onRetry()
  assert.equal(f.state.reloads, 1, 'retry reloads the collaboration records')
  f.close()
})

test('Workroom collaboration list that is genuinely empty shows the empty guidance without an error', async () => {
  const f = workroomFixture()
  await f.finish({ engagements: [] })
  assert.equal(ofType(f.tree, 'status-state').filter(node => node.props.kind !== 'empty').length, 0, 'no error state')
  assert.ok(emptyTitles(f.tree).includes('还没有协作记录'))
  f.close()
})

// zhinjs/zhin#1250 disabled-feature-as-read-failure: without an Agent the Host answers the Workroom
// read with 503 「Agent Runtime 尚未就绪」 (the SDK hook keeps only that text). That is a feature that is
// off — an empty state naming the AI agent and where to set it up — not 「无法读取协作记录」.
test('Workroom without an Agent shows 「Workroom 未启用」 with the way to AI setup, not a read failure', async () => {
  const f = workroomFixture()
  await f.finish({ error: 'Agent Runtime 尚未就绪' })
  const states = ofType(f.tree, 'status-state')
  assert.equal(states.length, 1)
  assert.equal(states[0].props.kind, 'empty', 'not an error state')
  assert.equal(states[0].props.error, undefined)
  assert.equal(states[0].props.title, 'Workroom 未启用')
  assert.match(states[0].props.description, /AI 智能体（@zhin\.js\/agent）/)
  assert.match(states[0].props.description, /zhin setup --ai/)
  assert.doesNotMatch(JSON.stringify(states[0].props.description), /无法读取|令牌|权限/)
  const link = elements(states[0].props.actions).find(node => node.type === 'a')
  assert.equal(link.props.to, '/features/ai')
  assert.equal(ofType(f.tree, 'status-state').filter(node => node.props.title === '无法读取协作记录').length, 0)
  f.close()
})

test('Workroom delegates real failures to StatusState with agent.view permission context', async () => {
  for (const error of ['HTTP 403', '没有 agent:read 权限', '连接已断开', 'The Zhin instance is not running', 'HTTP 500']) {
    const f = workroomFixture()
    await f.finish({ error })
    const states = ofType(f.tree, 'status-state')
    assert.equal(states.length, 1, error)
    assert.equal(states[0].props.title, undefined, error)
    assert.equal(states[0].props.description, undefined, error)
    assert.deepEqual(states[0].props.permissions, ['agent.view'], error)
    assert.equal(states[0].props.error, error)
    f.close()
  }
})

// ---------------------------------------------------------------------------
// Agent workbench tool / binding counts
// ---------------------------------------------------------------------------

const workbenchSource = await read('pages/agent-workbench.tsx')
const dashboardHealth = compile(await read('pages/dashboard-health.ts'), {})
function workbenchFixture(sizes, { mcpRows } = {}) {
  const runtime = hookRuntime(), requests = []
  const rows = Object.fromEntries(Object.entries(sizes).map(([kind, size]) => [kind, Array.from({ length: size }, (_, i) => (
    kind === 'bindings' ? { name: `agent-${i}`, provider: 'p', model: 'm', mcpServers: [], hasAgentFile: false }
      : kind === 'mcp' ? { name: `mcp-${i}`, connected: true, toolCount: 1 } : { name: `tool-${i}`, description: '' }))]))
  if (mcpRows) rows.mcp = mcpRows
  const apiFetch = async url => {
    requests.push(url)
    const parsed = new URL(url, 'https://host'), kind = parsed.pathname.split('/').pop()
    const page = Number(parsed.searchParams.get('page') ?? 1), pageSize = Number(parsed.searchParams.get('pageSize') ?? 15)
    const all = rows[kind] ?? [], totalPages = Math.max(1, Math.ceil(all.length / pageSize)), safe = Math.min(Math.max(1, page), totalPages)
    const data = { items: all.slice((safe - 1) * pageSize, safe * pageSize), page: safe, pageSize, total: all.length, totalPages }
    return { ok: true, json: async () => ({ success: true, data }) }
  }
  const module = compile(workbenchSource, {
    react: runtime.hooks,
    'react-router-dom': { Link: 'a' }, 'lucide-react': new Proxy({}, { get: () => 'i' }),
    '@zhin.js/client': { cn: (...classes) => classes.filter(Boolean).join(' ') },
    './dashboard-health': dashboardHealth,
    '../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' }, ENDPOINT_RPC: { LIST: 'endpoint:list' } },
    '../utils/auth': { apiFetch },
    '../utils/console-rpc': { requestConsole: async () => ({ endpoints: [{ name: 'e', adapter: 'a', connected: true }] }) },
    '../utils/agent-session-history': { loadAgentSessionHistory: () => [] },
    '../utils/plugin-rpc': { pluginRpc: async () => { throw Object.assign(new Error('forbidden'), { status: 403 }) } },
    '../utils/agent-session': { agentSessionsPath: key => `/agent/sessions/${key}`, parseImSessionKey: () => null, SESSION_SCOPE_LABELS: {} },
    '@zhin.js/console-ui': { cn: (...classes) => classes.filter(Boolean).join(' '), PageHeader: 'page-header', PageShell: 'page-shell', Button: 'button', buttonVariants: () => '', Skeleton: 'skeleton' }, './insights/insights.css': {},
    '../components/StatusState': { StatusState: 'status-state' }, '../console-routes.mjs': { CONSOLE_PATHS: { opsInstance: '/ops/instance', ai: '/features/ai' } }, './ops/instance-sections.mjs': instanceSections,
    './agent-workbench-model.mjs': workbenchModel, '../utils/session-label.mjs': sessionLabels, './agent-session-recent.mjs': recentSessions,
    './introspection/mcp-status-model.mjs': mcpStatus,
    './ambient-judge-usage': { AmbientJudgeUsage: 'ambient-judge-usage' },
  })
  const view = runtime.mount(() => module.default())
  view.render()
  return Object.assign(view, { requests })
}
const metric = (tree, label) => elements(tree).find(node => node.type === 'div' && [node.props?.children].flat().some(child => child?.type === 'span' && text(child) === label))

test('Agent workbench counts every registered tool, not just the first 100', async () => {

  const f = workbenchFixture({ tools: 250, bindings: 2, mcp: 1 })
  await f.settle()
  assert.equal(text(ofType(metric(f.tree, '工具'), 'strong')[0]), '250')
  assert.match(text(f.tree), /250 个工具已注册/)
  assert.doesNotMatch(text(f.tree), /100 个工具已注册/)
  f.close()
})

test('Agent workbench lists every binding across pages, and says so explicitly when the page cap truncates the list', async () => {
  const all = workbenchFixture({ tools: 1, bindings: 130, mcp: 0 })
  await all.settle()
  assert.equal(ofType(all.tree, 'article').length, 130)
  assert.equal(text(ofType(metric(all.tree, 'Agent'), 'strong')[0]), '130')
  assert.doesNotMatch(text(all.tree), /仅显示前/)
  all.close()

  const capped = workbenchFixture({ tools: 1, bindings: 2050, mcp: 0 })
  await capped.settle()
  assert.equal(ofType(capped.tree, 'article').length, 2000)
  assert.equal(text(ofType(metric(capped.tree, 'Agent'), 'strong')[0]), '2050')
  const note = elements(capped.tree).find(node => /仅显示前 2000 个，共 2050 个/.test(text(node)) && node.type === 'p')
  assert.ok(note, 'truncation must be stated with both counts')
  assert.ok(elements(note).some(node => node.type === 'a' && node.props.to === '/introspection?tab=bindings'), 'truncation note links to the full catalog')
  capped.close()
})

test('introspection model pages until total, trusts consistent totals and stops on clamped pages', async () => {
  assert.equal(introspectionTotal({ items: [1, 2], total: 9 }), 9)
  assert.equal(introspectionTotal({ items: [1, 2], total: 1 }), 2)
  assert.equal(introspectionTotal({ items: [1, 2] }), 2)
  assert.equal(introspectionTotal(null), 0)

  const pages = []
  const source = Array.from({ length: 23 }, (_, i) => i)
  const fetchPage = async (page, pageSize) => { pages.push(page); return { items: source.slice((page - 1) * pageSize, page * pageSize), page, total: source.length, note: 'n' } }
  assert.deepEqual(await fetchAllIntrospection(fetchPage, { pageSize: 10 }), { note: 'n', items: source, total: 23, truncated: false })
  assert.deepEqual(pages, [1, 2, 3])

  const capped = await fetchAllIntrospection(fetchPage, { pageSize: 10, maxPages: 2 })
  assert.equal(capped.items.length, 20); assert.equal(capped.total, 23); assert.equal(capped.truncated, true)

  // Host clamps an out-of-range page back to the last page: never duplicate rows.
  const clamped = await fetchAllIntrospection(async page => ({ items: ['a'], page: 1, total: 3 }), { pageSize: 1 })
  assert.deepEqual(clamped, { note: undefined, items: ['a'], total: 3, truncated: true })
})

// #1250 batch 28: only a failed MCP connection is a problem; waiting to connect (idle) is neutral.
test('Agent workbench: servers waiting to connect are shown as such and never sent to check credentials', async () => {
  const f = workbenchFixture({ tools: 1, bindings: 1 }, { mcpRows: [
    { name: 'fs', connected: false, toolCount: 0, status: 'idle' },
    { name: 'notes', connected: false, toolCount: 0, status: 'not_loaded' },
    { name: 'cal', connected: true, toolCount: 2, status: 'connected' },
  ] })
  await f.settle()
  const all = text(f.tree)
  assert.match(all, /1 \/ 3 个服务已连接，1 个待连接，1 个未加载/)
  assert.match(all, /AI 配置与聊天账号已齐备/)
  assert.doesNotMatch(all, /检查服务地址与凭据/)
  assert.doesNotMatch(all, /未连接/)
  f.close()
})

test('Agent workbench: a failed MCP connection is listed as a problem, waiting ones are not counted', async () => {
  const f = workbenchFixture({ tools: 1, bindings: 1 }, { mcpRows: [
    { name: 'fs', connected: false, toolCount: 0, status: 'idle' },
    { name: 'web', connected: false, toolCount: 0, status: 'failed', lastError: { category: 'auth', message: '401', at: 1 } },
  ] })
  await f.settle()
  const all = text(f.tree)
  assert.match(all, /可以对话，但有 MCP 服务连接失败/)
  assert.match(all, /1 个 MCP 服务连接失败，检查服务地址与凭据/)
  assert.match(all, /0 \/ 2 个服务已连接，1 个连接失败，1 个待连接/)
  f.close()
})

test('Agent workbench: rows of an older Host without status keep the total − connected wording', async () => {
  const f = workbenchFixture({ tools: 1, bindings: 1 }, { mcpRows: [
    { name: 'a', connected: false, toolCount: 0 },
    { name: 'b', connected: true, toolCount: 1 },
  ] })
  await f.settle()
  const all = text(f.tree)
  assert.match(all, /可以对话，但有服务未连接/)
  assert.match(all, /1 个 MCP 服务未连接，检查服务地址与凭据/)
  assert.match(all, /1 \/ 2 个服务已连接/)
  f.close()
})
