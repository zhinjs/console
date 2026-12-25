import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as usageModel from '../console-ui/src/pages/token-usage-model.mjs'
import * as statusModel from '../console-ui/src/components/status-state-model.mjs'
import * as spendModel from '../console-ui/src/pages/token-usage-spend-model.mjs'

// 「客户花费」：zhinjs/zhin#1723 的 `plugin.root.ai-spend`。

const { formatMoney, spendCsv, spendLimitUse, spendRangeInput, spendRows, validateSpendReport } = spendModel
const totals = (cost, calls = 1, extra = {}) => ({ cost, tokens: 120, inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, images: 0, calls, estimatedCalls: 0, unpricedCalls: 0, ...extra })
const model = (cost, extra = {}) => ({ service: 'DeepSeek', model: 'flash', ...totals(cost, 1, extra) })
function report() {
  return {
    enabled: true, currency: 'CNY', timeZone: 'Asia/Shanghai', period: 'month',
    currentPeriod: { from: '2026-03-01', to: '2026-03-05' }, range: { from: '2026-03-01', to: '2026-03-05' },
    current: { cost: 12, tokens: 360, maxCost: 100 }, total: totals(12, 3),
    customers: [
      { id: 'tea', name: '=茶, "小满"', configured: true, ...totals(10), current: { cost: 10, tokens: 120, maxCost: 10 }, models: [model(10)] },
      { id: 'idle', name: '闲置', configured: true, ...totals(0, 0), current: { cost: 0, tokens: 0 }, models: [] },
    ],
    unassigned: { ...totals(2), models: [model(2)], sources: [{ source: 'icqq/a/group:1', ...totals(2) }] },
  }
}

test('the report is validated; a disabled one carries nothing else', () => {
  assert.deepEqual(validateSpendReport({ enabled: false }), { enabled: false })
  assert.equal(validateSpendReport(report()).customers.length, 2)
  assert.throws(() => validateSpendReport(null), /花费数据格式不对/)
  for (const breakIt of [r => delete r.unassigned, r => { r.total.cost = '12' }, r => { r.customers[0].models = null }, r => { r.range.to = 'today' }]) {
    const broken = report(); breakIt(broken)
    assert.throws(() => validateSpendReport(broken), /花费数据格式不对/)
  }
})

test('ranges are whole days counted back from the instance today', () => {
  assert.deepEqual(spendRangeInput('period', '2026-03-05'), {})
  assert.deepEqual(spendRangeInput('last-month', '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' })
  assert.deepEqual(spendRangeInput('last-month', '2026-01-02'), { from: '2025-12-01', to: '2025-12-31' })
  assert.deepEqual(spendRangeInput('7', '2026-03-05'), { from: '2026-02-27', to: '2026-03-05' })
})

test('money: small amounts are not shown as zero, an unknown currency keeps its name', () => {
  assert.equal(formatMoney(12.3, 'CNY'), '¥12.30')
  assert.equal(formatMoney(0, 'CNY'), '¥0.00')
  assert.equal(formatMoney(0.0042, 'CNY'), '¥0.0042')
  assert.equal(formatMoney(12.3, 'points'), '12.30 points')
})

test('limit use takes the tighter of the two limits', () => {
  assert.equal(spendLimitUse({ cost: 5, tokens: 5 }), null)
  assert.deepEqual(spendLimitUse({ cost: 1, tokens: 90, maxCost: 10, maxTokens: 100 }), { kind: 'tokens', used: 90, limit: 100, ratio: 0.9, tone: 'warning' })
  assert.equal(spendLimitUse({ cost: 10, tokens: 0, maxCost: 10 }).tone, 'danger')
  assert.equal(spendLimitUse({ cost: 7.9, tokens: 0, maxCost: 10 }).tone, 'primary')
})

test('CSV: one line per customer and model, quoted, formulas neutralised, unassigned last', () => {
  const lines = spendCsv(report()).replace('\uFEFF', '').trimEnd().split('\r\n')
  assert.equal(lines.length, 4)
  assert.ok(spendCsv(report()).startsWith('\uFEFF客户 ID,客户,'))
  assert.ok(lines[1].startsWith(`tea,"'=茶, ""小满""",2026-03-01,2026-03-05,DeepSeek,flash,10,CNY,1,100,20,`))
  assert.ok(lines[2].startsWith('idle,闲置,2026-03-01,2026-03-05,,,0,CNY,0,'))
  assert.ok(lines[3].startsWith(',未归属,'))
  const none = report(); none.unassigned = { ...totals(0, 0), models: [], sources: [] }
  assert.deepEqual(spendRows(none).map(row => row.key), ['customer:tea', 'customer:idle'])
})

const require = createRequire(import.meta.url)
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const source = await readFile(new URL('../console-ui/src/pages/token-usage-spend.tsx', import.meta.url), 'utf8')

/** Renders CustomerSpend with a tiny state / effect harness and the given RPC. */
function fixture(rpc) {
  const cells = []
  let cursor = 0, effects = []
  const calls = []
  // Only CustomerSpend runs in this harness; its children keep React's own hooks (server render).
  let harness = false
  const react = {
    ...React,
    useState(value) {
      if (!harness) return React.useState(value)
      const index = cursor++
      if (!(index in cells)) cells[index] = value
      return [cells[index], next => { cells[index] = typeof next === 'function' ? next(cells[index]) : next }]
    },
    useEffect(run, deps) {
      const index = cursor++
      if (!cells[index] || deps.some((dep, i) => dep !== cells[index].deps[i])) { const old = cells[index]; effects.push(() => { old?.stop?.(); cells[index].stop = run() }); cells[index] = { deps } }
    },
  }
  const plain = name => ({ children, onValueChange, onOpenChange, open, value }) => name === 'Sheet' && !open ? null
    : React.createElement(name.toLowerCase(), name === 'SelectField' ? { value } : null, children)
  const module = { exports: {} }
  const deps = {
    react, 'react/jsx-runtime': require('react/jsx-runtime'),
    '../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (message, values) => translate('zh-CN', message, values) }) },
    'lucide-react': new Proxy({}, { get: () => 'svg' }),
    '@zhin.js/ui': new Proxy({}, { get: (_, name) => name === 'useContainerAtLeast' ? () => true : plain(String(name)) }),
    '../components/StatusState': { StatusState: ({ kind, error, title, description, compact, onRetry }) => React.createElement('status-state', {
      kind: kind ?? statusModel.statusFromError(error).kind, detail: error.message, compact: String(Boolean(compact)), retry: String(Boolean(onRetry)), description,
    }, title) },
    '../components/status-state-model.mjs': statusModel,
    '../utils/plugin-rpc': { pluginRpc: (plugin, method, input) => { calls.push({ plugin, method, input }); return rpc(input, calls.length) } },
    './clipboard-copy.mjs': { copyText: async () => true },
    './token-usage-model.mjs': usageModel,
    './token-usage-spend-model.mjs': spendModel,
  }
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', code)(name => { assert.ok(name in deps, name); return deps[name] }, module, module.exports)
  const render = () => { cursor = 0; harness = true; const tree = module.exports.CustomerSpend({}); harness = false; const run = effects; effects = []; run.forEach(effect => effect()); return tree }
  const html = () => {
    const tree = render()
    return tree ? renderToStaticMarkup(tree) : ''
  }
  const find = (tree, match) => {
    if (Array.isArray(tree)) { for (const item of tree) { const hit = find(item, match); if (hit) return hit } return null }
    if (!tree?.props) return null
    return match(tree) ? tree : find(tree.props.children, match)
  }
  return {
    calls, html,
    async load() { render(); await new Promise(resolve => setImmediate(resolve)); return html() },
    setRange(value) { find(render(), node => node.props.onRange).props.onRange(value) },
  }
}
const failure = status => Object.assign(new Error(`HTTP ${status}`), { status })

test('page section: customers, total and the limit state', async () => {
  const f = fixture(async () => report())
  assert.equal(f.html(), '', 'nothing before the first answer')
  const html = await f.load()
  assert.deepEqual(f.calls[0], { plugin: 'root', method: 'ai-spend', input: {} })
  for (const text of ['小满', '闲置', '未归属', '合计', '¥10.00 / ¥10.00', '已到上限', '已用 ¥0.00，未设上限']) assert.ok(html.includes(text), text)
})

test('page section: changing the range asks for days; a failure then is shown, the numbers stay', async () => {
  const f = fixture(async (_, n) => { if (n > 1) throw failure(400); return report() })
  await f.load()
  f.setRange('last-month')
  const html = await f.load()
  assert.deepEqual(f.calls[1].input, { from: '2026-02-01', to: '2026-02-28' })
  assert.match(html, /<status-state kind="error" detail="HTTP 400" compact="true" retry="true">客户花费读取失败<\/status-state>/)
  assert.match(html, /未归属/)
})

test('page section: a new day on the instance refetches the chosen range', async () => {
  let today = '2025-12-31'
  const f = fixture(async input => ({ ...report(), currentPeriod: { from: `${today.slice(0, 7)}-01`, to: today }, range: input.from ? input : report().range }))
  await f.load()
  today = '2026-01-01'
  f.setRange('last-month')
  await f.load(); await f.load()
  assert.deepEqual(f.calls.map(call => call.input), [{}, { from: '2025-11-01', to: '2025-11-30' }, { from: '2025-12-01', to: '2025-12-31' }])
})

test('page section: a long customer list is cut, 未归属 and 合计 stay', async () => {
  const many = report()
  many.customers = Array.from({ length: 30 }, (_, i) => ({ ...many.customers[1], id: `c${i}`, name: `客户${i}号` }))
  const html = await fixture(async () => many).load()
  assert.ok(html.includes('客户7号') && !html.includes('客户8号'))
  for (const text of ['未归属', '合计', '显示全部 30 个客户']) assert.ok(html.includes(text), text)
})

test('page section: one line without ai.budget, nothing on an older Host or without permission, an error otherwise', async () => {
  assert.match(await fixture(async () => ({ enabled: false })).load(), /ai\.budget/)
  for (const status of [400, 403, 404, 503]) assert.equal(await fixture(async () => { throw failure(status) }).load(), '', String(status))
  // The Host's text goes to 技术详情 (StatusState), never into the sentence people read.
  const failed = error => fixture(async () => { throw error }).load()
  assert.equal(await failed(failure(500)), '<status-state kind="error" detail="HTTP 500" compact="false" retry="true">客户花费读取失败</status-state>')
  assert.match(await failed(new TypeError('Failed to fetch')), /kind="disconnected".*恢复后请重试/)
  assert.match(await fixture(async () => ({})).load(), /kind="error".* description="实例返回的花费数据格式不对/, 'our own advice stays visible')
  // A read that timed out is not 「结果未知，不要直接重试」: reading again is safe.
  assert.match(await failed(Object.assign(new Error('request timed out'), { status: 504 })), /kind="error"/)
})
