import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as accessModel from '../console-ui/src/pages/access/access-model.mjs'
import * as iamModel from '../console-ui/src/pages/access/iam-request.mjs'
import * as outcomeModel from '../console-ui/src/components/apply-outcome-model.mjs'
import * as receiptModel from '../console-ui/src/components/action-receipt-model.mjs'
import * as tokenOutcome from '../console-ui/src/pages/access/token-create-outcome.mjs'
import * as userOutcome from '../console-ui/src/pages/access/user-write-outcome.mjs'
import * as authModel from '../console-ui/src/utils/console-auth-model.mjs'
import { statusFromError } from '../console-ui/src/components/status-state-model.mjs'

// A proxy may answer 200 with its own HTML page. The access pages read that as an empty list, so a
// 「核对」 after a lost revoke reported 「已核对：修改已生效」 while the token still worked.
const require = createRequire(import.meta.url)
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const src = path => new URL(`../console-ui/src/${path}`, import.meta.url)
const read = path => readFileSync(src(path), 'utf8')
const zh = (message, values) => translate('zh-CN', message, values)

function load(path, deps) {
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => { assert.ok(name in deps, name); return deps[name] }, module, module.exports)
  return module.exports
}

const HTML = () => new Response('<html>proxy</html>', { status: 200, headers: { 'content-type': 'text/html' } })
const ok = data => () => new Response(JSON.stringify({ success: true, data }), { status: 200 })
/** The real `use-iam` over scripted replies by RPC type. */
const iam = replies => load('pages/access/use-iam.ts', {
  react: React, '../../i18n': {}, '../../hooks/use-console-access': {}, '../../utils/console-access.mjs': {},
  '../../utils/auth': { apiFetch: async (_, init) => replies[JSON.parse(init.body).type]() },
  './access-model.mjs': accessModel, './iam-request.mjs': iamModel,
})

const TOKEN = { id: 't1', userId: 'u1', name: 'deploy', permissions: null, expiresAt: null, lastUsedAt: null, createdAt: 1 }
const USER = { id: 'u1', username: 'alice', displayName: 'Alice', disabled: false, bindings: [] }

/** Renders a page, presses the button matching `label`, and returns its receipt handlers. */
function receiptOf(path, replies, rows, label) {
  let options, plan
  const pressed = []
  const pass = ({ children }) => React.createElement('div', null, children)
  const press = ({ children, onClick, onSelect }) => {
    if (JSON.stringify(children ?? '').includes(`"${label}"`)) pressed.push(onClick ?? onSelect)
    return React.createElement('button', null, children)
  }
  const list = { data: rows, loading: false, loaded: true, error: null, refresh() {} }
  const page = load(path, {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'), 'react-router-dom': { Link: pass },
    'lucide-react': new Proxy({}, { get: () => 'svg' }),
    '@zhin.js/ui': new Proxy({}, { get: (_, name) => name === 'Button' || name === 'DropdownMenuItem' ? press : pass }),
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t: zh, date: String }) },
    '../../console-routes.mjs': { CONSOLE_PATHS: {} },
    '../../components/StatusState': { StatusState: pass },
    '../../components/ActionReceipt': { ActionReceipt: () => null, useActionReceipt: value => { options = value; return { state: { phase: 'idle' }, prepare(value) { plan = value } } } },
    '../../components/ApplyFeedback': { useSaveOutcome: () => ({ element: null, report() {} }) },
    '../../components/apply-outcome-model.mjs': outcomeModel, '../../components/action-receipt-model.mjs': receiptModel,
    '../../components/toast': { useToast: () => ({}) },
    '../../utils/console-auth-model.mjs': authModel, '../clipboard-copy.mjs': {},
    './access-model.mjs': accessModel, './token-create-outcome.mjs': tokenOutcome, './user-write-outcome.mjs': userOutcome,
    './use-held-write': { useHeldWrite: () => [null, () => {}], useAccessReceiptKey: String },
    './access-components': new Proxy({}, { get: () => pass }),
    './use-iam': { ...iam(replies), useCanManageIam: () => true, useIamRead: () => list, useIamUsers: () => list },
    '../admin-pages.css': {},
  })
  renderToStaticMarkup(React.createElement(page.default))
  assert.equal(pressed.length, 1, label)
  pressed[0]()
  return { submit: () => options.submit(plan), verify: since => options.verify(plan, since) }
}
const revoke = replies => receiptOf('pages/access/tokens.tsx', replies, [TOKEN], '吊销')
const disable = replies => receiptOf('pages/access/users.tsx', replies, [USER], '禁用')

test('「核对」 of a lost revoke decides only from a list that was read', async () => {
  await assert.rejects(revoke({ 'iam.tokens.list': HTML }).verify())
  await assert.rejects(revoke({ 'iam.tokens.list': ok({}) }).verify())
  assert.deepEqual(await revoke({ 'iam.tokens.list': ok({ tokens: [TOKEN] }) }).verify(), { applied: false })
  assert.deepEqual(await revoke({ 'iam.tokens.list': ok({ tokens: [] }) }).verify(), { applied: true })
})

test('「核对」 right after a lost revoke or disable does not claim 未执行 while the Host may still apply it', async () => {
  const cases = [
    since => revoke({ 'iam.tokens.list': ok({ tokens: [TOKEN] }) }).verify(since),
    since => disable({ 'iam.users.list': ok({ users: [USER] }) }).verify(since),
  ]
  for (const check of cases) {
    const early = await check(Date.now() - 1000)
    assert.equal(early.applied, undefined)
    assert.match(early.message, /秒后再核对/)
    const settled = receiptModel.receiptReducer({ phase: 'verifying', finishedAt: 5 }, { type: 'verified', value: early })
    assert.deepEqual([settled.phase, settled.finishedAt], ['unknown', 5])
    assert.deepEqual(await check(Date.now() - tokenOutcome.TOKEN_CREATE_SETTLE_MS), { applied: false })
  }
  assert.deepEqual(await revoke({ 'iam.tokens.list': ok({ tokens: [] }) }).verify(Date.now()), { applied: true })
})

test('a held write outlives its page, per page, Host and user', () => {
  let user = 'a'
  let base = 'http://h1'
  const page = () => load('pages/access/use-held-write.ts', {
    react: { useCallback: run => run, useSyncExternalStore: (_, get) => get() },
    '../../hooks/use-console-session': { useConsoleSession: () => ({ me: { kind: 'user', user: { id: user } } }) },
    '../../utils/auth': { getApiBase: () => base },
  })
  const { useHeldWrite } = page()
  const held = { action: 'delete' }
  useHeldWrite('users')[1](held)
  assert.equal(useHeldWrite('users')[0], held)
  assert.equal(useHeldWrite('roles')[0], null)
  user = 'b'
  assert.equal(useHeldWrite('users')[0], null)
  user = 'a'; base = 'http://h2'
  assert.equal(useHeldWrite('users')[0], null)
  base = 'http://h1'
  useHeldWrite('users')[1](value => value === held ? null : value)
  assert.equal(useHeldWrite('users')[0], null)
})

test('an access request nobody answers ends by itself', async () => {
  let signal
  const hook = load('pages/access/use-iam.ts', {
    react: React, '../../i18n': {}, '../../hooks/use-console-access': {}, '../../utils/console-access.mjs': {},
    '../../utils/auth': { apiFetch: async (_, init) => { signal = init.signal; throw new DOMException('signal timed out', 'TimeoutError') } },
    './access-model.mjs': accessModel, './iam-request.mjs': iamModel,
  })
  await assert.rejects(hook.iamRequest('iam.users.delete', {}, zh), error => tokenOutcome.tokenCreateUnknown(error))
  assert.ok(signal instanceof AbortSignal)
})

test('a revoke or disable the Host did not answer is an unknown outcome, never 已完成', async () => {
  const phase = value => receiptModel.receiptReducer({ phase: 'submitting' }, { type: 'resolve', value }).phase
  for (const reply of [HTML, () => new Response('bad gateway', { status: 502 }), () => new Response('', { status: 504 })]) {
    assert.equal(phase(await revoke({ 'iam.tokens.revoke': reply }).submit()), 'unknown')
    assert.equal(phase(await disable({ 'iam.users.disable': reply }).submit()), 'unknown')
  }
  // What the Host refused was certainly not applied.
  const refused = () => new Response(JSON.stringify({ success: false, code: 'not_found', error: 'x' }), { status: 404 })
  await assert.rejects(revoke({ 'iam.tokens.revoke': refused }).submit(), error => statusFromError(error).kind === 'error')
})

test('「核对」 of a lost disable settles when the user is gone, and a missing list decides nothing', async () => {
  await assert.rejects(disable({ 'iam.users.list': HTML }).verify())
  const gone = await disable({ 'iam.users.list': ok({ users: [] }) }).verify()
  assert.equal(gone.applied, false)
  assert.match(gone.message, /alice 已不存在/)
  const settled = receiptModel.receiptReducer({ phase: 'verifying' }, { type: 'verified', value: gone })
  assert.equal(receiptModel.receiptBlocksActions(settled), false)
  assert.deepEqual(await disable({ 'iam.users.list': ok({ users: [{ ...USER, disabled: true }] }) }).verify(), { applied: true })
})

test('a changed payload never shows the rows read for the previous one, also when its read fails', async () => {
  const slots = []
  let cursor, effects
  const slot = make => { const index = cursor++; if (!(index in slots)) slots[index] = make(); return index }
  const same = (a, b) => a && a.length === b.length && a.every((item, index) => Object.is(item, b[index]))
  const react = {
    useState: initial => { const index = slot(() => typeof initial === 'function' ? initial() : initial); return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }] },
    useRef: current => slots[slot(() => ({ current }))],
    useCallback: (run, deps) => { const index = slot(() => ({})); if (!same(slots[index].deps, deps)) slots[index] = { run, deps }; return slots[index].run },
    useEffect: (run, deps) => { const index = slot(() => ({})); if (!same(slots[index].deps, deps)) { const previous = slots[index]; effects.push(() => { previous.stop?.(); slots[index].stop = run() }); slots[index] = { deps } } },
  }
  const i18n = { t: zh }
  let reply = ok({ tokens: [TOKEN] })
  const hook = load('pages/access/use-iam.ts', {
    react, '../../i18n': { useI18n: () => i18n }, '../../hooks/use-console-access': {}, '../../utils/console-access.mjs': {},
    '../../utils/auth': { apiFetch: async () => reply() }, './access-model.mjs': accessModel, './iam-request.mjs': iamModel,
  })
  const render = payload => { cursor = 0; effects = []; const value = hook.useIamRead('iam.tokens.list', accessModel.readTokens, [], payload); for (const run of effects) run(); return value }
  const settle = () => new Promise(resolve => setTimeout(resolve, 5))
  render({}); await settle()
  assert.equal(render({}).data.length, 1)
  // A failed refresh of the same listing keeps its rows.
  reply = () => new Response('', { status: 500 })
  render({}).refresh(); await settle()
  assert.deepEqual([render({}).loaded, render({}).data.length], [true, 1])
  // The very first render under another filter already shows nothing of it.
  const first = render({ userId: 'u2' })
  assert.deepEqual([first.loaded, first.loading, first.data.length, first.error], [false, true, 0, null])
  await settle()
  const failed = render({ userId: 'u2' })
  assert.deepEqual([failed.loaded, failed.loading, failed.data.length], [false, false, 0])
  assert.ok(failed.error)
})

test('a lost connection is an unknown outcome however the browser words it', async () => {
  const lost = () => { throw new TypeError('The network connection was lost.') }
  await assert.rejects(iam({ 'iam.users.delete': lost }).iamRequest('iam.users.delete', {}, zh), error => tokenOutcome.tokenCreateUnknown(error))
})

test('a write whose read-back was not read says so, and claims no mismatch', async () => {
  for (const list of [HTML, () => new Response('', { status: 500 })]) {
    for (const result of [
      await revoke({ 'iam.tokens.revoke': ok({ revoked: true }), 'iam.tokens.list': list }).submit(),
      await disable({ 'iam.users.disable': ok({ user: USER }), 'iam.users.list': list }).submit(),
    ]) {
      assert.equal(result.mismatch, undefined)
      assert.match(result.message, /没能重新读取核对/)
    }
  }
  const checked = await revoke({ 'iam.tokens.revoke': ok({ revoked: true }), 'iam.tokens.list': ok({ tokens: [] }) }).submit()
  assert.equal(checked.message, undefined)
  const still = await revoke({ 'iam.tokens.revoke': ok({ revoked: true }), 'iam.tokens.list': ok({ tokens: [TOKEN] }) }).submit()
  assert.ok(still.mismatch)
})

test('every listing rejects a reply without its list as a failed read that may be retried', async () => {
  for (const [type, key] of [['iam.users.list', 'users'], ['iam.roles.list', 'roles'], ['iam.tokens.list', 'tokens'], ['iam.audit.list', 'entries']]) {
    assert.deepEqual(await iam({ [type]: ok({ [key]: [] }) }).iamRead(type, {}, zh), { [key]: [] })
    for (const reply of [HTML, ok(undefined), ok({})]) {
      await assert.rejects(iam({ [type]: reply }).iamRead(type, {}, zh), error => statusFromError(error).kind === 'error', type)
    }
  }
})

test('no iamRequest call reads a listing past that check', () => {
  const files = readdirSync(src(''), { recursive: true }).filter(name => /\.tsx?$/u.test(name))
  assert.ok(files.length > 100)
  for (const name of files) assert.doesNotMatch(read(name), /iamRequest(?:<[^(]*>)?\(IAM_RPC\.\w+_LIST/u, name)
})

test('own account: a missing list is a failed read, an unanswered revoke is unknown', async () => {
  const realFetch = globalThis.fetch
  const api = load('utils/console-auth-api.ts', {
    './auth': { captureApiRequestContext: () => ({ apiBase: 'http://h', token: 't' }), isTokenPersistent: () => true, normalizeApiBase: String, notifyAuthRequired() {}, endRejectedSession: async () => {}, renewSession: request => request({ apiBase: 'http://h', token: 't' }) },
    './console-auth-model.mjs': authModel, './console-session.mjs': {}, './console-rpc': {},
  })
  try {
    globalThis.fetch = async () => HTML()
    const list = await api.listOwnTokens()
    assert.equal(list.ok, false)
    assert.match(authModel.authErrorMessage(list, zh, 'tokens'), /没有读到数据/)
    const revoked = await api.revokeOwnToken('t1')
    assert.equal(revoked.ok, false)
    assert.equal(tokenOutcome.tokenCreateUnknown(tokenOutcome.authFailureAsError(revoked)), true)
    // The password may or may not have changed: never 「密码已修改」, and no advice to simply retry.
    const password = await api.changeOwnPassword('old', 'new')
    assert.equal(password.ok, false)
    assert.match(authModel.authErrorMessage(password, zh, 'password'), /密码可能已经修改/)
    // So may a timeout, a lost connection or a proxy's 502 / 504; what the Host refused did not change it.
    for (const lost of [async () => new Response('x', { status: 504 }), async () => new Response('x', { status: 502 }), async () => { throw new TypeError('Failed to fetch') }]) {
      globalThis.fetch = lost
      assert.equal(tokenOutcome.tokenCreateUnknown(tokenOutcome.authFailureAsError(await api.changeOwnPassword('old', 'new'))), true)
    }
    globalThis.fetch = async () => new Response(JSON.stringify({ success: false, code: 'unauthorized', error: 'x' }), { status: 401 })
    assert.equal(tokenOutcome.tokenCreateUnknown(tokenOutcome.authFailureAsError(await api.changeOwnPassword('old', 'new'))), false)
    globalThis.fetch = async () => ok({ tokens: [] })()
    assert.deepEqual((await api.listOwnTokens()).data, [])
    globalThis.fetch = async () => ok({ revoked: true })()
    assert.equal((await api.revokeOwnToken('t1')).ok, true)
  } finally { globalThis.fetch = realFetch }
  assert.match(read('pages/account/index.tsx'), /if \(!result\.ok && tokenCreateUnknown\(authFailureAsError\(result\)\)\) \{\s*\/\/.*\s*return \{ status: 'unknown'/)
  assert.match(read('pages/account/index.tsx'), /if \(!result\.ok\) return \{ message: i18n\.t\('核对失败/)
  assert.match(read('pages/account/index.tsx'), /if \(tokenCreateUnknown\(authFailureAsError\(result\)\)\) \{\s*uncertain\.current = true\s*setError\(authErrorMessage\(invalidReplyResult/)
  assert.match(read('pages/account/index.tsx'), /if \(!me\.ok && me\.status !== 401\) throw/)
})
