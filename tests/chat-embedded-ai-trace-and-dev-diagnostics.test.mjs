import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as chatModel from '../console-ui/src/pages/endpoint-detail/chat-workspace-model.mjs'
import * as referenceModel from '../console-ui/src/pages/endpoint-detail/message-reference-model.mjs'
import * as renderingDiagModel from '../console-ui/src/pages/endpoint-detail/rendering-diagnostics.mjs'
import * as messageDiagModel from '../console-ui/src/pages/endpoint-detail/message-diagnostics.mjs'
import * as traceModel from '../console-ui/src/pages/conversation-trace-model.mjs'
import * as reactionsModel from '../console-ui/src/pages/endpoint-detail/message-reactions-model.mjs'
import * as botReplayModel from '../console-ui/src/pages/bot-replay-model.mjs'
import * as conversationDecisionsModel from '../console-ui/src/pages/endpoint-detail/conversation-decisions-model.mjs'

const require = createRequire(import.meta.url)
const read = (path) => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const t = (message, values) => translate('zh-CN', message, values)
const i18nStub = { locale: 'zh-CN', t }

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

const iconProxy = new Proxy({}, { get: (_target, key) => (props) => createElement('span', { ...props, 'data-icon': String(key) }) })
const cn = (...values) => values.filter(Boolean).join(' ')

const renderingDiagSrc = await read('pages/endpoint-detail/RenderingDiagnostics.tsx')
const { RenderingDiagnostics } = compileTsx(renderingDiagSrc, {
  '../../i18n': { useI18n: () => i18nStub },
  './rendering-diagnostics.mjs': renderingDiagModel,
})

const messageDiagSrc = await read('pages/endpoint-detail/MessageDiagnostics.tsx')
const { RawMessageDataAction } = compileTsx(messageDiagSrc, {
  '../../components/StatusState': { StatusState: 'div' },
  '../../i18n': { useI18n: () => i18nStub },
  'lucide-react': iconProxy,
  '@zhin.js/ui': {
    Button: (props) => createElement('button', props),
    Dialog: ({ children }) => createElement('div', { 'data-dialog': 'true' }, children),
    DialogContent: ({ children, ...rest }) => createElement('div', rest, children),
    DialogDescription: ({ children }) => createElement('p', null, children),
    DialogHeader: ({ children }) => createElement('header', null, children),
    DialogTitle: ({ children }) => createElement('h3', null, children),
  },
  '../../utils/auth': { apiFetch: async () => ({ ok: true, json: async () => ({}) }) },
  '../../utils/console-access.mjs': { hasConsolePermission: () => true },
  '../../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-1' },
  '../../utils/inbox-cache': { getInboxCacheScope: () => 'scope-1', isInboxCacheScopeActive: () => true },
  '../../contracts/zhin-console': { CONSOLE_REST: { MESSAGE_DIAGNOSTICS: '/api/diagnostics' } },
  './RenderingDiagnostics': { RenderingDiagnostics },
  './diagnostic-help.mjs': { diagnosticHelpLinks: () => [] },
  './message-diagnostics.mjs': messageDiagModel,
})

// The right-click menu is drawn as its keyboard button plus every entry, with each dialog entry open.
const MockContextMenu = ({ items, children }) => createElement(React.Fragment, null,
  children({ Trigger: ({ children: region }) => region, menuButton: createElement('menu', { 'data-menu': 'true' }, items.map((item) => createElement('button', { key: item.key, type: 'button', 'aria-label': item.label }, item.icon ? createElement(item.icon) : null, item.label))) }),
  ...items.filter((item) => item.dialog).map((item) => createElement(React.Fragment, { key: item.key }, item.dialog({ open: true, onOpenChange() {} }))))

const chatRowSrc = await read('pages/endpoint-detail/ChatMessageRow.tsx')
const { ChatMessageRow } = compileTsx(chatRowSrc, {
  '../../i18n/locale.mjs': { translate },
  '../../i18n': { useI18n: () => i18nStub },
  'lucide-react': iconProxy,
  '@zhin.js/ui': { cn },
  './RenderingDiagnostics': { RenderingDiagnostics },
  './MessageBody': {
    MessageBody: ({ content }) => createElement('span', { className: 'mock-body' }, content.map((s) => s.data?.text ?? `[${s.type}]`).join('')),
    messageContentSummary: (content) => content.map((s) => s.data?.text ?? `[${s.type}]`).join(''),
    messageCopyText: (content) => content.map((s) => s.data?.text ?? `[${s.type}]`).join(''),
    messageCopyTextWithoutMedia: (content) => content.map((s) => s.data?.text ?? '').join(''),
    messageCopyMedia: () => [],
  },
  './message-clipboard-model.mjs': { rememberCopiedMessage() {} },
  './MessageDiagnostics': {
    MessageDiagnosticsAction: () => createElement('button', { type: 'button', 'aria-label': '诊断这条入站消息' }),
    RawMessageDataAction,
  },
  '../../components/toast': { useToast: () => ({ success() {}, error() {}, warning() {}, info() {}, toast() {} }) },
  './message-reference-model.mjs': referenceModel,
  './chat-workspace-model.mjs': chatModel,
  './ChatAvatar': { ChatAvatar: ({ name }) => createElement('span', { className: 'im-avatar' }, name.slice(0, 1)) },
  './ChatContextMenu': { ChatContextMenu: MockContextMenu },
  '../../utils/console-access.mjs': { hasConsolePermission: () => true },
  './ReactionPickerDialog': { ReactionPickerDialog: () => null },
  './message-reactions-model.mjs': reactionsModel,
  './rich-segments-model.mjs': {
    isImageOnlyContent: (content) => content.length === 1 && content[0]?.type === 'image',
    isStandaloneCardContent: () => false,
  },
})

const outgoingWithDiag = {
  id: 'row-out-1',
  messageId: 'plat-msg-42',
  platformMessageId: 'plat-msg-42',
  outgoing: true,
  channelId: '123456',
  channelType: 'group',
  sender: { id: 'bot-1', name: '我' },
  content: [{ type: 'text', data: { text: '你好，这是测试回复' } }],
  rendering: { forms: ['text'], fallbacks: [] },
  timestamp: Date.UTC(2026, 11, 15, 10, 0, 0),
}

test('ChatMessageRow hides verbose delivery diagnostics and raw data action in normal mode', () => {
  const html = renderToStaticMarkup(
    createElement(ChatMessageRow, {
      message: outgoingWithDiag,
      developerMode: false,
      onQuote: () => {},
      onForward: () => {},
    }),
  )
  assert.match(html, /你好，这是测试回复/)
  assert.doesNotMatch(html, /传给 Endpoint/)
  assert.doesNotMatch(html, /未发生格式降级/)
  assert.doesNotMatch(html, /最终发送链路记录/)
  assert.doesNotMatch(html, /aria-label="原始数据"/)
})

test('ChatMessageRow keeps image-only bubble clean in normal mode even when rendering metadata is present', () => {
  const imageMsg = {
    ...outgoingWithDiag,
    content: [{ type: 'image', data: { url: 'https://example.com/pic.png' } }],
  }
  const normalHtml = renderToStaticMarkup(
    createElement(ChatMessageRow, { message: imageMsg, developerMode: false, onQuote: () => {}, onForward: () => {} }),
  )
  assert.match(normalHtml, /im-bubble--media-only/)

  const devHtml = renderToStaticMarkup(
    createElement(ChatMessageRow, { message: imageMsg, developerMode: true, onQuote: () => {}, onForward: () => {} }),
  )
  assert.doesNotMatch(devHtml, /im-bubble--media-only/)
})

test('ChatMessageRow still shows inline failure alert when a send fails in normal mode', () => {
  const failedMsg = {
    ...outgoingWithDiag,
    local: true,
    delivery: 'failed',
    failure: '平台没有接收这条消息。',
  }
  const html = renderToStaticMarkup(
    createElement(ChatMessageRow, { message: failedMsg, developerMode: false, onQuote: () => {}, onForward: () => {} }),
  )
  assert.match(html, /im-delivery--failed/)
  assert.match(html, /role="alert"/)
  assert.match(html, /未发送/)
  assert.match(html, /平台没有接收这条消息。/)
  assert.doesNotMatch(html, /传给 Endpoint/)
})

test('ChatMessageRow reveals delivery diagnostics and Raw Segment JSON inspector in developer mode', () => {
  const html = renderToStaticMarkup(
    createElement(ChatMessageRow, {
      message: outgoingWithDiag,
      developerMode: true,
      onQuote: () => {},
      onForward: () => {},
    }),
  )
  assert.match(html, /消息 ID：/)
  assert.match(html, /plat-msg-42/)
  assert.match(html, /传给 Endpoint/)
  assert.match(html, /未发生格式降级/)
  assert.match(html, /最终发送链路记录/)
  assert.match(html, /aria-label="原始数据"/)
  assert.match(html, /data-icon="Code"/)
  assert.match(html, /原始 Segment JSON/)
  assert.match(html, /&quot;type&quot;: &quot;text&quot;/)
})

const drawerSrc = await read('pages/endpoint-detail/ConversationAiTraceDrawer.tsx')

function loadDrawerModule({ turns = [], loading = false, error = null, scopeActive = true } = {}) {
  const traceCalls = []
  const mod = compileTsx(drawerSrc, {
    'react-router-dom': {
      Link: ({ to, children, ...rest }) => createElement('a', { href: to, ...rest }, children),
    },
    'lucide-react': iconProxy,
    '@zhin.js/ui': {
      Badge: ({ children, ...rest }) => createElement('span', { 'data-badge': 'true', ...rest }, children),
      Button: ({ asChild, children, ...rest }) => (asChild ? children : createElement('button', rest, children)),
      cn,
      ErrorAlert: ({ error: err }) => createElement('div', { role: 'alert' }, err),
    },
    '../../components/SlideOverDrawer': {
      SlideOverDrawer: ({ open, title, description, children }) =>
        open
          ? createElement('aside', { 'data-drawer': 'ai-trace', 'data-title': title, 'data-description': description }, children)
          : null,
    },
    '../../components/StatusState': {
      StatusState: ({ kind, title, description }) =>
        createElement('div', { 'data-status': kind }, title, description ? ` ${description}` : ''),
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
    '../../utils/inbox-cache': { isInboxCacheScopeActive: () => scopeActive },
    '../../utils/useInboxCacheScope': { useInboxCacheScope: () => (scopeActive ? 'scope-live' : undefined) },
    '../ConversationTrace': {
      ConversationTrace: ({ turns: list }) =>
        createElement('div', { 'data-dev-conversation-trace': 'true' }, `dev-trace-turns:${list.length}`),
    },
    '../useConversationTraces': {
      useConversationTraces: (sessionKey, scope, conversation) => {
        traceCalls.push({ sessionKey, scope, conversation })
        return { turns, loading, error, errorKind: null, revision: 1, refresh: () => {} }
      },
    },
    '../bot-replay-model.mjs': botReplayModel,
    '../conversation-trace-model.mjs': traceModel,
    './conversation-decisions-model.mjs': conversationDecisionsModel,
    './message-diagnostics.mjs': messageDiagModel,
    '../conversation-trace.css': {},
  })
  return { ...mod, traceCalls }
}

const sampleEndpoint = { id: 'root/icqq\u0000adapter\u00008596238', adapter: 'icqq' }
const sampleSelection = { type: 'channel', channelType: 'group', id: '123456', name: '测试群' }
const sampleTurn = {
  turn_id: 'turn-1',
  session_key: 'icqq:8596238:group:123456',
  started_at: Date.UTC(2026, 11, 15, 10, 5, 0),
  duration_ms: 1850,
  model_calls: 2,
  tool_calls: 2,
  termination: { status: 'completed' },
  usage_calls: [{ model: 'deepseek-v4-flash', prompt_tokens: 1200, completion_tokens: 180, total_tokens: 1380 }],
}

test('buildConversationTraceSessionKey formats adapter:endpoint:channelType:channelId', () => {
  const { buildConversationTraceSessionKey } = loadDrawerModule()
  assert.equal(
    buildConversationTraceSessionKey('icqq', '8596238', { channelType: 'group', id: '123456' }),
    'icqq:8596238:group:123456',
  )
  assert.equal(
    buildConversationTraceSessionKey('sandbox', 'default', { channelType: 'private', id: 'user-1' }),
    'sandbox:default:private:user-1',
  )
})

test('ConversationAiTraceDrawer renders clean human-readable turn summaries in normal mode without sessionKey', () => {
  const { ConversationAiTraceDrawer, traceCalls } = loadDrawerModule({ turns: [sampleTurn] })
  const html = renderToStaticMarkup(
    createElement(ConversationAiTraceDrawer, {
      open: true,
      onOpenChange: () => {},
      adapter: 'icqq',
      endpointId: '8596238',
      endpoint: sampleEndpoint,
      selection: sampleSelection,
      conversationName: '测试群',
      developerMode: false,
    }),
  )
  assert.equal(traceCalls[0].sessionKey, 'icqq:8596238:group:123456')
  assert.match(html, /deepseek-v4-flash/)
  assert.match(html, /2 次工具调用/)
  assert.match(html, /1\.9s/)
  assert.match(html, /1,380 tok/)
  assert.match(html, /查看调用的工具/)
  assert.doesNotMatch(html, /icqq:8596238:group:123456/)
  assert.doesNotMatch(html, /\/agent\/sessions/)
  assert.doesNotMatch(html, /data-dev-conversation-trace/)
})

test('ConversationAiTraceDrawer reveals sessionKey, /agent/sessions link, and full ConversationTrace in developer mode', () => {
  const { ConversationAiTraceDrawer } = loadDrawerModule({ turns: [sampleTurn] })
  const html = renderToStaticMarkup(
    createElement(ConversationAiTraceDrawer, {
      open: true,
      onOpenChange: () => {},
      adapter: 'icqq',
      endpointId: '8596238',
      endpoint: sampleEndpoint,
      selection: sampleSelection,
      conversationName: '测试群',
      developerMode: true,
    }),
  )
  assert.match(html, /icqq:8596238:group:123456/)
  assert.match(html, /href="\/agent\/sessions\?sessionKey=icqq%3A8596238%3Agroup%3A123456"/)
  assert.match(html, /在会话与分支检查器中打开/)
  assert.match(html, /data-dev-conversation-trace="true"/)
  assert.match(html, /dev-trace-turns:1/)
})

test('ConversationAiTraceDrawer does not fetch traces while closed', () => {
  const { ConversationAiTraceDrawer, traceCalls } = loadDrawerModule({ turns: [sampleTurn] })
  const html = renderToStaticMarkup(
    createElement(ConversationAiTraceDrawer, {
      open: false,
      onOpenChange: () => {},
      adapter: 'icqq',
      endpointId: '8596238',
      endpoint: sampleEndpoint,
      selection: sampleSelection,
      conversationName: '测试群',
      developerMode: false,
    }),
  )
  assert.equal(html, '')
  assert.equal(traceCalls[0].sessionKey, '')
})

test('endpoint-detail wires developerMode, the AI execution trace entry of 「更多」, and ConversationAiTraceDrawer', async () => {
  const indexSrc = await read('pages/endpoint-detail/index.tsx')
  const settingsSrc = await read('pages/endpoint-detail/ConversationSettingsSheet.tsx')
  assert.match(indexSrc, /useDeveloperMode/)
  assert.match(settingsSrc, /AI 执行记录/)
  assert.match(indexSrc, /onOpenAiTrace=\{\(\) => setAiTraceOpen\(true\)\}/)
  assert.match(indexSrc, /<ConversationAiTraceDrawer/)
  assert.match(indexSrc, /developerMode=\{developerMode\}/)
})
