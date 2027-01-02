import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as statusModel from '../console-ui/src/components/status-state-model.mjs'
import * as accountsModel from '../console-ui/src/pages/scope/adapter-accounts-model.mjs'
import * as overviewModel from '../console-ui/src/pages/scope/scope-overview-model.mjs'

/**
 * 概览 of an adapter drew two bare skeletons until `endpoint.list` answered: with a Host that never
 * answers it stayed grey, without the 「仍在加载…」 explanation the other scope pages show.
 */
const require = createRequire(import.meta.url)
const source = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
function compile(code, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', output)(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), module, module.exports)
  return module.exports
}
const statusSource = await source('components/StatusState.tsx')
const cardsSource = await source('pages/scope/adapter-account-cards.tsx')

const passthrough = ({ children }) => createElement(Fragment, null, children)
const empty = () => null
const ui = {
  Badge: passthrough, Button: passthrough, Card: passthrough, EmptyState: ({ title }) => title,
  Skeleton: () => createElement('i', { 'data-skeleton': '' }),
  cn: (...names) => names.filter(Boolean).join(' '),
  useConfirm: () => ({ confirm: async () => true, ConfirmDialog: null }),
}
const i18n = { useI18n: () => ({ locale: 'zh-CN', t: (message, values = []) => message.replace(/\{(\d)\}/gu, (_, index) => values[index]) }) }
const router = { Link: ({ to, children }) => createElement('a', { href: to }, children) }

const { StatusState } = compile(statusSource, {
  '@zhin.js/ui': ui, 'react-router-dom': router, '../i18n': i18n, './status-surfaces.css': {},
  './status-state-model.mjs': statusModel, '../console-routes.mjs': { CONSOLE_PATHS: { opsSelfCheck: '/ops/self-check' } },
})
const { AdapterAccountCards } = compile(cardsSource, {
  '@zhin.js/ui': ui, 'react-router-dom': router, '../../i18n': i18n,
  '../../components/BotAccountCard': { BotAccountCard: empty },
  '../../components/StatusState': { StatusState },
  '../../console-routes.mjs': { adapterManageHref: () => '/manage', endpointHref: () => '/endpoint' },
  '../../plugin-pages.mjs': { getAdapterWorkbenchRevision: () => 0, hasCustomAdapterWorkbench: () => false, subscribeAdapterWorkbenches: () => () => {} },
  '../../utils/console-client': { app: { subscribe: () => () => {}, getRoutes: () => [] } },
  '../features/use-feature-data': { useFeatureMatrix: () => ({ source: 'none', endpoints: {} }) },
  '../../scope/ObjectPageLayout': { ObjectSection: passthrough },
  './scope-overview-model.mjs': overviewModel,
  './configured-account-actions': { ConfigDriftProvider: passthrough, ConfigDriftSection: empty, ConfiguredAccountActions: empty },
  './adapter-accounts': { ManagedAccountsStatus: empty, useManagedAccounts: () => undefined },
  './adapter-accounts-model.mjs': accountsModel,
})

/** Renders the cards; every clock read after the first one is `waited` ms later. */
function render(t, data, waited = 0) {
  const start = 1_000_000
  let reads = 0
  const clock = t.mock.method(Date, 'now', () => reads++ === 0 ? start : start + waited)
  try {
    return renderToStaticMarkup(createElement(AdapterAccountCards, {
      scope: { level: 'adapter', adapter: 'sandbox' },
      data: { endpoints: [], tasks: [], loaded: false, loading: true, error: null, refresh() {}, ...data },
    }))
  } finally { clock.mock.restore() }
}

test('the account list keeps its card skeletons while the read is young', t => {
  const html = render(t, {})
  assert.match(html, /role="status" aria-busy="true"[^>]*data-status-kind="loading"/)
  assert.equal(html.match(/data-skeleton/gu).length, 2)
  assert.doesNotMatch(html, /仍在加载/)
})

test('an account list that gets no answer says how long it waited and why', t => {
  const html = render(t, {}, 12_000)
  assert.match(html, /data-loading-slow="true"/)
  assert.match(html, /仍在加载…/)
  assert.match(html, /已经等了 12 秒还没有答复/)
  for (const cause of statusModel.SLOW_LOADING_COPY.causes) assert.ok(html.includes(cause), cause)
  assert.match(html, /href="\/ops\/self-check"/)
  assert.doesNotMatch(html, /data-skeleton/)
})

test('an answered or failed read is not reported as loading', t => {
  const answered = render(t, { loaded: true, loading: false }, 12_000)
  assert.match(answered, /这个适配器还没有账号/)
  assert.doesNotMatch(answered, /data-status-kind="loading"/)
  const failed = render(t, { loading: false, error: new Error('boom') }, 12_000)
  assert.match(failed, /role="alert"/)
  assert.doesNotMatch(failed, /data-status-kind="loading"/)
})
