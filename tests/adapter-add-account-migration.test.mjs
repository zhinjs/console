import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as accountsModel from '../console-ui/src/pages/scope/adapter-accounts-model.mjs'

/**
 * A new project's accounts live in the configuration file (`needsMigration`). The SDK's 「添加账号」 dialog
 * then waits for 「确认迁移」 before it sends anything; 设置 did not render that confirmation, so both save
 * buttons stayed disabled without a request or a message (since #303).
 */
const require = createRequire(import.meta.url)
const source = path => readFile(new URL(`../console-ui/src/pages/scope/${path}`, import.meta.url), 'utf8')
function compile(code, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', output)(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), module, module.exports)
  return module.exports
}
const accountsSource = await source('adapter-accounts.tsx')
const pageSource = await source('adapter-page.tsx')

const passthrough = ({ children }) => createElement(Fragment, null, children)
const empty = () => null
/** Any export that a test does not name renders its children. */
const stubs = named => new Proxy(named, { get: (target, key) => key in target ? target[key] : passthrough, has: () => true })

/** Renders `/scope/sandbox?tab=settings` with the given `useAdapterAccounts()` value; returns the HTML and the dialogs shown. */
function renderSettings(accounts) {
  const dialogs = []
  const i18n = { useI18n: () => ({ locale: 'zh-CN', t: message => message }) }
  const ui = stubs({
    ConfirmDialog: props => { dialogs.push(props); return createElement('div', { role: 'dialog' }, props.title, props.description, props.children) },
    useConfirm: () => ({ confirm: async () => true, ConfirmDialog: null }),
    createPageChromeStore: () => ({}), usePageChromeState: () => undefined,
  })
  const client = {
    AdapterAccountsProvider: passthrough, useAdapterAccounts: () => accounts, AdapterAccountEditor: empty,
    AdapterConsolePage: ({ hostAccounts }) => createElement('div', { 'data-sdk-page': '', 'data-host-accounts': String(hostAccounts) }),
  }
  const accountsModule = compile(accountsSource, { '@zhin.js/client': client, '@zhin.js/ui': ui, '../../i18n': i18n })
  const { AdapterObjectPage } = compile(pageSource, {
    '@zhin.js/client': client, '@zhin.js/ui': ui, '../../i18n': i18n,
    'react-router-dom': { useSearchParams: () => [new URLSearchParams('tab=settings'), () => {}] },
    '../../components/PluginSettingsSection': { PluginSettingsSection: empty },
    '../../components/StatusState': { StatusState: empty },
    '../../console-routes.mjs': { CONSOLE_PATHS: {} },
    '../../hooks/use-console-access': { useConsoleAccess: () => ({}) },
    '../../navigation-sections.mjs': { canSeeRoute: () => true },
    '../../plugin-pages.mjs': { findAdapterWorkbench: () => undefined, getAdapterWorkbenchRevision: () => 0, subscribeAdapterWorkbenches: () => () => {} },
    '../../utils/console-client': { app: { subscribe: () => () => {}, getRoutes: () => [] } },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../../utils/useUnsavedChangesGuard': { useUnsavedChangesGuard: () => null },
    '../../scope/ObjectPageLayout': { ObjectPageLayout: ({ panels }) => panels.settings },
    '../../scope/ChatRolesPanel': { ChatRolesPanel: empty },
    '../../scope/scope-tree.mjs': { SCOPE_TAB_PARAM: 'tab' },
    './adapter-account-cards': { AdapterAccountCards: empty, RefreshOnAccountChange: empty },
    './login-tasks': { useEndpointsAndLogin: () => ({ endpoints: [], tasks: [], loaded: true, refresh() {} }) },
    './scope-overview-model.mjs': { accountStateSignature: () => '', platformLabel: value => value },
    './scope-panels': { ScopeFeaturesPanel: empty, ScopeRecordsPanel: empty },
    './adapter-accounts': accountsModule,
    './adapter-accounts-model.mjs': accountsModel,
  })
  return { html: renderToStaticMarkup(createElement(AdapterObjectPage, { scope: { level: 'adapter', adapter: 'sandbox' } })), dialogs }
}

/** A new project after 「保存并立即启动」: the add dialog is open and the SDK waits for the confirmation. */
function pendingAdd({ busy = false } = {}) {
  const calls = []
  return { calls, accounts: {
    state: 'ready', rows: [], needsMigration: true, canMigrate: true, blocked: false, readOnly: false, add: { open: true, disabled: true, toggle() {} },
    migration: { ids: ['sandbox-bot'], busy, confirm: async () => { calls.push('confirm') }, cancel: () => { calls.push('cancel') } },
    dismissNotice() {}, refresh: async () => {},
  } }
}

test('设置 shows the migration confirmation an add waits for, as a dialog above the add dialog', async () => {
  const { accounts, calls } = pendingAdd()
  const { html, dialogs } = renderSettings(accounts)
  assert.match(html, /data-host-accounts="true"/, 'the SDK page leaves the confirmation to the Console')
  assert.equal(dialogs.length, 1)
  assert.equal(dialogs[0].open, true)
  assert.equal(dialogs[0].title, '确认迁移')
  assert.match(html, /role="dialog"[^]*sandbox-bot/)
  await dialogs[0].onConfirm()
  assert.deepEqual(calls, ['confirm'])
})

test('closing the confirmation cancels the waiting operation, except while it runs', () => {
  const idle = pendingAdd()
  renderSettings(idle.accounts).dialogs[0].onOpenChange(false)
  assert.deepEqual(idle.calls, ['cancel'], 'the add dialog becomes usable again')
  const busy = pendingAdd({ busy: true })
  renderSettings(busy.accounts).dialogs[0].onOpenChange(false)
  assert.deepEqual(busy.calls, [])
})

test('设置 also shows the result of an account operation; accounts the SDK draws are left to the SDK page', () => {
  const { accounts } = pendingAdd()
  const failed = renderSettings({ ...accounts, migration: undefined, notice: { kind: 'error', message: '账号已存在' } })
  assert.equal(failed.dialogs.length, 0)
  assert.match(failed.html, /账号已存在/)
  const unmanaged = renderSettings({ ...accounts, state: 'unmanaged' })
  assert.match(unmanaged.html, /data-host-accounts="false"/)
  assert.equal(unmanaged.dialogs.length, 0)
})
