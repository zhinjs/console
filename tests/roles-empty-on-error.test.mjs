import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as accessModel from '../console-ui/src/pages/access/access-model.mjs'
import * as iamRequest from '../console-ui/src/pages/access/iam-request.mjs'

// 「Console 角色」 said 「还没有角色……检查 Host 版本」 and offered 「新建角色」 under a failed read:
// nobody knows whether there are roles, so only the read error may show.
const require = createRequire(import.meta.url)
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const source = await readFile(new URL('../console-ui/src/pages/access/roles.tsx', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText

const Button = ({ children, disabled }) => React.createElement('button', { disabled }, children)
const PageHeader = ({ title, actions }) => React.createElement('header', null, title, actions)
const pass = ({ children }) => React.createElement('div', null, children)

function render(read) {
  const state = { data: { roles: [], plugins: [] }, loading: false, loaded: false, error: null, errorKind: null, failure: null, refresh() {}, ...read }
  const deps = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'lucide-react': new Proxy({}, { get: () => 'svg' }),
    '@zhin.js/ui': new Proxy({}, { get: (_, name) => ({ Button, PageHeader })[name] ?? pass }),
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (message, values) => translate('zh-CN', message, values) }) },
    '../../components/StatusState': { StatusState: ({ kind, title, actions }) => React.createElement('status-state', { kind }, title, actions) },
    '../../components/ApplyFeedback': { useSaveOutcome: () => ({ element: null, report() {} }) },
    '../../components/apply-outcome-model.mjs': {},
    '../../components/toast': { useToast: () => ({}) },
    './access-model.mjs': accessModel,
    './access-components': { IamLoadError: ({ error }) => React.createElement('load-error', null, error), ReadOnlyNotice: () => null },
    './use-held-write': { useHeldWrite: () => [null, () => {}] },
    './use-iam': { useCanManageIam: () => true, useIamRead: () => state },
    './role-write-outcome.mjs': {},
    '../admin-pages.css': {},
  }
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => { assert.ok(name in deps, name); return deps[name] }, module, module.exports)
  return renderToStaticMarkup(React.createElement(module.exports.default))
}
const creates = html => html.match(/<button[^>]*><svg><\/svg>新建角色/g) ?? []

test('a failed first read shows the error alone; creating waits for a read', () => {
  for (const loading of [false, true]) {
    const html = render({ error: 'HTTP 500', errorKind: 'failed', loading })
    assert.match(html, /<load-error>HTTP 500/)
    assert.doesNotMatch(html, /status-state|还没有角色/)
    assert.deepEqual(creates(html), ['<button disabled=""><svg></svg>新建角色'], 'only the header button, disabled')
  }
})

test('an empty list that was read still says so and offers 「新建角色」', () => {
  const html = render({ loaded: true })
  assert.match(html, /<status-state kind="empty">还没有角色/)
  assert.deepEqual(creates(html), ['<button><svg></svg>新建角色', '<button><svg></svg>新建角色'])
})

test('a failed refresh keeps the roles read before', () => {
  const role = { id: 'r1', name: 'support', description: '客服', permissions: [], builtin: false }
  const html = render({ data: { roles: [role], plugins: [] }, loaded: true, error: 'HTTP 500', errorKind: 'failed' })
  assert.match(html, /<load-error>HTTP 500/)
  assert.match(html, /客服/)
})

test('a 2xx without a payload is a failed read, not an empty list', async () => {
  const hook = await readFile(new URL('../console-ui/src/pages/access/use-iam.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(hook, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const read = async body => {
    let state
    const effects = []
    const deps = {
      react: {
        useState: initial => [state = typeof initial === 'function' ? initial() : initial, next => { state = typeof next === 'function' ? next(state) : next }],
        useRef: current => ({ current }), useCallback: run => run, useEffect: run => { effects.push(run) },
      },
      '../../i18n': { useI18n: () => ({ t: (message, values) => translate('zh-CN', message, values) }) },
      '../../utils/auth': { apiFetch: async () => new Response(body, { status: 200 }) },
      '../../hooks/use-console-access': {}, '../../utils/console-access.mjs': {},
      './access-model.mjs': accessModel, './iam-request.mjs': iamRequest,
    }
    const module = { exports: {} }
    new Function('require', 'module', 'exports', compiled)(name => { assert.ok(name in deps, name); return deps[name] }, module, module.exports)
    module.exports.useIamRead('iam.roles.list', accessModel.readRoles, [])
    effects.forEach(run => run())
    await new Promise(resolve => setTimeout(resolve, 20))
    return state
  }
  const broken = await read('<html>proxy</html>')
  assert.deepEqual([broken.loaded, broken.loading, broken.errorKind], [false, false, 'failed'])
  const empty = await read(JSON.stringify({ success: true, data: { roles: [] } }))
  assert.deepEqual([empty.loaded, empty.error, empty.data], [true, null, []])
})
