import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as live from '../console-ui/src/components/PluginConfigForm/config-live-status.mjs'
import { configurationSaveSummary } from '../console-ui/src/components/PluginConfigForm/config-evidence-model.mjs'
import { describeSaveResult as ambientSaved } from '../console-ui/src/pages/ambient-engagement-model.mjs'

const require = createRequire(import.meta.url)
const application = (statuses = ['applied']) => ({ operationId: 'config:1', sourceRevision: 'file-r2', saved: true,
  generation: 3, applicationRevision: 2, groups: statuses.map((status, index) => ({ id: `group-${index}`,
    paths: [[index ? 'http' : 'ai', 'model']], effect: index ? 'restart-process' : 'in-place', status, dependsOn: [] })) })
const result = statuses => ({ success: true, revision: 'file-r2', application: application(statuses) })

test('purpose-page receipts yield only to a successful read started after receipt arrival', () => {
  const receipt = { value: result(['applied']), observedReadEpoch: 3 }
  assert.strictEqual(live.configurationReceiptForRead({ readEpoch: 1 }, receipt), receipt.value, 'a failed refresh keeps previous read and save evidence')
  assert.strictEqual(live.configurationReceiptForRead({ readEpoch: 3 }, receipt), receipt.value, 'a read already in flight at receipt arrival is not newer proof')
  assert.equal(live.configurationReceiptForRead({ readEpoch: 4 }, receipt), null, 'later read replaces receipt even with the same file revision')
  assert.equal(live.configurationReceiptForRead({ readEpoch: 4 }, null), null)
})

test('only exact current application evidence confirms saved changes, including mixed outcomes', () => {
  for (const [statuses, kind] of [[['applied'], 'applied'], [['applied', 'restart-pending'], 'partial'],
    [['restart-pending'], 'pending'], [['blocked'], 'pending'], [['applied', 'failed'], 'failed'],
    [['applied', 'unknown'], 'unknown'], [['applied', 'superseded'], 'stale']]) {
    assert.equal(live.configurationRuntimeStatus(result(statuses), 'file-r2').kind, kind)
  }
  assert.equal(live.configurationRuntimeStatus(result(), 'newer-file').kind, 'stale')
  assert.equal(live.configurationRuntimeStatus({ ...result(), applicationError: 'unconfirmed' }, 'file-r2').kind, 'unknown')
  assert.equal(live.configurationRuntimeStatus({ ...result(), applicationError: 'superseded' }, 'file-r2').kind, 'stale')
  assert.equal(live.configurationRuntimeStatus({ ...result(), applicationError: 'invalid' }, 'file-r2').kind, 'failed')
  assert.equal(live.configurationRuntimeStatus({}, 'file-r2').kind, 'unsupported')
  assert.equal(live.configurationRuntimeStatus(result([]), 'file-r2').kind, 'applied')
  assert.equal(live.configurationRuntimeStatus({ application: { ...application([]), saved: false } }, 'file-r2').kind, 'unknown')
  assert.equal(live.configurationRuntimeStatus({ application: { ...application([]), generation: 0 } }, 'file-r2').kind, 'unknown')
})

test('malformed application metadata is unconfirmed and does not become a save failure or an active badge', () => {
  const malformed = [null, {}, { ...application(), generation: -1 }, { ...application(), groups: [{}] },
    { ...application(), groups: [{ ...application().groups[0], status: 'success' }] },
    { ...application(), groups: [application().groups[0], application().groups[0]] }]
  for (const value of malformed) {
    const receipt = { success: true, revision: 'file-r2', application: value }
    assert.equal(live.configurationRuntimeStatus(receipt, 'file-r2').kind, 'unknown')
    assert.match(configurationSaveSummary(receipt), /配置已保存/)
    assert.doesNotMatch(configurationSaveSummary(receipt), /配置变更已生效/)
  }
  assert.match(configurationSaveSummary({ success: true, revision: 'r1', restartRequired: false }), /另行核对/)
})

test('file-backed ambient save summaries use runtime evidence without claiming business verification', () => {
  for (const describe of [ambientSaved]) {
    const mixed = describe({ status: 'saved', ...result(['applied', 'restart-pending']), restartRequired: true })
    assert.equal(mixed.kind, 'saved'); assert.equal(mixed.applicationKind, 'partial'); assert.match(mixed.text, /部分配置已生效/)
    const unknown = describe({ status: 'saved', ...result(), applicationError: 'unconfirmed' })
    assert.equal(unknown.kind, 'saved'); assert.equal(unknown.applicationKind, 'unknown'); assert.match(unknown.text, /未确认/)
    const invalid = describe({ status: 'saved', ...result(), applicationError: 'invalid' })
    assert.equal(invalid.kind, 'saved'); assert.equal(invalid.applicationKind, 'failed'); assert.match(invalid.text, /校验失败/)
    assert.doesNotMatch(invalid.text, /保存失败/)
  }
})

const source = await readFile(new URL('../console-ui/src/components/PluginConfigForm/ConfigurationLiveStatus.tsx', import.meta.url), 'utf8')
function component(locale = 'zh-CN') {
  const module = { exports: {} }
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const mocks = { '../../i18n': { useI18n: () => ({ locale, t: (key, values) => translate(locale, key, values) }) },
    '@zhin.js/console-ui': { Badge: 'span', Button: 'button' }, './config-live-status.mjs': live }
  new Function('require', 'exports', 'module', code)(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), module.exports, module)
  return module.exports.ConfigurationLiveStatus
}

test('the actual status component displays mixed group paths/effects and neutralizes old-version success', () => {
  const Component = component()
  const markup = renderToStaticMarkup(React.createElement(Component, { result: result(['applied', 'restart-pending']), revision: 'file-r2' }))
  assert.match(markup, /运行生效状态/); assert.match(markup, /部分配置已生效/); assert.match(markup, /待重启/)
  assert.match(markup, /\/ai\/model/); assert.match(markup, /\/http\/model/); assert.match(markup, /原地更新/); assert.match(markup, /进程重启/)
  const stale = renderToStaticMarkup(React.createElement(Component, { result: result(), revision: 'other-file' }))
  assert.match(stale, /其他文件版本/); assert.doesNotMatch(stale, /variant="success"/)
  assert.match(renderToStaticMarkup(React.createElement(Component, { result: {}, revision: 'old-host' })), /Host 未提供/)
})

test('the actual component localizes metadata and only refreshes on explicit user action', () => {
  let reads = 0
  const Component = component('en')
  const element = Component({ result: result(['applied', 'unknown']), revision: 'file-r2', onRefresh: () => reads++ })
  assert.equal(reads, 0)
  const walk = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(walk)] : []
  walk(element).find(node => node.type === 'button').props.onClick()
  assert.equal(reads, 1)
  const markup = renderToStaticMarkup(element)
  assert.match(markup, /Runtime application status/); assert.match(markup, /unconfirmed/)
  assert.doesNotMatch(markup, /运行生效|原地更新|结果未确认/)
})

for (const page of ['ambient-engagement']) test(`${page} rejects old-connection saves and ignores late receipts after a Host switch`, async () => {
  const text = await readFile(new URL(`../console-ui/src/pages/${page}.tsx`, import.meta.url), 'utf8')
  const body = /const save = async \(\) => \{([\s\S]*?)\n  \}/.exec(text)?.[1]
  assert.ok(body)
  let active = false, resolve, requests = 0, receipts = 0, feedback = 0, reloads = 0
  const context = { scope: 'connection-a', isInboxCacheScopeActive: () => active,
    requestConsole: () => { requests++; return new Promise(done => { resolve = done }) },
    setSaving() {}, setFeedback() { feedback++ }, setReceipt() { receipts++ }, setServerProblems() {},
    initial: { revision: 'r1', settings: {} }, draft: {}, modes: {},
    buildAmbientPatches: () => [], describeSaveResult: ambientSaved,
    // ADR 0066: no judge mode change in this save (an older instance or the same mode).
    problems: [], canWrite: true, modePlan: { writeYmlMode: true, judgeMode: null, blocked: null }, judge: { state: 'legacy' }, modeName: String,
    writeAmbientJudgeMode: async () => assert.fail('no judge write'), readAmbientJudgeMode: async () => assert.fail('no judge read'), setJudgeWarnings() {}, setJudgeNote() {},
    InferenceRequestError: Error, inferenceError: String, planWarningText: String, apiFetch: async () => assert.fail('no fetch'),
    onReload: async () => { reloads++; return null }, i18n: { locale: 'zh-CN', t: value => value } }
  const executable = ts.transpileModule(`function build(context){const {${Object.keys(context).join(',')}}=context; return async()=>{${body}}}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const save = new Function(`${executable}; return build`)()(context)
  await save(); assert.equal(requests, 0)
  active = true
  const pending = save(); assert.equal(requests, 1)
  const before = feedback
  active = false; resolve({ status: 'saved', ...result() }); await pending
  assert.equal(receipts, 0); assert.equal(feedback, before); assert.equal(reloads, 0)
})

// zhinjs/zhin#1250 apply-status-redundant-sentences: 「运维 → 配置文件」 and 「功能 → 群聊插话」 share this
// component. A saved file the instance fully applies is one sentence, not three that say the same thing;
// a mismatch keeps its explanation (which file the evidence belongs to, which items differ).
const REDUNDANT = [/此文件版本与当前运行配置一致/, /以下是已保存版本的生效结果/, /结果对应当前保存的配置文件/, /此文件版本的配置变更已生效/]
const visible = markup => markup.split('<details')[0].replace(/<[^>]+>/g, '\n').split('\n').map(line => line.trim()).filter(Boolean)
test('an applied saved file says one sentence: 「已保存的配置都已生效。」 (zh and en)', () => {
  for (const applied of [result([]), result(['applied']), result(['applied', 'applied'])]) {
    const zh = renderToStaticMarkup(React.createElement(component(), { result: applied, revision: 'file-r2' }))
    const sentences = visible(zh).filter(line => /[。.]$/.test(line))
    assert.deepEqual(sentences, ['已保存的配置都已生效。'])
    for (const pattern of REDUNDANT) assert.doesNotMatch(zh, pattern)
    const en = renderToStaticMarkup(React.createElement(component('en'), { result: applied, revision: 'file-r2' }))
    assert.deepEqual(visible(en).filter(line => /[。.]$/.test(line)), ['All saved configuration is in effect.'])
    assert.doesNotMatch(en.split('<details')[0], /[一-鿿]/)
  }
  assert.equal(live.configurationRuntimeStatus(result([]), 'file-r2').summary, '已保存的配置都已生效。')
  assert.equal(live.configurationRuntimeStatus(result(['applied']), 'file-r2', 'en').summary, 'All saved configuration is in effect.')
  assert.equal(configurationSaveSummary(result(['applied'])), '配置已保存。 已保存的配置都已生效。')
})

test('a mismatch still says where it differs, without the redundant lead-in sentences', () => {
  const partial = renderToStaticMarkup(React.createElement(component(), { result: result(['applied', 'restart-pending']), revision: 'file-r2' }))
  assert.match(partial, /部分配置已生效；其余待重启或等待依赖。/)
  assert.match(partial, /待重启/); assert.match(partial, /HTTP 服务 › model/)
  for (const pattern of REDUNDANT) assert.doesNotMatch(partial, pattern)
  const stale = renderToStaticMarkup(React.createElement(component(), { result: result(['applied']), revision: 'file-r3' }))
  assert.match(stale, /运行证据属于其他文件版本，当前版本尚未确认生效。/)
  assert.match(stale, /结果来自较早保存的配置文件，不代表当前文件。/)
  assert.doesNotMatch(stale, /已保存的配置都已生效/)
  const staleEn = renderToStaticMarkup(React.createElement(component('en'), { result: result(['applied']), revision: 'file-r3' }))
  assert.doesNotMatch(staleEn.split('<details')[0], /[一-鿿]/)
})
