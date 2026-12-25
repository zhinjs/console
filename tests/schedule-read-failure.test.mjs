// 「定时任务」 (/schedules) and 运维 → 任务 showed a failed list read as the raw English error in a red box:
// no reason, no next step. Both now classify the thrown error through StatusState.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { isLocaleImport, localeModule } from './locale-fixture.mjs'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as statusModel from '../console-ui/src/components/status-state-model.mjs'
import { requestWithCapture, capturingFetch } from '../console-ui/src/utils/rpc-reply-capture.mjs'

const require = createRequire(import.meta.url)
const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
function compile(path, mocks) {
  const module = { exports: {} }
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const resolve = name => isLocaleImport(name) ? localeModule : Object.hasOwn(mocks, name) ? mocks[name] : require(name)
  new Function('require', 'exports', 'module', code)(resolve, module.exports, module)
  return module.exports
}
const { StatusState } = compile('components/StatusState.tsx', {
  './status-state-model.mjs': statusModel, './status-surfaces.css': {}, '../console-routes.mjs': { CONSOLE_PATHS: {} },
  '@zhin.js/ui': { Button: 'button', EmptyState: 'empty-state', cn: (...values) => values.filter(Boolean).join(' ') },
  'react-router-dom': { Link: 'a' }, 'lucide-react': new Proxy({}, { get: () => 'i' }),
})
const { ScheduleReadFailure } = compile('pages/ScheduleReadFailure.tsx', { '../components/StatusState': { StatusState }, '../components/status-state-model.mjs': statusModel })

const elements = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(elements)] : []
const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''
function render(error) {
  let retries = 0, tree = ScheduleReadFailure({ error, onRetry: () => { retries++ } })
  while (typeof tree.type === 'function') tree = tree.type(tree.props)
  return {
    kind: tree.props['data-status-kind'], text: text(tree),
    detail: text(elements(tree).find(node => node.type === 'pre')),
    retry: elements(tree).find(node => node.type === 'button' && text(node) === '重试'),
    get retries() { return retries },
  }
}
const URL_RPC = 'https://host/api/console/request'
/** The error the page catches: the SDK's own error, enriched from the reply the way `requestConsole` does. */
async function failed(sdkError, reply) {
  const send = capturingFetch(async () => reply)
  try { await requestWithCapture(async () => { await send(URL_RPC); throw sdkError }) } catch (error) { return error }
  assert.fail('expected a rejection')
}
const sdk = (message, code, originalError) => Object.assign(new Error(message), { code, originalError })
const NO_ANSWER = '没有收到 Host 的有效答复。请确认网络正常、Host 正在运行，然后重试。'

test('a Host 500 is 读取失败 with a next step; the Host text is only in 技术详情', async () => {
  const view = render(await failed(sdk('boom: ENOENT jobs.json', 'SERVER_ERROR'), new Response(JSON.stringify({ success: false, error: 'boom: ENOENT jobs.json' }), { status: 500 })))
  assert.equal(view.kind, 'error')
  assert.match(view.text, /^读取失败请求没有成功。请检查错误详情后重试。/u)
  assert.equal(view.detail, 'boom: ENOENT jobs.json')
  view.retry.props.onClick(); assert.equal(view.retries, 1)
})

test('a read without a usable answer can be retried: no 结果未知, no 「不要直接重试」, no promise to re-read by itself', async () => {
  const cases = [
    ['error', sdk('REST request failed', 'MESSAGE_ERROR', Object.assign(new Error('timeout'), { name: 'TimeoutError' }))],
    ['error', await failed(sdk('REST request failed', 'MESSAGE_ERROR', new SyntaxError('Unexpected token <')), new Response('<html>', { status: 502 }))],
    ['disconnected', sdk('REST request failed', 'MESSAGE_ERROR', new TypeError('Failed to fetch'))],
  ]
  for (const [kind, error] of cases) {
    const view = render(error)
    assert.equal(view.kind, kind)
    assert.ok(view.text.includes(NO_ANSWER), view.text)
    assert.doesNotMatch(view.text, /结果未知|不要直接重试|自动重新读取/u)
    assert.equal(view.detail, 'REST request failed')
    view.retry.props.onClick(); assert.equal(view.retries, 1)
  }
  assert.doesNotMatch(translate('en', NO_ANSWER), /[一-鿿]/u)
})

test('failures the Host names keep their own state: 无权限 lists the permission, 实例不可用 can be retried', async () => {
  const denied = render(await failed(sdk('Forbidden', 'SERVER_ERROR'), new Response(JSON.stringify({ error: 'Forbidden', code: 'forbidden' }), { status: 403 })))
  assert.equal(denied.kind, 'forbidden'); assert.ok(denied.text.includes('ops.schedule.read')); assert.equal(denied.retry, undefined)
  const down = render(await failed(sdk('The Zhin instance is not running', 'SERVER_ERROR'), new Response(JSON.stringify({ error: 'The Zhin instance is not running', code: 'instance_unavailable' }), { status: 503 })))
  assert.equal(down.kind, 'instance-unavailable'); assert.ok(down.retry)
})

test('both schedule lists keep the thrown error and render it through ScheduleReadFailure', () => {
  for (const page of ['pages/schedules.tsx', 'pages/cron.tsx']) {
    const source = read(page)
    assert.match(source, /catch \(err\) \{\s*if \(current\(\)\) setError\(err\)/u, page)
    assert.match(source, /<ScheduleReadFailure error=\{error\} onRetry=\{\(\) => \{ setError\(null\); setLoading\(true\); void fetchCrons\(\) \}\} \/>/u, page)
    assert.doesNotMatch(source, /<AlertDescription>\{error\}<\/AlertDescription>/u, page)
  }
})
