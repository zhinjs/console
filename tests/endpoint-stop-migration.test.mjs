// A new project's accounts live in the configuration file: 停止 / 重启 / 启动 on the account page then wait
// for 「确认迁移」. The page changed `refreshKey` right after the call returned, and the SDK's re-read for a
// new `refreshKey` drops the pending consent: it was gone within milliseconds and nothing was sent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import * as scopeTree from '../console-ui/src/scope/scope-tree.mjs'

const source = await readFile(new URL('../console-ui/src/pages/scope/endpoint-page.tsx', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
const elements = node => Array.isArray(node) ? node.flatMap(elements) : node && typeof node === 'object' ? [node, ...elements(node.props?.children)] : []
const text = node => Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props?.children) : typeof node === 'string' ? node : ''

/** The account controller of `@zhin.js/client` as far as start / stop, consent, notice and `refreshKey` go. */
function createAccounts({ needsMigration, enabled, fail }) {
  const state = { needsMigration, enabled, busy: false, migration: undefined, notice: undefined }
  const requests = []
  const toggle = async next => {
    const perform = async confirmed => {
      state.busy = true
      requests.push(`${next ? 'start' : 'stop'}${confirmed ? ' +migrate' : ''}`)
      await null
      if (fail) state.notice = { kind: 'error' }
      else Object.assign(state, { enabled: next, needsMigration: false, notice: { kind: 'ok' } })
      Object.assign(state, { migration: undefined, busy: false })
    }
    if (state.needsMigration) state.migration = { ids: ['sandbox-two'], confirm: () => perform(true), cancel: () => { state.migration = undefined } }
    else await perform(false)
  }
  let seen
  return {
    state, requests,
    receive(refreshKey) {
      if (seen !== undefined && !Object.is(seen, refreshKey)) Object.assign(state, { migration: undefined, notice: undefined })
      seen = refreshKey
    },
    read: () => ({
      state: 'ready', blocked: false, needsMigration: state.needsMigration, migration: state.migration, notice: state.notice,
      rows: [{ key: 'two:1', endpointId: 'sandbox-two', enabled: state.enabled, disabled: state.busy || !!state.migration, can: { toggle: true }, busy: { toggle: state.busy }, start: () => toggle(true), stop: () => toggle(false) }],
    }),
  }
}

function mount(options) {
  const accounts = createAccounts(options)
  const slots = new Map()
  let current, cursor, effects = [], tab = 'overview'
  const slot = initial => { const own = slots.get(current), index = cursor++; if (!(index in own)) own[index] = initial(); return own[index] }
  const changed = (before, deps) => !before || deps.some((value, index) => !Object.is(value, before[index]))
  const react = {
    useState(initial) { const cell = slot(() => ({ value: initial })); return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next }] },
    useRef: initial => slot(() => ({ current: initial })),
    useCallback(fn, deps) { const cell = slot(() => ({})); if (changed(cell.deps, deps)) Object.assign(cell, { fn, deps }); return cell.fn },
    useEffect(fn, deps) { const cell = slot(() => ({})); if (changed(cell.deps, deps)) { cell.deps = deps; effects.push(fn) } },
  }
  const data = { endpoints: [], tasks: [], refresh() {} }
  const mocks = {
    react, 'react/jsx-runtime': jsxRuntime,
    '../../i18n': { useI18n: () => ({ t: message => message }) },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../../hooks/use-console-access': { useConsoleAccess: () => ({}) },
    '../../scope/ObjectPageLayout': { ObjectPageLayout: 'layout', useScopeTab: () => [tab, () => {}] },
    './adapter-accounts': { ManagedAccountsProvider: 'provider', ManagedAccountsStatus: 'status', useManagedAccounts: () => accounts.read() },
    './login-tasks': { useEndpointsAndLogin: () => data, WaitingLoginBadge: 'badge' },
    './scope-overview-model.mjs': { endpointAccessState: () => ({ kind: 'unlisted' }), endpointInfoWanted: () => false, loginTasksFor: () => [], platformLabel: value => value },
    './scope-panels': { ScopeFeaturesPanel: 'features', ScopeRecordsPanel: 'records', useEndpointInfo: () => ({ info: null, error: null, loaded: false }) },
    '../../console-routes.mjs': { adapterManageHref: () => '/' },
  }
  const stub = new Proxy({}, { get: (_, name) => String(name) })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => mocks[name] ?? stub, module, module.exports)
  const call = (component, props) => { current = component; cursor = 0; if (!slots.has(component)) slots.set(component, []); return component(props) }
  let layout
  const render = () => {
    const provider = call(module.exports.EndpointObjectPage, { scope: { level: 'endpoint', adapter: 'sandbox', endpoint: 'sandbox-two' } })
    accounts.receive(provider.props.refreshKey)
    layout = call(provider.props.children.type, provider.props.children.props)
    const run = effects; effects = []; run.forEach(fn => fn())
  }
  const settle = async () => { for (let i = 0; i < 6; i++) { render(); await new Promise(resolve => setImmediate(resolve)) } render() }
  const button = label => elements(layout.props.actions).find(node => node.type === 'Button' && text(node.props.children) === label)
  /** Tabs above which the account status (consent, notice) is drawn. */
  const statusTabs = () => scopeTree.SCOPE_TABS.endpoint.filter(id => { tab = id; render(); return elements(layout.props.notice).some(node => node.type === 'status') })
  render()
  return {
    accounts, settle, button, statusTabs,
    async click(label) { button(label).props.onClick(); await settle() },
    async confirm() { assert.ok(accounts.state.migration, 'the consent is shown'); void accounts.state.migration.confirm(); await settle() },
    async cancel() { assert.ok(accounts.state.migration, 'the consent is shown'); accounts.state.migration.cancel(); await settle() },
  }
}

test('停止 keeps the migration consent until it is answered, then stops the account', async () => {
  const page = mount({ needsMigration: true, enabled: true })
  await page.click('停止')
  assert.deepEqual(page.accounts.requests, [])
  await page.confirm()
  assert.deepEqual(page.accounts.requests, ['stop +migrate'])
  assert.ok(page.button('启动'))
})

test('the consent and the result show on every tab, since every tab offers 停止 / 启动', async () => {
  const every = [...scopeTree.SCOPE_TABS.endpoint]
  const page = mount({ needsMigration: true, enabled: true })
  assert.deepEqual(page.statusTabs(), ['overview', 'access'], 'the standing migration hint stays on 概览 and 接入')
  await page.click('停止')
  assert.deepEqual(page.statusTabs(), every)
  await page.confirm()
  assert.ok(page.accounts.state.notice)
  assert.deepEqual(page.statusTabs(), every)
})

test('启动 keeps the migration consent until it is answered, then starts the account', async () => {
  const page = mount({ needsMigration: true, enabled: false })
  await page.click('启动')
  await page.confirm()
  assert.deepEqual(page.accounts.requests, ['start +migrate'])
})

test('重启 waits for the consent and then starts the account again; cancelling it leaves the account running', async () => {
  const page = mount({ needsMigration: true, enabled: true })
  await page.click('重启')
  await page.cancel()
  assert.deepEqual(page.accounts.requests, [])
  assert.equal(page.button('重启').props.disabled, false)
  await page.click('重启')
  await page.confirm()
  assert.deepEqual(page.accounts.requests, ['stop +migrate', 'start'])
  assert.equal(page.accounts.state.enabled, true)
})

test('without a migration 停止 and 重启 still work, and the result stays on the page', async () => {
  const page = mount({ needsMigration: false, enabled: true })
  await page.click('重启')
  assert.deepEqual(page.accounts.requests, ['stop', 'start'])
  await page.click('停止')
  assert.deepEqual(page.accounts.requests, ['stop', 'start', 'stop'])
  assert.deepEqual(page.accounts.state.notice, { kind: 'ok' })
})

test('a 重启 whose stop fails says so and does not spin forever', async () => {
  const page = mount({ needsMigration: false, enabled: true, fail: true })
  await page.click('重启')
  assert.deepEqual(page.accounts.requests, ['stop'])
  assert.deepEqual(page.accounts.state.notice, { kind: 'error' })
  assert.equal(page.button('重启').props.disabled, false)
})

test('the page layout shows the notice above every tab, also one the viewer may not use', async () => {
  const layoutSource = await readFile(new URL('../console-ui/src/scope/ObjectPageLayout.tsx', import.meta.url), 'utf8')
  const layoutCode = ts.transpileModule(layoutSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const passthrough = ({ children }) => React.createElement(React.Fragment, null, children)
  const stub = named => new Proxy(named, { get: (target, key) => target[key] ?? passthrough })
  const html = (tab, permissions) => {
    const mocks = {
      react: React, 'react/jsx-runtime': jsxRuntime,
      'react-router-dom': { useSearchParams: () => [new URLSearchParams({ tab }), () => {}] },
      '@zhin.js/ui': stub({ cn: (...names) => names.filter(Boolean).join(' '), TabsContent: ({ value, children }) => value === tab ? children : null }),
      '../i18n': { useI18n: () => ({ t: message => message }) },
      '../components/StatusState': { StatusState: ({ kind }) => React.createElement('i', null, kind) },
      '../hooks/use-console-access': { useConsoleAccess: () => ({}) },
      './scope-tree.mjs': { ...scopeTree, scopeTabAllowed: id => permissions.includes(id) },
    }
    const module = { exports: {} }
    new Function('require', 'module', 'exports', layoutCode)(name => mocks[name] ?? stub({}), module, module.exports)
    return renderToStaticMarkup(React.createElement(module.exports.ObjectPageLayout, {
      scope: { level: 'endpoint', adapter: 'sandbox', endpoint: 'sandbox-two' }, title: 'sandbox-two', flushTabs: ['chat'], panels: { [tab]: 'PANEL' }, notice: 'CONSENT',
    }))
  }
  for (const tab of scopeTree.SCOPE_TABS.endpoint) assert.equal(html(tab, [tab]).split('CONSENT').length, 2, tab)
  const refused = html('roles', [])
  assert.match(refused, /CONSENT.*forbidden/)
  assert.doesNotMatch(refused, /PANEL/)
})
