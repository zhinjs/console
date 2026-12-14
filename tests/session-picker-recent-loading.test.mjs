import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as recentModel from '../console-ui/src/pages/agent-session-recent.mjs'
import * as sessionLabel from '../console-ui/src/utils/session-label.mjs'
import * as personalModel from '../console-ui/src/pages/personal-session-model.mjs'
import * as protocol from '@zhin.js/console-protocol'
import { SLOW_LOADING_MS } from '../console-ui/src/components/status-state-model.mjs'

// #64 `session-picker-recent-loading-false-empty`: while the 「最近会话」 read had not answered, the
// 聊天记录 picker already said 「还没有最近对话」 — and kept saying it while the read hung, with no
// 「仍在加载」. Only a read that answered with an empty list may show the empty state.
const require = createRequire(import.meta.url)
const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const transpile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
const load = (source, mocks) => {
  const module = { exports: {} }
  new Function('require', 'exports', 'module', transpile(source))(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), module.exports, module)
  return module.exports
}

test('the recent list is pending only while a read for this connection has not answered', () => {
  const { recentSessionsPending } = recentModel
  assert.equal(recentSessionsPending({ scopeActive: true, personal: false, settled: false }), true)
  assert.equal(recentSessionsPending({ scopeActive: true, personal: false, settled: true }), false, 'answered, even with no rows or a failure')
  assert.equal(recentSessionsPending({ scopeActive: true, personal: true, settled: false }), false, 'a personal session does not read the list')
  assert.equal(recentSessionsPending({ scopeActive: false, personal: false, settled: false }), false, 'no connection: nothing is being read')
})

test('the picker shows the empty state only once the list has answered empty', () => {
  const { sessionPickerSections } = recentModel
  assert.deepEqual(sessionPickerSections(0, true), { list: false, loading: true, empty: false })
  assert.deepEqual(sessionPickerSections(0, false), { list: false, loading: false, empty: true })
  assert.deepEqual(sessionPickerSections(3, true), { list: true, loading: true, empty: false }, 'this browser’s history stays usable while the list loads')
  assert.deepEqual(sessionPickerSections(3, false), { list: true, loading: false, empty: false })
  // A failed or unavailable read is no evidence that there are no conversations.
  assert.deepEqual(sessionPickerSections(0, false, true), { list: false, loading: false, empty: false })
  assert.deepEqual(sessionPickerSections(2, false, true), { list: true, loading: false, empty: false })
})

const agentSession = load(read('utils/agent-session.ts'), {
  '../pages/personal-session-model.mjs': personalModel, './session-label.mjs': sessionLabel, '@zhin.js/console-protocol': protocol,
})
const loadingStates = []
const Picker = load(read('components/AgentSessionPicker.tsx'), {
  '../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (key, values) => translate('zh-CN', key, values) }) },
  'react-router-dom': { Link: ({ to, children }) => React.createElement('a', { href: to }, children), useNavigate: () => () => {}, useLocation: () => ({ pathname: '/agent/sessions' }) },
  '@zhin.js/console-ui': {
    Button: ({ asChild, children, ...props }) => asChild ? children : React.createElement('button', props, children), Input: props => React.createElement('input', props), cn: (...names) => names.filter(Boolean).join(' '),
    // The 浏览渠道会话 dialog stays closed in these renders.
    Dialog: () => null, DialogClose: () => null, DialogContent: () => null, DialogDescription: () => null, DialogFooter: () => null, DialogHeader: () => null, DialogTitle: () => null,
  },
  '../contracts/zhin-console': { ENDPOINT_RPC: {} },
  '../utils/console-rpc': { requestConsole: async () => ({}) },
  '../utils/agent-session': agentSession,
  '../pages/agent-session-recent.mjs': recentModel,
  '../utils/session-label.mjs': sessionLabel,
  './StatusState': { StatusState: props => { loadingStates.push(props); return React.createElement('div', { 'data-status-kind': props.kind }, props.title) } },
}).AgentSessionPicker
const render = props => renderToStaticMarkup(React.createElement(Picker, { value: '', history: [], onChange() {}, onLoad() {}, ...props }))

test('a pending read shows 正在读取最近会话…, not 还没有最近对话', () => {
  loadingStates.length = 0
  const startedAt = Date.now() - SLOW_LOADING_MS - 16_000
  const markup = render({ recent: null, recentLoadingSince: startedAt })
  assert.doesNotMatch(markup, /还没有最近对话/)
  assert.match(markup, /data-status-kind="loading"/)
  assert.match(markup, /正在读取最近会话…/)
  // The shared loading state turns into 「仍在加载… 已经等了 N 秒」 counted from when the read began.
  assert.equal(loadingStates.at(-1).since, startedAt)
})

test('an answered empty list shows the empty state; history stays listed while the list loads', () => {
  const empty = render({ recent: [], recentLoadingSince: null })
  assert.match(empty, /还没有最近对话/)
  assert.doesNotMatch(empty, /正在读取最近会话/)
  const withHistory = render({ recent: null, recentLoadingSince: Date.now(), history: ['icqq:bot:private:10001'] })
  assert.match(withHistory, /console-session-candidate/)
  assert.match(withHistory, /正在读取最近会话…/)
  assert.doesNotMatch(withHistory, /还没有最近对话/)
  const failed = render({ recent: [], recentLoadingSince: null, recentUnread: true })
  assert.doesNotMatch(failed, /还没有最近对话/, 'the page already says the list could not be read')
  assert.doesNotMatch(failed, /正在读取最近会话/)
})

test('the 聊天记录 page tells the picker when the recent read started and whether it is still pending', () => {
  const page = read('pages/agent-sessions.tsx')
  assert.match(page, /recentSessionsPending\(\{ scopeActive: isInboxCacheScopeActive\(scope\), personal, settled: recentCurrent !== null \}\)/)
  assert.match(page, /recentLoadingSince=\{recentPending \? recentStartedAt : null\}/)
  assert.match(page, /recentUnread=\{recentFailed \|\| recentAgentOff\}/)
  // The start time is taken in the render that switches connection or personal mode, never left
  // over from the previous read until an effect runs (which would flash 「仍在加载… 已经等了 N 秒」).
  assert.match(page, /if \(recentStart\.key !== recentReadKey\) setRecentStart\(\{ key: recentReadKey, at: Date\.now\(\) \}\)/)
  assert.doesNotMatch(page, /setRecentStartedAt/)
})

test('the new copy has an English entry', () => {
  assert.equal(translate('en', '正在读取最近会话…'), 'Reading recent sessions…')
})
