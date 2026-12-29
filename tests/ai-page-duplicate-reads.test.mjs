// Opening /ai sent four reads twice (inference owners, plugin.root.ambient, endpoint.list and
// endpoint.groups). Each `endpoint.groups` makes an account ask its platform for the group list.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as jsxRuntime from 'react/jsx-runtime'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import * as ambientModel from '../console-ui/src/pages/ambient-engagement-model.mjs'
import * as pickerModel from '../console-ui/src/pages/ambient-group-picker-model.mjs'
import * as readState from '../console-ui/src/hooks/console-read-state.mjs'
import * as inferenceModel from '../console-ui/src/pages/inference/model.mjs'
import * as judgeModel from '../console-ui/src/pages/inference/ambient-judge-model.mjs'
import * as oneScreenModel from '../console-ui/src/pages/inference/one-screen-model.mjs'
import * as liveStatus from '../console-ui/src/components/PluginConfigForm/config-live-status.mjs'
import * as hubModel from '../console-ui/src/pages/ai-hub-model.mjs'

const require = createRequire(import.meta.url)
globalThis.document ??= { addEventListener() {}, removeEventListener() {} }
const anything = () => new Proxy({ __esModule: true }, { get: (_target, name) => name === '__esModule' ? true : typeof name === 'string' ? name.toLowerCase() : undefined })

async function compile(path, mocks) {
  const source = await readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => isLocaleImport(name) ? localeModule : Object.hasOwn(mocks, name) ? mocks[name] : require(name), module, module.exports)
  return module.exports
}

function hooks(runtime) {
  const memo = (make, deps) => {
    const ref = runtime.api.useRef(null)
    if (!ref.current || deps.some((dep, i) => !Object.is(dep, ref.current.deps[i]))) ref.current = { deps, value: make() }
    return ref.current.value
  }
  return { ...runtime.api, useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps) }
}

const text = node => Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props?.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : ''
const flush = async runtime => { for (let i = 0; i < 6; i++) { await new Promise(resolve => setImmediate(resolve)); await runtime.settle() } }

/** The 群聊插话 module with its real reads and its real group picker. */
async function ambientPage({ runtime, reads, conversations = [], mode = 'active', host = {}, apiFetch }) {
  const requestConsole = async request => {
    reads.push(request.endpointKey ? `${request.type} ${request.adapter}/${request.endpointKey}` : request.type)
    if (request.type === 'config:get-source') { await host.configGate; if (host.configFails) throw new Error('timeout') }
    if (request.type === 'config:get-source') return { revision: host.revision ?? 'r1', source: `ai:\n  trigger:\n    ambient:\n      mode: ${mode}\n      conversations: ${JSON.stringify(host.conversations ?? conversations)}\n      maxPerHour: 4\n` }
    if (request.type === 'endpoint.list' && host.listFails) throw new Error('timeout')
    if (request.type === 'endpoint.list') return { endpoints: [{ adapter: 'icqq', name: 'a', connected: !host.offline }, { adapter: 'kook', name: 'b', connected: true }] }
    if (request.type === 'endpoint.groups' && host.groupsFail) throw new Error('timeout')
    if (request.type === 'endpoint.groups') return { groups: [{ group_id: 20001, name: '产品试验群' }] }
    throw new Error(request.type)
  }
  const react = hooks(runtime)
  const shared = {
    react, 'react/jsx-runtime': jsxRuntime, 'react-router-dom': { Link: 'a' }, 'lucide-react': anything(), '@zhin.js/ui': anything(),
    '../components/StatusState': { StatusState: 'status-state' },
    '../utils/console-rpc': { requestConsole },
    '../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-1' },
    '../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
    '../contracts/zhin-console': { ENDPOINT_RPC: { LIST: 'endpoint.list', GROUPS: 'endpoint.groups' } },
    './ambient-engagement-model.mjs': ambientModel, './ambient-group-picker-model.mjs': pickerModel,
  }
  const picker = await compile('pages/AmbientGroupPicker.tsx', shared)
  const consoleRead = await compile('hooks/use-console-read.ts', {
    react, './console-read-state.mjs': readState, './use-instance-recovery': { useInstanceRecovery() {} },
    '../utils/console-client': { getConsoleTransport: (transport => () => transport)({ onConnectionChange: () => () => {} }) },
  })
  const page = await compile('pages/ambient-engagement.tsx', {
    ...shared, yaml: require('yaml'),
    '../components/ApplyFeedback': anything(), '../components/connection-required': anything(),
    './insights/ScopeFilterBar': { ScopeFilterBar: 'scope-filter-bar', useScopeFilter: () => ({ scope: { level: 'global' } }) }, './insights/scope-filter.mjs': { ambientGroupKey: () => null },
    '../components/PluginConfigForm/ConfigurationLiveStatus': anything(), '../components/PluginConfigForm/config-live-status.mjs': liveStatus,
    './endpoint-detail/conversation-labels': { normalizeGroupRecord: raw => raw },
    '../utils/plugin-rpc': { pluginRpc: async (owner, action) => {
      reads.push(`plugin.${owner}.${action}`)
      return { enabled: true, mode, groups: 1, last24h: { spoke: 0, watched: 1, stayed_quiet: 0, skipped: 0 }, recent: host.noRecords ? [] : [{ at: 1, group: 'icqq:20001', outcome: 'watched' }], updatedAt: 1 }
    } },
    '../hooks/use-console-read': consoleRead, './AmbientGroupPicker': picker,
    '../utils/auth': { apiFetch },
    '../console-routes.mjs': { CONSOLE_PATHS: {} },
    './inference/model.mjs': inferenceModel, './inference/ambient-judge-model.mjs': judgeModel,
    '../hooks/use-console-access': { useConsoleAccess: () => ({}) }, '../utils/console-access.mjs': { hasConsolePermission: () => true },
  })
  return page.default
}

/** The compact card of /ai, or without `compact` the page /features/ai/ambient. */
async function ambientCard({ props = { embedded: true, compact: true }, ...options }) {
  const runtime = pageRuntime()
  const reads = []
  const apiFetch = async () => Response.json({ success: false }, { status: 404 })
  const Page = await ambientPage({ runtime, reads, apiFetch, ...options })
  runtime.mount(() => ({ type: Page, props }))
  await flush(runtime)
  const button = label => nodes(runtime.value).find(node => node.type === 'button' && (node.props['aria-label'] === label || text(node) === label))
  const recordText = () => nodes(runtime.value).filter(node => node.type === 'li').map(text).join('\n')
  return { runtime, reads, button, recordText, count: read => reads.filter(item => item === read).length }
}

test('opening the 群聊插话 card reads the status, the accounts and each group list once', async () => {
  const { runtime, reads, button, count } = await ambientCard({ conversations: ['icqq:20001'] })
  try {
    assert.deepEqual([...reads].sort(), ['config:get-source', 'endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list', 'plugin.root.ambient'])
    const records = nodes(runtime.value).filter(node => node.type === 'li').map(text)
    assert.ok(records.some(item => item.includes('产品试验群')), 'the records take the group name from the picker\'s lists')

    button('刷新').props.onClick()
    await flush(runtime)
    assert.equal(count('plugin.root.ambient'), 2, '刷新 reads the status once more')
    assert.equal(count('config:get-source'), 2)
  } finally { runtime.unmount() }
})

test('without a group picker the records read only the lists of their own platform', async () => {
  const { runtime, reads } = await ambientCard({ conversations: [] })
  try {
    assert.deepEqual(reads.filter(item => item.startsWith('endpoint.')), ['endpoint.list', 'endpoint.groups icqq/a'])
    assert.ok(nodes(runtime.value).filter(node => node.type === 'li').map(text).some(item => item.includes('产品试验群')))
  } finally { runtime.unmount() }
})

test('an account that connects after the card opened still gets its groups named', async () => {
  const host = { offline: true, noRecords: true }
  const { runtime, reads, button, recordText } = await ambientCard({ conversations: ['icqq:20001'], host })
  try {
    assert.ok(!reads.includes('endpoint.groups icqq/a'))
    host.offline = host.noRecords = false
    button('刷新').props.onClick()
    await flush(runtime)
    assert.equal(reads.filter(item => item === 'endpoint.groups icqq/a').length, 1)
    assert.match(recordText(), /产品试验群/)
  } finally { runtime.unmount() }
})

test('opening the picker with 所有群 reads the lists once, and a failed read keeps the names shown', async () => {
  for (const groupsFail of [false, true]) {
    const host = {}
    const { runtime, reads, recordText } = await ambientCard({ conversations: ['*'], host })
    try {
      assert.deepEqual(reads.filter(item => item.startsWith('endpoint.')), ['endpoint.list', 'endpoint.groups icqq/a'])
      assert.match(recordText(), /产品试验群/)
      host.groupsFail = groupsFail
      reads.length = 0
      nodes(runtime.value).find(node => node.props?.role === 'combobox').props.onFocus()
      await flush(runtime)
      if (!groupsFail) assert.deepEqual([...reads].sort(), ['endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list'])
      else assert.ok(reads.includes('endpoint.groups icqq/a'))
      assert.match(recordText(), /产品试验群/)
    } finally { runtime.unmount() }
  }
})

test('关闭 and back on reads the lists once more; names from the earlier lists stay when that fails', async () => {
  for (const groupsFail of [false, true]) {
    const host = {}
    const { runtime, reads, button, recordText } = await ambientCard({ conversations: ['icqq:20001'], host })
    try {
      button('关闭').props.onClick()
      await flush(runtime)
      reads.length = 0
      host.groupsFail = groupsFail
      button('主动插话').props.onClick()
      runtime.render()
      assert.match(recordText(), /产品试验群/, 'while reading')
      await flush(runtime)
      if (!groupsFail) assert.deepEqual([...reads].sort(), ['endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list'])
      else assert.ok(reads.includes('endpoint.groups icqq/a'))
      assert.match(recordText(), /产品试验群/)
    } finally { runtime.unmount() }
  }
})

test('关闭 and back on reads the lists again after a read of the accounts failed', async () => {
  const host = {}
  const { runtime, reads, button } = await ambientCard({ conversations: ['icqq:20001'], host })
  const offAndOn = async () => {
    button('关闭').props.onClick()
    await flush(runtime)
    reads.length = 0
    button('主动插话').props.onClick()
    await flush(runtime)
  }
  try {
    host.listFails = true
    await offAndOn()
    host.listFails = false
    await offAndOn()
    assert.deepEqual([...reads].sort(), ['endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list'])
  } finally { runtime.unmount() }
})

// Embedded only moves 刷新 from the page header into the content, where the test can reach it.
const standalone = options => ambientCard({ ...options, props: { embedded: true } })
const endpointReads = reads => reads.filter(item => item.startsWith('endpoint.')).sort()
const tableText = runtime => nodes(runtime.value).filter(node => node.type === 'tablecell').map(text).join('\n')

test('/features/ai/ambient reads the accounts and each group list once for the records and the picker', async () => {
  let openConfig
  for (const configGate of [undefined, new Promise(resolve => { openConfig = resolve })]) {
    const { runtime, reads } = await standalone({ conversations: ['icqq:20001'], host: { configGate } })
    try {
      if (configGate) {
        assert.deepEqual(endpointReads(reads), [], 'the records wait until the settings tell whether the picker reads')
        openConfig()
        await flush(runtime)
      }
      assert.deepEqual(endpointReads(reads), ['endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list'])
      assert.match(tableText(runtime), /产品试验群/)
    } finally { runtime.unmount() }
  }
})

test('/features/ai/ambient names the records without the picker: all groups, 关闭 or settings that failed to read', async () => {
  for (const options of [{ conversations: ['*'] }, { conversations: [] }, { conversations: ['icqq:20001'], host: { configFails: true } }]) {
    const { runtime, reads } = await standalone(options)
    try {
      assert.deepEqual(endpointReads(reads), ['endpoint.groups icqq/a', 'endpoint.list'])
      assert.match(tableText(runtime), /产品试验群/)
    } finally { runtime.unmount() }
  }
})

test('/features/ai/ambient: 关闭 and back on reads the lists once more and keeps the names', async () => {
  const { runtime, reads } = await standalone({ conversations: ['icqq:20001'] })
  const choose = async value => { nodes(runtime.value).find(node => node.type === 'radiogroup').props.onValueChange(value); await flush(runtime) }
  try {
    reads.length = 0
    await choose('off')
    assert.deepEqual(reads, [])
    await choose('join')
    assert.deepEqual(endpointReads(reads), ['endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list'])
    assert.match(tableText(runtime), /产品试验群/)
  } finally { runtime.unmount() }
})

test('/features/ai/ambient reads the lists once more when the configuration changed', async () => {
  const all = ['endpoint.groups icqq/a', 'endpoint.groups kook/b', 'endpoint.list']
  const cases = [
    { from: ['icqq:20001'], to: ['icqq:20001'], expected: all },
    { from: [], to: ['icqq:20001'], expected: all },
    { from: ['icqq:20001'], to: ['*'], expected: [] },
  ]
  for (const { from, to, expected } of cases) {
    const host = {}
    const { runtime, reads, button } = await standalone({ conversations: from, host })
    try {
      Object.assign(host, { revision: 'r2', conversations: to })
      reads.length = 0
      button('刷新').props.onClick()
      await flush(runtime)
      assert.deepEqual(endpointReads(reads), expected)
      assert.match(tableText(runtime), /产品试验群/)
      reads.length = 0
      button('刷新').props.onClick()
      await flush(runtime)
      assert.deepEqual(endpointReads(reads), [], 'the same revision keeps the lists')
    } finally { runtime.unmount() }
  }
})

test('/features/ai/ambient says when names could not be read, until a retry reads them', async () => {
  const host = { groupsFail: true }
  const { runtime } = await standalone({ conversations: ['icqq:20001'], host })
  const warned = () => nodes(runtime.value).some(node => node.props?.role === 'status' && text(node).includes('群名未能读取'))
  try {
    assert.ok(warned())
    host.groupsFail = false
    nodes(runtime.value).find(node => node.props?.role === 'combobox').props.onFocus()
    runtime.render()
    const retry = nodes(runtime.value).find(node => node.type === 'erroralert' && node.props.onRetry)
    retry.props.onRetry()
    await flush(runtime)
    assert.ok(!warned())
    assert.match(tableText(runtime), /产品试验群/)
  } finally { runtime.unmount() }
})

test('the 配置 view of /ai and its 群聊插话 card read the interjection judge once on opening', async () => {
  const runtime = pageRuntime()
  const react = hooks(runtime)
  const reads = []
  const judge = { policy: { profile: 'p', minConfidence: 0.7, mode: 'active' }, source: 'stored' }
  const apiFetch = async url => { reads.push(new URL(url, 'https://host').pathname.split('/').at(-1)); return Response.json({ success: true, data: judge }) }
  const Ambient = await ambientPage({ runtime, reads: [], apiFetch })
  const management = {
    view: { rootId: '/host', revision: 1, hostAdministrator: true, profiles: {}, accounts: {}, services: {}, drivers: [] }, owners: [], canConfigure: true,
    active: () => true, request: async path => { reads.push(path.slice(1)); return path === '/targets' ? { agents: [] } : judge },
  }
  const { OneScreenConfig } = await compile('pages/inference/OneScreenConfig.tsx', {
    react, 'react/jsx-runtime': jsxRuntime, 'react-router-dom': { Link: 'a' }, 'lucide-react': anything(),
    '@zhin.js/ui': new Proxy({}, { get: (_target, name) => name === 'useConfirm' ? () => ({ confirm() {}, ConfirmDialog: null }) : anything()[name] }),
    '../../components/StatusState': anything(), '../../components/toast': { useToast: () => ({}) }, './one-screen-model.mjs': oneScreenModel, './QuickSetupCard': anything(), './useInferenceManagement': { useInferenceManagement: () => management },
    './model.mjs': inferenceModel, './ambient-judge-model.mjs': judgeModel, '../ambient-engagement': { __esModule: true, default: Ambient },
  })
  const judgeReads = () => reads.filter(path => path === 'ambient-judge').length
  runtime.mount(() => ({ type: OneScreenConfig, props: { connectionScope: 'scope-1', onOpenAdvanced() {} } }))
  try {
    await flush(runtime)
    assert.equal(judgeReads(), 1)
    management.view = { ...management.view, revision: 2 }
    runtime.render()
    await flush(runtime)
    assert.equal(judgeReads(), 2, 'a changed configuration is read again, not taken from the earlier request')
  } finally { runtime.unmount() }
})

/** The AI hub with the real probe and the real inference reads behind its 配置 view. */
async function aiHub(query = '') {
  const runtime = pageRuntime()
  const react = hooks(runtime)
  const reads = []
  const params = { current: new URLSearchParams(query) }
  const apiFetch = async url => {
    const path = new URL(url, 'https://host').pathname
    reads.push(path)
    return Response.json({ success: true, data: path.endsWith('/owners') ? [{ id: 'host', kind: 'host' }] : { rootId: '/host', revision: 1 } })
  }
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
  const active = { isInboxCacheScopeActive: () => true }
  const management = await compile('pages/inference/useInferenceManagement.ts', {
    react, '../../utils/auth': { apiFetch, getApiBase: () => 'https://host' }, '../../utils/inbox-cache': active,
    '../../hooks/use-console-access': { useConsoleAccess: () => ({ permissions: new Set(['agent.configure']) }) }, './model.mjs': inferenceModel,
  })
  let latest
  const Config = ({ connectionScope, takeOwners }) => { latest = management.useInferenceManagement(connectionScope, undefined, takeOwners); return { type: 'config-view', props: {} } }
  const page = await compile('pages/ai-hub.tsx', {
    react, 'react/jsx-runtime': jsxRuntime, 'lucide-react': anything(), '@zhin.js/ui': anything(),
    'react-router-dom': { useSearchParams: () => [params.current, () => {}] },
    '../hooks/useDeveloperMode': { useDeveloperMode: () => [false] },
    '../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-1' }, '../utils/inbox-cache': active, '../utils/auth': { apiFetch },
    './clipboard-copy.mjs': {}, '../components/StatusState': anything(), '../components/PageTabs': anything(),
    './ai-hub-model.mjs': hubModel, './inference/OneScreenConfig': { OneScreenConfig: Config }, './ModelPolicySettings': { ModelPolicySettings: Config },
    './personal-models': anything(), './skills-assistant': anything(), './agent-workbench': anything(), './token-usage': anything(), './bot-replay': anything(), './workrooms': anything(),
    './PackageAction': { PackageActionPanel: 'panel', usePackageAction: () => ({ busy: false, inFlight: false, operation: null, receipt: { state: { phase: 'idle' } } }) },
    '../utils/console-access.mjs': { hasConsolePermission: () => true }, './ai-hub.css': {},
  })
  runtime.mount(() => ({ type: page.default, props: {} }))
  await flush(runtime)
  return { runtime, params, owners: () => reads.filter(path => path.endsWith('/owners')).length, management: () => latest }
}

for (const query of ['', 'section=advanced']) test(`opening /ai?${query} reads the owners once; a reload reads them again`, async () => {
  const page = await aiHub(query)
  try {
    assert.equal(page.owners(), 1)
    assert.equal(page.management().view.rootId, '/host', 'the view is read for the probed owner')
    await page.management().load()
    assert.equal(page.owners(), 2)
  } finally { page.runtime.unmount() }
})

test('配置 opened later from 用量 reads the owners itself instead of taking the old probe answer', async () => {
  const page = await aiHub('section=usage')
  try {
    assert.equal(page.owners(), 1)
    page.params.current = new URLSearchParams()
    page.runtime.render()
    await flush(page.runtime)
    assert.equal(page.owners(), 2)
    assert.equal(page.management().view.rootId, '/host')
  } finally { page.runtime.unmount() }
})
