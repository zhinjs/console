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

/** Stateful hook runner for multi-step combobox interaction tests (typing, Enter, Backspace, open/close). */
function statefulHooks() {
  const states = []
  const refs = []
  let s = 0
  let r = 0
  return {
    reset() { s = 0; r = 0 },
    hooks: {
      useState(initial) {
        const idx = s++
        if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial
        return [states[idx], next => { states[idx] = typeof next === 'function' ? next(states[idx]) : next }]
      },
      useRef(current) {
        const idx = r++
        if (!(idx in refs)) refs[idx] = { current }
        return refs[idx]
      },
      useCallback: fn => fn,
      useMemo: fn => fn(),
      useEffect() {},
    },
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

async function pickerView(catalogRead, groups, { groupScope = 'some', defaultOpen = true, readOnly = false } = {}) {
  const module = compile(await read('pages/AmbientGroupPicker.tsx'), { ...ui, react: staticHooks() })
  const changes = []
  const scopes = []
  const tree = module.AmbientGroupPickerView({
    groupScope,
    onScopeChange: next => scopes.push(next),
    groups,
    onChange: next => changes.push(next),
    read: catalogRead,
    defaultOpen,
    readOnly,
  })
  return { tree, changes, scopes }
}

const catalog = pickerModel.buildGroupCatalog([
  { adapter: 'qq', endpoint: 'main-bot', groups: [{ group_id: 1001, name: '开发群' }, { group_id: 1002, name: '闲聊群' }] },
  { adapter: 'slack', endpoint: 'work', groups: [{ group_id: 'C0123ABC', name: 'general' }] },
])

test('combobox dropdown puts 全部 first, groups options by account, and toggles selections', async () => {
  let retried = 0
  const { tree, changes, scopes } = await pickerView({ loading: false, error: null, catalog, retry: () => { retried++ } }, ['qq:1001', 'qq:999'])
  const options = elements(tree).filter(node => node.props?.role === 'option')
  assert.equal(options[0].props['data-group-option'], 'all', 'first option in dropdown is 全部')
  assert.match(text(options[0]), /全部.*对所有群生效/)

  const categories = elements(tree).filter(node => node.props?.role === 'group').map(node => node.props['aria-label'])
  assert.deepEqual(categories, ['main-bot · qq', 'work · slack'])

  const groupOptions = options.filter(option => option.props['data-group-option'] !== 'all')
  assert.deepEqual(groupOptions.map(option => option.props['aria-selected']), [true, false, false])
  assert.ok(groupOptions.some(option => text(option).includes('闲聊群') && text(option).includes('qq:1002')))

  groupOptions[1].props.onClick()
  assert.deepEqual(changes.at(-1), ['qq:1001', 'qq:999', 'qq:1002'])
  groupOptions[0].props.onClick()
  assert.deepEqual(changes.at(-1), ['qq:999'])

  options[0].props.onClick()
  assert.equal(scopes.at(-1), 'all')

  const input = ofType(tree, 'input').find(node => node.props.role === 'combobox')
  assert.equal(input.props['aria-label'], '搜索群名、群号或输入平台:群号')
  assert.equal(input.props.disabled, undefined)
  assert.equal(retried, 0)
})

test('selecting 全部 shows the 全部 chip and picking a specific group switches back to some', async () => {
  const { tree, changes, scopes } = await pickerView(
    { loading: false, error: null, catalog, retry() {} },
    ['qq:1001'],
    { groupScope: 'all', defaultOpen: true },
  )
  const allChip = elements(tree).find(node => node.props?.['data-group-chip'] === 'all')
  assert.ok(allChip, '全部 chip is shown in the input box')
  assert.match(text(allChip), /全部/)

  const opt = elements(tree).find(node => node.props?.['data-group-option'] === 'qq:1002')
  assert.equal(opt.props['aria-selected'], false)
  opt.props.onClick()
  assert.equal(scopes.at(-1), 'some')
  assert.deepEqual(changes.at(-1), ['qq:1002'])
})

test('combobox filters across categories and supports inline custom platform:groupId entry and backspace removal', async () => {
  const runner = statefulHooks()
  const module = compile(await read('pages/AmbientGroupPicker.tsx'), { ...ui, react: runner.hooks })
  let groupScope = 'some'
  let groups = ['qq:1001']
  const render = () => {
    runner.reset()
    return module.AmbientGroupPickerView({
      groupScope,
      onScopeChange: next => { groupScope = next },
      groups,
      onChange: next => { groups = next },
      read: { loading: false, error: null, catalog, retry() {} },
      defaultOpen: true,
    })
  }

  // Search by group name filters categories and hides non-matching categories.
  let tree = render()
  let input = ofType(tree, 'input').find(node => node.props.role === 'combobox')
  input.props.onChange({ target: { value: 'general' } })
  tree = render()
  const categories = elements(tree).filter(node => node.props?.role === 'group').map(node => node.props['aria-label'])
  assert.deepEqual(categories, ['work · slack'])

  // Typing a valid custom platform:groupId shows "+ 添加「...」" and Enter adds it directly.
  input = ofType(tree, 'input').find(node => node.props.role === 'combobox')
  input.props.onChange({ target: { value: 'icqq:742600824' } })
  tree = render()
  const manualOption = elements(tree).find(node => node.props?.['data-group-option'] === 'manual-add')
  assert.ok(manualOption, 'inline manual add action row is rendered')
  assert.match(text(manualOption), /添加「icqq:742600824」/)

  input = ofType(tree, 'input').find(node => node.props.role === 'combobox')
  input.props.onKeyDown({ key: 'Enter', preventDefault() {} })
  assert.deepEqual(groups, ['qq:1001', 'icqq:742600824'])

  // Backspace on empty input removes the last chip.
  tree = render()
  input = ofType(tree, 'input').find(node => node.props.role === 'combobox')
  assert.equal(input.props.value, '')
  input.props.onKeyDown({ key: 'Backspace', preventDefault() {} })
  assert.deepEqual(groups, ['qq:1001'])
})

test('whitelisted groups missing from the list stay visible as chips, explained, and removable', async () => {
  const { tree, changes } = await pickerView({ loading: false, error: null, catalog, retry() {} }, ['qq:1001', 'qq:999'])
  const chips = elements(tree).filter(node => node.props?.['data-group-chip'])
  assert.equal(chips.length, 2)
  assert.ok(text(chips[0]).includes('开发群'))
  assert.equal(chips[0].props.title, 'qq:1001')
  assert.ok(text(chips[1]).includes('qq:999'))

  const removeBtn = ofType(chips[1], 'button').find(button => button.props['aria-label'] === '移除 qq:999')
  removeBtn.props.onClick({ stopPropagation() {} })
  assert.deepEqual(changes.at(-1), ['qq:1001'])

  const missingNotice = elements(tree).find(node => node.props?.['aria-label'] === '不在群列表中的已选群')
  assert.ok(missingNotice)
  assert.ok(text(missingNotice).includes('qq:999') && text(missingNotice).includes('不在群列表中'))
  assert.ok(!text(missingNotice).includes('qq:1001'))
})

test('a failed group list read shows the real error with retry, never the empty state, and keeps inline input', async () => {
  let retried = 0
  const { tree } = await pickerView({ loading: false, error: 'REST request failed', catalog: null, retry: () => { retried++ } }, ['qq:5'])
  const [alert] = ofType(tree, 'error-alert')
  assert.equal(alert.props.error, '群列表读取失败：REST request failed')
  alert.props.onRetry(); assert.equal(retried, 1)
  const all = text(tree)
  assert.doesNotMatch(all, /没有在线的账号|没有读到群|权限/)
  assert.ok(all.includes('qq:5'), 'existing whitelist stays visible')
  assert.ok(ofType(tree, 'input').some(input => input.props.role === 'combobox'))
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
  const groupOptions = elements(tree).filter(node => node.props?.role === 'option' && node.props['data-group-option'] !== 'all')
  assert.equal(groupOptions.length, 1)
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

test('ambient settings uses the unified group combobox and compact horizontal behavior cards without subtitles', async () => {
  const module = await page()
  const initial = { settings: { behavior: 'join', groupScope: 'some', groups: ['qq:1001', 'qq:999'], maxPerHour: 3 }, revision: 'r1' }
  const tree = module.AmbientSettingsForm({ initial, onReload: async () => null })
  assert.equal(ofType(tree, 'textarea').length, 0)
  const [picker] = ofType(tree, 'ambient-group-picker')
  assert.ok(picker, 'group combobox is shown')
  assert.equal(picker.props.groupScope, 'some')
  assert.equal(typeof picker.props.onScopeChange, 'function')
  assert.deepEqual(picker.props.groups, ['qq:1001', 'qq:999'])
  assert.equal(typeof picker.props.onChange, 'function')

  const [behaviorGroup] = ofType(tree, 'radio-group')
  assert.match(behaviorGroup.props.className, /sm:grid-cols-3/)
  const choiceLabels = ofType(behaviorGroup, 'label').map(text)
  assert.deepEqual(choiceLabels, ['关闭', '只观察', '主动参与'])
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
  const rows = ofType(elements(tree).find(node => node.props?.['aria-label'] === '不在群列表中的已选群'), 'li')
  assert.equal(rows.length, Object.keys(cases).length, 'listed group is excluded from missing notice')
  Object.values(cases).forEach(([, line], index) => {
    assert.ok(text(rows[index]).includes('不在群列表中'))
    assert.ok(text(rows[index]).includes(line), line)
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

test('a read-only group combobox keeps search and 重新读取 but cannot change the selection', async () => {
  let retried = 0
  const partial = { ...catalog, failures: [{ adapter: 'qq', endpoint: 'side', error: 'timeout' }] }
  const { tree } = await pickerView(
    { loading: false, error: null, catalog: partial, retry: () => { retried++ } },
    ['qq:1001'],
    { readOnly: true, defaultOpen: true },
  )
  const options = elements(tree).filter(node => node.props?.role === 'option')
  assert.equal(options.every(option => option.props.disabled === true), true)
  assert.equal(ofType(tree, 'button').find(button => button.props['aria-label']?.startsWith('移除')).props.disabled, true)
  assert.equal(ofType(tree, 'input').find(input => input.props.role === 'combobox').props.disabled, undefined)
  const reread = ofType(tree, 'button').find(button => text(button) === '重新读取群列表')
  assert.notEqual(reread.props.disabled, true); reread.props.onClick(); assert.equal(retried, 1)
})
