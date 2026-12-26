import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as botReplayModel from '../console-ui/src/pages/bot-replay-model.mjs'
import * as traceModel from '../console-ui/src/pages/conversation-trace-model.mjs'
import * as decisionsModel from '../console-ui/src/pages/endpoint-detail/conversation-decisions-model.mjs'
import * as messageDiagModel from '../console-ui/src/pages/endpoint-detail/message-diagnostics.mjs'

const require = createRequire(import.meta.url)
const read = (path) => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const iconProxy = new Proxy({}, { get: (_target, key) => (props) => createElement('span', { ...props, 'data-icon': String(key) }) })
const cn = (...values) => values.filter(Boolean).join(' ')

function compileTsx(code, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText
  const localRequire = (specifier) => (Object.hasOwn(mocks, specifier) ? mocks[specifier] : require(specifier))
  new Function('require', 'module', 'exports', output)(localRequire, module, module.exports)
  return module.exports
}

const makeRow = (overrides = {}) => ({
  id: 'dec-1',
  ts: Date.UTC(2026, 11, 26, 10, 5, 0),
  turn_id: 'turn-dec-1',
  instance_id: 'inst-1',
  platform: 'icqq',
  scene_id: 'group:123456',
  user_id: 'u-1',
  kind: 'ambient_decision',
  outcome: 'skip',
  reason_code: 'ambient_not_engaged',
  reason_detail: null,
  payload: {},
  actor: 'agent',
  actor_id: null,
  ...overrides,
})

test('buildConversationDecisionsQuery targets platform + channelType:id with limit 30', () => {
  assert.deepEqual(
    decisionsModel.buildConversationDecisionsQuery('icqq', { channelType: 'group', id: '123456' }),
    { platform: 'icqq', sceneId: 'group:123456', limit: 30 },
  )
})

test('describeDecisionSummary surfaces ambient confidence, cooldown, observe-only, and speak-gate reasons', () => {
  const ambientRow = makeRow({
    payload: {
      confidence: 0.24,
      threshold: 0.5,
      judge: 'claude-haiku-5.5',
      judgeKind: 'decision',
      judgeUsage: { inputTokens: 80, outputTokens: 20 },
    },
  })
  const foldedSkip = makeRow({
    id: 'dec-2',
    kind: 'model_skip',
    outcome: 'skip',
    reason_code: 'ambient_not_engaged',
    payload: { parent: 'ambient_decision' },
  })
  const [entry] = botReplayModel.foldReplayRows([ambientRow, foldedSkip])
  const zh = decisionsModel.describeDecisionSummary(entry, 'zh-CN')
  assert.equal(zh.headline, '未插话 · 置信度 0.24')
  assert.deepEqual(zh.tags, ['发言门槛拦截'])
  assert.deepEqual(zh.foldedLabels, ['没有调用模型'])
  assert.ok(zh.facts.some((fact) => fact.includes('claude-haiku-5.5')))

  const en = decisionsModel.describeDecisionSummary(entry, 'en')
  assert.equal(en.headline, 'Skipped · confidence 0.24')
  assert.deepEqual(en.tags, ['Speak gate blocked'])

  const shadowRow = makeRow({ payload: { shadow: true } })
  const shadow = decisionsModel.describeDecisionSummary({ row: shadowRow, folded: [] }, 'zh-CN')
  assert.equal(shadow.headline, '仅观察模式')
  assert.ok(shadow.tags.includes('仅观察模式'))

  const cooldownRow = makeRow({ reason_code: 'scene_event_rate_limited', payload: { cooldown: true } })
  const cooldown = decisionsModel.describeDecisionSummary({ row: cooldownRow, folded: [] }, 'zh-CN')
  assert.equal(cooldown.headline, '冷却中')
  assert.ok(cooldown.tags.includes('冷却中'))

  const speakGateRow = makeRow({
    kind: 'speak_gate',
    outcome: 'deny',
    reason_code: 'cannot_speak_muted_all',
  })
  const speakGate = decisionsModel.describeDecisionSummary({ row: speakGateRow, folded: [] }, 'zh-CN')
  assert.equal(speakGate.headline, '发言门槛拦截 · 全员禁言中')
  assert.ok(speakGate.tags.includes('发言门槛拦截'))
})

test('mergeTimelineItems sorts AI turns and decision entries newest first', () => {
  const turns = [{ turn_id: 't1', started_at: 200 }]
  const entries = [
    { row: makeRow({ id: 'd1', ts: 300 }), folded: [] },
    { row: makeRow({ id: 'd2', ts: 100 }), folded: [] },
  ]
  const merged = decisionsModel.mergeTimelineItems(turns, entries)
  assert.deepEqual(merged.map((item) => item.key), ['decision:d1', 'turn:t1', 'decision:d2'])
})

test('ConversationAiTraceDrawer renders filter tabs and ConversationDecisionsList renders ambient decisions', async () => {
  const drawerSrc = await read('pages/endpoint-detail/ConversationAiTraceDrawer.tsx')
  const i18nStub = { locale: 'zh-CN', t: (msg, vals) => translate('zh-CN', msg, vals) }
  const { ConversationAiTraceDrawer, ConversationDecisionsList } = compileTsx(drawerSrc, {
    'react-router-dom': { Link: ({ to, children, ...rest }) => createElement('a', { href: to, ...rest }, children) },
    'lucide-react': iconProxy,
    '@zhin.js/ui': {
      Badge: ({ children, ...rest }) => createElement('span', { 'data-badge': 'true', ...rest }, children),
      Button: ({ asChild, children, ...rest }) => (asChild ? children : createElement('button', rest, children)),
      cn,
      ErrorAlert: ({ error: err }) => createElement('div', { role: 'alert' }, err),
    },
    '../../components/SlideOverDrawer': {
      SlideOverDrawer: ({ open, children }) => (open ? createElement('aside', null, children) : null),
    },
    '../../components/StatusState': {
      StatusState: ({ kind, title, permissions }) =>
        createElement('div', { 'data-status': kind, 'data-permissions': permissions?.join(',') }, title),
    },
    '../../i18n': { useI18n: () => i18nStub },
    '../../hooks/useDeveloperMode': { useDeveloperMode: () => [false, () => {}] },
    '../../hooks/use-console-access': { useConsoleAccess: () => ({ permissions: ['decisions:read'] }) },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../../utils/agent-session': {
      buildSessionKey: (platform, endpointId, scope, sceneId) => `${platform}:${endpointId}:${scope}:${sceneId}`,
      agentSessionsPath: (key) => `/agent/sessions?sessionKey=${encodeURIComponent(key)}`,
    },
    '../../utils/auth': { apiFetch: async () => ({ ok: true, json: async () => ({}) }) },
    '../../utils/plugin-rpc': { pluginRpc: async () => ({ persistent: true, items: [], nextBefore: null }) },
    '../../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
    '../../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-live' },
    '../ConversationTrace': { ConversationTrace: () => createElement('div', null, 'trace') },
    '../useConversationTraces': {
      useConversationTraces: () => ({ turns: [], loading: false, error: null, errorKind: null, revision: 1, refresh: () => {} }),
    },
    '../bot-replay-model.mjs': botReplayModel,
    '../conversation-trace-model.mjs': traceModel,
    './conversation-decisions-model.mjs': decisionsModel,
    './message-diagnostics.mjs': messageDiagModel,
    '../conversation-trace.css': {},
  })

  const drawerHtml = renderToStaticMarkup(
    createElement(ConversationAiTraceDrawer, {
      open: true,
      onOpenChange: () => {},
      adapter: 'icqq',
      endpointId: '8596238',
      endpoint: { id: 'root/icqq\u0000adapter\u00008596238', adapter: 'icqq' },
      selection: { type: 'channel', channelType: 'group', id: '123456', name: '测试群' },
      conversationName: '测试群',
    }),
  )
  assert.match(drawerHtml, /role="tablist"/)
  assert.match(drawerHtml, /全部/)
  assert.match(drawerHtml, /AI 回复/)
  assert.match(drawerHtml, /判定与未回复/)

  const entries = botReplayModel.foldReplayRows([
    makeRow({ payload: { confidence: 0.18, judge: 'haiku', judgeKind: 'decision' } }),
    makeRow({ id: 'dec-2', kind: 'model_skip', payload: { parent: 'ambient_decision' } }),
  ])
  const listHtml = renderToStaticMarkup(
    createElement(ConversationDecisionsList, {
      entries,
      loading: false,
      error: null,
      denied: false,
      refresh: () => {},
    }),
  )
  assert.match(listHtml, /未插话 · 置信度 0\.18/)
  assert.match(listHtml, /随后：没有调用模型/)
  assert.match(listHtml, /判断：haiku（决策模型）/)

  const forbiddenHtml = renderToStaticMarkup(
    createElement(ConversationDecisionsList, {
      entries: [],
      loading: false,
      error: null,
      denied: true,
      refresh: () => {},
    }),
  )
  assert.match(forbiddenHtml, /data-status="forbidden"/)
  assert.match(forbiddenHtml, /data-permissions="decisions:read"/)
})

test('MessageDiagnostics wires AI trace jump link for agent-routed records', async () => {
  const src = await read('pages/endpoint-detail/MessageDiagnostics.tsx')
  const indexSrc = await read('pages/endpoint-detail/index.tsx')
  assert.match(src, /record\.route === 'agent' && openAiTrace/)
  assert.match(src, /查看 AI 执行记录与判定/)
  assert.match(indexSrc, /<MessageDiagnosticsProvider onOpenAiTrace=\{\(\) => setAiTraceOpen\(true\)\}>/)
})
