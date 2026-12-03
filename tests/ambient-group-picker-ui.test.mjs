import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'
import * as ambientModel from '../console-ui/src/pages/ambient-engagement-model.mjs'
import * as pickerModel from '../console-ui/src/pages/ambient-group-picker-model.mjs'
import * as liveStatus from '../console-ui/src/components/PluginConfigForm/config-live-status.mjs'
import * as readError from '../console-ui/src/utils/read-error.mjs'
import * as inferenceModel from '../console-ui/src/pages/inference/model.mjs'
import * as ambientJudgeModel from '../console-ui/src/pages/inference/ambient-judge-model.mjs'

const require = createRequire(import.meta.url)
const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
const read = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

function compile(source, mocks) {
  const module = { exports: {} }
  const code = ts.transpileModule(source, { compilerOptions }).outputText
  new Function('require', 'exports', 'module', code)(name => isLocaleImport(name) ? localeModule : Object.hasOwn(mocks, name) ? mocks[name] : require(name), module.exports, module)
  return module.exports
}

/** Single-render hooks: state starts at its initial value, effects never run. */
function staticHooks() {
  return {
    useState: initial => { const value = typeof initial === 'function' ? initial() : initial; return [value, () => {}] },
    useRef: current => ({ current }),
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useEffect() {},
  }
}

const ui = {
  'lucide-react': new Proxy({}, { get: () => 'icon' }),
  '@zhin.js/console-ui': { Badge: 'badge', Button: 'button', Checkbox: 'checkbox', Input: 'input', Textarea: 'textarea', Card: 'article', CardContent: 'section', CardDescription: 'p', CardHeader: 'header', CardTitle: 'h2', Table: 'table', TableBody: 'tbody', TableCell: 'td', TableHead: 'th', TableHeader: 'thead', TableRow: 'tr', Skeleton: 'skeleton', RadioGroup: 'radio-group', RadioGroupItem: 'radio', ErrorAlert: 'error-alert', PageHeader: 'page-header', PageShell: 'page-shell' },
  '../components/StatusState': { StatusState: 'status-state' },
  './insights/ScopeFilterBar': { ScopeFilterBar: 'scope-filter-bar', useScopeFilter: () => ({ active: false, scope: { level: 'global' }, identity: '' }) },
  './insights/scope-filter.mjs': { ambientGroupKey: () => null },
  '../components/ApplyFeedback': { ApplyFeedback: 'apply-feedback' },
  '../components/connection-required': { ConnectionRequiredState: 'connection-required' },
  '../components/PluginConfigForm/ConfigurationLiveStatus': { ConfigurationLiveStatus: 'live-status' },
  '../components/PluginConfigForm/config-live-status.mjs': liveStatus,
  '../contracts/zhin-console': { ENDPOINT_RPC: { LIST: 'endpoint.list', GROUPS: 'endpoint.groups' } },
  '../utils/console-rpc': { requestConsole: async () => { throw new Error('unexpected request') } },
  '../utils/plugin-rpc': { pluginRpc: async () => { throw new Error('unexpected request') } },
  '../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-1' },
  '../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
  '../utils/read-error.mjs': readError,
  '../hooks/use-console-read': { useConsoleRead: () => ({}) },
  './endpoint-detail/conversation-labels': { normalizeGroupRecord: raw => ({ group_id: Number(raw.group_id), name: raw.name }) },
  './ambient-engagement-model.mjs': ambientModel,
  './ambient-group-picker-model.mjs': pickerModel,
  './AmbientGroupPicker': { AmbientGroupPicker: 'ambient-group-picker' },
  yaml: { parse: () => ({}) },
  // ADR 0066: the page reads the interjection judge through the model management API.
  'react-router-dom': { Link: 'a' },
  '../utils/auth': { apiFetch: async () => { throw new Error('unexpected request') } },
  '../console-routes.mjs': { CONSOLE_PATHS: { ai: '/features/ai' } },
  './inference/model.mjs': inferenceModel,
  './inference/ambient-judge-model.mjs': ambientJudgeModel,
  '../hooks/use-console-access': { useConsoleAccess: () => ({}) },
  '../utils/console-access.mjs': { hasConsolePermission: () => true },
}

const elements = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(elements)] : []
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''
const ofType = (tree, type) => elements(tree).filter(node => node.type === type)

async function pickerView(catalogRead, groups) {
  const module = compile(await read('pages/AmbientGroupPicker.tsx'), { ...ui, react: staticHooks() })
  const changes = []
  const tree = module.AmbientGroupPickerView({ groups, onChange: next => changes.push(next), read: catalogRead })
  return { tree, changes }
}

const catalog = pickerModel.buildGroupCatalog([
  { adapter: 'qq', endpoint: 'main-bot', groups: [{ group_id: 1001, name: '开发群' }, { group_id: 1002, name: '闲聊群' }] },
  { adapter: 'slack', endpoint: 'work', groups: [{ group_id: 'C0123ABC', name: 'general' }] },
])

test('groups are chosen from the account group lists, grouped by account, showing name and id', async () => {
  let retried = 0
  const { tree, changes } = await pickerView({ loading: false, error: null, catalog, retry: () => { retried++ } }, ['qq:1001', 'qq:999'])
  const legends = ofType(tree, 'legend').map(text)
  assert.deepEqual(legends, ['main-bot · qq', 'work · slack'])
  const boxes = ofType(tree, 'checkbox')
  assert.deepEqual(boxes.map(box => box.props.checked), [true, false, false])
  const options = ofType(tree, 'label').map(text)
  assert.ok(options.some(option => option.includes('闲聊群') && option.includes('qq:1002')))
  boxes[1].props.onCheckedChange(true)
  assert.deepEqual(changes.at(-1), ['qq:1001', 'qq:999', 'qq:1002'])
  boxes[0].props.onCheckedChange(false)
  assert.deepEqual(changes.at(-1), ['qq:999'])
  const search = ofType(tree, 'input').find(input => input.props.type === 'search')
  assert.equal(search.props['aria-label'], '搜索群名或群号')
  assert.equal(search.props.disabled, false)
  assert.equal(retried, 0)
})

test('whitelisted groups missing from the list are visible, marked and removable', async () => {
  const { tree, changes } = await pickerView({ loading: false, error: null, catalog, retry() {} }, ['qq:1001', 'qq:999'])
  const selected = elements(tree).find(node => node.props?.['aria-label'] === '已选的群')
  const rows = ofType(selected, 'li')
  assert.equal(rows.length, 2)
  assert.ok(text(rows[0]).includes('开发群') && text(rows[0]).includes('qq:1001'))
  assert.ok(text(rows[1]).includes('qq:999') && text(rows[1]).includes('不在群列表中'))
  assert.ok(!text(rows[0]).includes('不在群列表中'))
  ofType(rows[1], 'button').find(button => button.props['aria-label'] === '移除 qq:999').props.onClick()
  assert.deepEqual(changes.at(-1), ['qq:1001'])
})

test('a failed group list read shows the real error with retry, never the empty state, and keeps manual input', async () => {
  let retried = 0
  const { tree } = await pickerView({ loading: false, error: 'REST request failed', catalog: null, retry: () => { retried++ } }, ['qq:5'])
  const [alert] = ofType(tree, 'error-alert')
  assert.equal(alert.props.error, '群列表读取失败：REST request failed')
  alert.props.onRetry(); assert.equal(retried, 1)
  const all = text(tree)
  assert.doesNotMatch(all, /没有在线的账号|没有读到群|权限/)
  assert.ok(all.includes('qq:5'), 'existing whitelist stays visible')
  assert.ok(ofType(tree, 'input').some(input => input.props.id === 'ambient-manual-group'))
  const denied = await pickerView({ loading: false, error: 'Token scope does not allow this route', catalog: null, retry() {} }, [])
  assert.equal(ofType(denied.tree, 'error-alert').length, 0)
  assert.match(text(denied.tree), /没有读取群列表的权限/)
})

test('one account failing is reported next to the groups that did load', async () => {
  const partial = pickerModel.buildGroupCatalog([
    { adapter: 'qq', endpoint: 'main-bot', groups: [{ group_id: 1001, name: '开发群' }] },
    { adapter: 'qq', endpoint: 'backup', error: 'HTTP 500' },
  ])
  let retried = 0
  const { tree } = await pickerView({ loading: false, error: null, catalog: partial, retry: () => { retried++ } }, [])
  assert.equal(ofType(tree, 'checkbox').length, 1)
  assert.match(text(tree), /backup（qq）的群列表没读到：HTTP 500/)
  ofType(tree, 'button').find(button => text(button) === '重新读取群列表').props.onClick()
  assert.equal(retried, 1)
})

async function page() {
  return compile(`${await read('pages/ambient-engagement.tsx')}\nexport { AmbientSettingsSection, AmbientSettingsForm, AmbientStatusSection }`, { ...ui, react: staticHooks() })
}

test('a settings read failure is a permission problem only for 401/403', async () => {
  const module = await page()
  const reloads = []
  const failed = module.AmbientSettingsSection({ read: { loading: false, loaded: false, error: 'connect ECONNREFUSED 127.0.0.1:8086', data: null }, onReload: async () => { reloads.push(1); return null }, currentReadEpoch: () => 0 })
  assert.doesNotMatch(text(failed), /管理员|权限/)
  const [alert] = ofType(failed, 'status-state')
  assert.ok(alert, 'non-permission failures show an error with retry')
  assert.match(alert.props.error, /ECONNREFUSED/)
  alert.props.onRetry(); assert.equal(reloads.length, 1)
  const denied = module.AmbientSettingsSection({ read: { loading: false, loaded: false, error: 'Token scope does not allow this route', data: null }, onReload: async () => null, currentReadEpoch: () => 0 })
  // #64 ambient-settings-write-gating: names the permissions (protocol table), not 「只有管理员」.
  assert.match(text(denied), /查看需要 ops\.config\.read 权限，修改需要 agent\.configure 权限/)
  assert.doesNotMatch(text(denied), /管理员/)
  assert.equal(ofType(denied, 'status-state').length, 0)
})

test('a status read failure shows the real reason and retry', async () => {
  const module = await page()
  let retried = 0
  const tree = module.AmbientStatusSection({ read: { loading: false, loaded: false, error: 'HTTP 500', data: null }, onRetry: () => { retried++ } })
  assert.equal(tree.type, 'status-state')
  assert.equal(tree.props.error, 'HTTP 500')
  // #64 ambient-read-error-raw: StatusState explains the cause; the raw text stays in its 技术详情.
  assert.equal(tree.props.description, undefined)
  tree.props.onRetry(); assert.equal(retried, 1)
})

test('the "only these groups" whitelist uses the group picker instead of a free-text box', async () => {
  const module = await page()
  const initial = { settings: { behavior: 'join', groupScope: 'some', groups: ['qq:1001', 'qq:999'], maxPerHour: 3 }, revision: 'r1' }
  const tree = module.AmbientSettingsForm({ initial, onReload: async () => null })
  assert.equal(ofType(tree, 'textarea').length, 0)
  const [picker] = ofType(tree, 'ambient-group-picker')
  assert.ok(picker, 'group picker is shown')
  assert.deepEqual(picker.props.groups, ['qq:1001', 'qq:999'])
  assert.equal(typeof picker.props.onChange, 'function')
})

// #64 `ambient-picker-stale-and-sandbox`: 「不在群列表中」 alone did not say whether the bot left the group,
// the account is offline, or the platform (e.g. the official QQ bot) cannot list groups at all.
test('a whitelisted group missing from the lists says why', async () => {
  const endpoints = [
    { adapter: 'icqq', name: 'main', connected: true }, { adapter: 'qq', name: 'official', connected: true },
    { adapter: 'kook', name: 'k', connected: false }, { adapter: 'tg', name: 't', connected: true },
  ]
  const read = pickerModel.buildGroupCatalog([
    { adapter: 'icqq', endpoint: 'main', groups: [{ group_id: 1001, name: '开发群' }] },
    { adapter: 'qq', endpoint: 'official', groups: [] },
    { adapter: 'tg', endpoint: 't', error: 'HTTP 500' },
  ], endpoints)
  const cases = {
    'icqq:1054950616': ['not-member', '在线账号的群列表里没有这个群，机器人可能已退群。'],
    'qq:A577AE66': ['no-list', '这个平台没有列出任何群（如 QQ 官方机器人拿不到群列表），无法核对。'],
    'kook:42': ['offline', '这个平台的账号都不在线，读不到群列表。'],
    'tg:-100': ['unread', '这个平台的群列表没读到，见下方原因。'],
    'discord:7': ['no-account', '没有这个平台的账号。'],
  }
  for (const [value, [reason]] of Object.entries(cases)) assert.equal(pickerModel.groupOutsideReason(value, read), reason, value)
  assert.equal(pickerModel.groupOutsideReason('nonsense', read), null)
  const { tree } = await pickerView({ loading: false, error: null, catalog: read, retry() {} }, ['icqq:1001', ...Object.keys(cases)])
  const rows = ofType(elements(tree).find(node => node.props?.['aria-label'] === '已选的群'), 'li')
  assert.ok(!text(rows[0]).includes('不在群列表中'), 'a listed group has no reason')
  Object.values(cases).forEach(([, line], index) => {
    assert.ok(text(rows[index + 1]).includes('不在群列表中'))
    assert.ok(text(rows[index + 1]).includes(line), line)
  })
})

// #64 ambient-settings-write-gating: saving needs config:patch's permission (agent.configure in protocol
// 1.10). Without it the form was editable and 保存 clickable, and only the Host refused the save.
test('without the permission config:patch needs, the settings form is read-only and 保存 is off', async () => {
  const held = new Set(['ops.config.read', 'ambient:read'])
  let requests = 0
  const module = compile(`${await read('pages/ambient-engagement.tsx')}\nexport { AmbientSettingsForm }`, {
    ...ui, react: staticHooks(),
    '../utils/console-access.mjs': { hasConsolePermission: name => held.has(name) },
    '../utils/console-rpc': { requestConsole: async () => { requests++; throw new Error('unexpected request') } },
  })
  const initial = { revision: 'r1', readEpoch: 1, settings: { behavior: 'off', groupScope: 'all', groups: [], maxPerHour: 3 }, judge: { state: 'legacy' } }
  const tree = module.AmbientSettingsForm({ initial, onReload: async () => null, currentReadEpoch: () => 1 })
  const save = ofType(tree, 'button').find(button => text(button) === '保存')
  assert.equal(save.props.disabled, true)
  // Each editor is disabled; read-only actions (重新读取, searching the group list) stay usable.
  assert.deepEqual(ofType(tree, 'radio-group').map(group => group.props.disabled), [true])
  assert.equal(ofType(tree, 'fieldset').some(node => node.props.disabled), false, 'no blanket disabled fieldset')
  assert.match(text(tree), /修改群聊插话设置需要 agent\.configure 权限，当前身份只能查看/)
  // Even a bypassed button sends nothing.
  await save.props.onClick(); assert.equal(requests, 0)

  held.add('agent.configure')
  const writable = module.AmbientSettingsForm({ initial, onReload: async () => null, currentReadEpoch: () => 1 })
  assert.equal(ofType(writable, 'button').find(button => text(button) === '保存').props.disabled, false)
  assert.deepEqual(ofType(writable, 'radio-group').map(group => group.props.disabled), [false])
  assert.doesNotMatch(text(writable), /只能查看/)
})

test('a read-only group picker keeps search and 重新读取 but cannot change the selection', async () => {
  const module = compile(await read('pages/AmbientGroupPicker.tsx'), { ...ui, react: staticHooks() })
  let retried = 0
  const partial = { ...catalog, failures: [{ adapter: 'qq', endpoint: 'side', error: 'timeout' }] }
  const tree = module.AmbientGroupPickerView({ groups: ['qq:1001'], onChange: () => assert.fail('no change'), read: { loading: false, error: null, catalog: partial, retry: () => { retried++ } }, readOnly: true })
  assert.equal(ofType(tree, 'checkbox').every(box => box.props.disabled === true), true)
  assert.equal(ofType(tree, 'button').find(button => button.props['aria-label']?.startsWith('移除')).props.disabled, true)
  assert.equal(ofType(tree, 'input').find(input => input.props.id === 'ambient-manual-group').props.disabled, true)
  assert.equal(ofType(tree, 'input').find(input => input.props.type === 'search').props.disabled, false)
  const reread = ofType(tree, 'button').find(button => text(button) === '重新读取群列表')
  assert.notEqual(reread.props.disabled, true); reread.props.onClick(); assert.equal(retried, 1)
})
