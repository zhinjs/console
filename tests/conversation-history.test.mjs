import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { localeModule } from './locale-fixture.mjs'
import * as model from '../console-ui/src/pages/conversation-history-model.mjs'
import * as traceModel from '../console-ui/src/pages/conversation-trace-model.mjs'
import { createDiagnosticRequestGate } from '../console-ui/src/pages/endpoint-detail/message-diagnostics.mjs'
import { createInboxCacheAuthority } from '../console-ui/src/utils/inbox-cache-scope.mjs'
import * as mediaSource from '../console-ui/src/pages/endpoint-detail/media-source.mjs'
import * as forwardHistoryModel from '../console-ui/src/pages/endpoint-detail/forward-history-model.mjs'
import * as richSegmentsModel from '../console-ui/src/pages/endpoint-detail/rich-segments-model.mjs'
import * as mediaThumbnailUrl from '../console-ui/src/pages/endpoint-detail/media-thumbnail-url.mjs'
import * as qqImageUrl from '../console-ui/src/pages/endpoint-detail/qq-image-url.mjs'

const require = createRequire(import.meta.url)
const source = await readFile(new URL('../console-ui/src/pages/ConversationHistory.tsx', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
const bodyCode = ts.transpileModule(await readFile(new URL('../console-ui/src/pages/endpoint-detail/MessageBody.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
// The installed SDK's pure media helper avoids loading its browser-only entry in Node.
const sdkMedia = await import(new URL('mediaSrc.js', import.meta.resolve('@zhin.js/client')))
const bodyModule = { exports: {} }
new Function('require', 'exports', 'module', bodyCode)(name => {
  if (name === '../../i18n' || name === '../../i18n/locale.mjs') return localeModule
  if (name === './media-source.mjs') return mediaSource
  if (name === './forward-history-model.mjs') return forwardHistoryModel
  if (name === './rich-segments-model.mjs') return richSegmentsModel
  if (name === './media-thumbnail-url.mjs') return mediaThumbnailUrl
  if (name === './qq-image-url.mjs') return qqImageUrl
  if (name === '../../utils/console-rpc') return { requestConsole: async () => ({ entries: [] }) }
  if (name === '@zhin.js/client') return { ...sdkMedia, MarkdownContent: 'markdown-content' }
  if (name === '@zhin.js/console-ui') return {
    cn: (...values) => values.filter(Boolean).join(' '),
    Button: 'button',
    Dialog: ({ open, children }) => (open ? children : null),
    DialogContent: 'div',
    DialogHeader: 'div',
    DialogTitle: 'div',
    DialogDescription: 'div',
  }
  return require(name)
}, bodyModule.exports, bodyModule)
const conversation = { endpoint: { adapter: 'root/icqq', id: 'canonical-account' }, kind: 'channel', id: 'room', parent: { kind: 'channel', id: 'guild' }, threadId: 'topic' }
const message = (sequence, text, actor) => ({ sequence, type: 'message.created', timestamp: 1_700_000_000_000 + sequence,
  message: { ref: { conversation, id: `msg-${sequence}` }, timestamp: 1_700_000_000_000 + sequence,
    segments: [{ type: 'text', data: { text } }], ...(actor === undefined ? {} : { actor }) } })
const body = (items, hasMore = false, ref = conversation) => ({ success: true, data: { conversation: ref, items, hasMore, nextBeforeSequence: hasMore ? items[0]?.sequence : null } })
const events = (start, count) => Array.from({ length: count }, (_, index) => ({ sequence: start + index, type: 'member.joined', timestamp: 1_700_000_000_000 }))
function elements(value) { return value && typeof value === 'object' ? [value, ...[value.props?.children].flat(Infinity).flatMap(elements)] : [] }
const label = value => typeof value === 'string' ? value : value && typeof value === 'object' ? [value.props?.children].flat(Infinity).map(label).join('') : ''
const button = (tree, text) => elements(tree).find(item => item.type === 'button' && label(item) === text)
function runtime() {
  const slots = []; let cursor = 0, dirty = false, effects = [], render, value
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]))
  const hooks = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], next => { const result = typeof next === 'function' ? next(slots[index]) : next; if (!Object.is(result, slots[index])) { slots[index] = result; dirty = true } }] },
    useRef(initial) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }) },
    useCallback(fn, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { fn, deps }; return slots[index].fn },
    useEffect(fn, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) { const old = slots[index]; slots[index] = { deps, cleanup: old?.cleanup }; effects.push(() => { old?.cleanup?.(); slots[index].cleanup = fn() }) } },
  }
  return { hooks, mount(fn) { render = fn; return this.render() }, render(flush = true) { let count = 0; do {
    assert.ok(++count < 40); cursor = 0; dirty = false; value = render()
    if (flush) { const pending = effects; effects = []; pending.forEach(fn => fn()) }
  } while (flush && dirty); return value }, async settle() { for (let i = 0; i < 16; i++) { await Promise.resolve(); if (dirty || effects.length) this.render() }; return value },
  unmount() { slots.forEach(slot => slot?.cleanup?.()); effects = [] }, get value() { return value } }
}
function fixture({ realMessageBody = false, connectionId } = {}) {
  let connection = { host: 'https://host-a', credential: 'fixture-a' }, scopeId = 0
  const authority = createInboxCacheAuthority(() => connection, () => `scope-${++scopeId}`)
  const props = { sessionKey: 'icqq:alias:channel:room', connectionScope: authority.current(), connectionId }
  const calls = [], hooks = runtime(), module = { exports: {} }
  const mocks = {
    react: { ...require('react'), ...hooks.hooks }, '../i18n': localeModule,
    '@zhin.js/console-ui': { Button: 'button', ErrorAlert: 'error-alert' }, '../components/StatusState': { StatusState: 'status-state' }, '../utils/auth': { apiFetch: (url, options) => new Promise((resolve, reject) => calls.push({ url, ...options, resolve, reject })) },
    '../utils/inbox-cache': { getInboxCacheScope: () => authority.current(), isInboxCacheScopeActive: scope => authority.active(scope) },
    './endpoint-detail/message-diagnostics.mjs': { createDiagnosticRequestGate },
    './endpoint-detail/MessageBody': realMessageBody ? bodyModule.exports : { MessageBody: 'message-body' }, './conversation-history-model.mjs': model,
    './ConversationUsage': { ConversationUsage: 'conversation-usage' }, './conversation-trace-model.mjs': traceModel,
  }
  new Function('require', 'exports', 'module', code)(name => mocks[name] ?? require(name), module.exports, module)
  hooks.mount(() => module.exports.ConversationHistory(props))
  const answer = (index, result, status = 200) => calls[index].resolve({ ok: status >= 200 && status < 300, status, json: async () => result })
  return { hooks, props, calls, answer, authority,
    switchHost() { connection = { ...connection, host: 'https://host-b' } },
    switchCredential() { connection = { ...connection, credential: 'fixture-b' } },
  }
}

test('history query optionally binds a real connection while old callers and empty values retain the original wire', () => {
  const legacy = model.conversationHistoryQuery('sandbox:bot:group:room', 12)
  assert.equal(new URL(legacy, 'https://console.example').searchParams.has('connectionId'), false)
  const query = new URL(model.conversationHistoryQuery('sandbox:bot:group:room', 12, 'ws + unicode中文'), 'https://console.example')
  assert.equal(query.searchParams.get('connectionId'), 'ws + unicode中文')
  assert.equal(query.searchParams.get('beforeSequence'), '12')
  for (const empty of [undefined, null, '', '  ', {}, 7]) {
    assert.equal(new URL(model.conversationHistoryQuery('key', undefined, empty), 'https://console.example').searchParams.has('connectionId'), false)
  }
})

test('reconnecting the same scene retires the previous canonical address and pending page before a late response', async () => {
  const f = fixture({ connectionId: 'first-socket' }), observations = []
  f.props.onConversation = (...args) => observations.push(args)
  f.hooks.render()
  assert.equal(new URL(f.calls[0].url, 'https://console.example').searchParams.get('connectionId'), 'first-socket')
  f.answer(0, body([message(51, 'OLD_ENDPOINT'), ...events(52, 49)], true)); await f.hooks.settle()
  button(f.hooks.value, '加载更早记录').props.onClick()
  assert.equal(new URL(f.calls[1].url, 'https://console.example').searchParams.get('connectionId'), 'first-socket')
  f.props.connectionId = 'second-socket'
  assert.equal(f.hooks.render(false), null, 'old content must be hidden before the cleanup effect')
  f.hooks.render()
  assert.equal(f.calls[1].signal.aborted, true)
  assert.equal(new URL(f.calls[2].url, 'https://console.example').searchParams.get('connectionId'), 'second-socket')
  assert.equal(new URL(f.calls[2].url, 'https://console.example').searchParams.has('beforeSequence'), false)
  const nextConversation = { ...conversation, endpoint: { ...conversation.endpoint, id: 'another-canonical-endpoint' } }
  const next = message(1, 'CURRENT_ENDPOINT'); next.message.ref.conversation = nextConversation
  f.answer(2, body([next], false, nextConversation)); await f.hooks.settle()
  f.answer(1, body([message(1, 'LATE_OLD_ENDPOINT')])); await f.hooks.settle()
  assert.deepEqual(elements(f.hooks.value).filter(item => item.type === 'message-body').map(item => item.props.content[0].data.text), ['CURRENT_ENDPOINT'])
  assert.deepEqual(observations.map(args => args[0]), [conversation, nextConversation])
  f.hooks.unmount()
})

test('actual history reads one page, advances through non-message events only on demand, and keeps full text/actor/recall semantics', async () => {
  const f = fixture(), long = '完整聊天正文'.repeat(4000) + 'COMPLETE_TAIL'
  assert.equal(f.calls.length, 1)
  assert.equal(new URL(f.calls[0].url, 'https://console.example').searchParams.has('beforeSequence'), false)
  f.answer(0, body(events(51, 50), true)); await f.hooks.settle()
  assert.equal(f.calls.length, 1, 'a non-message-only page must not automatically scan older events')
  assert.equal(elements(f.hooks.value).filter(item => item.type === 'message-body').length, 0)
  button(f.hooks.value, '加载更早记录').props.onClick()
  button(f.hooks.value, '加载更早记录').props.onClick()
  assert.equal(f.calls.length, 2, 'an in-flight page cannot be requested twice before React rerenders')
  assert.equal(new URL(f.calls[1].url, 'https://console.example').searchParams.get('beforeSequence'), '51')
  f.answer(1, body([message(1, long), { sequence: 2, type: 'message.recalled', timestamp: 1_700_000_000_002, messageRef: { conversation, id: 'msg-1' } },
    message(3, 'UNKNOWN_INBOUND', { id: 'unknown', displayName: 'Unknown sender' }), ...events(4, 47)])); await f.hooks.settle()
  const displayed = elements(f.hooks.value).filter(item => item.type === 'message-body')
  assert.equal(displayed.length, 2)
  assert.equal(displayed[0].props.content[0].data.text, long)
  const rows = elements(f.hooks.value).filter(item => item.type === 'article')
  assert.ok(rows[0].props.className.includes('conversation-message-outgoing'))
  assert.equal(rows[1].props.className.includes('conversation-message-outgoing'), false)
  assert.ok(label(rows[1]).includes('Unknown sender'))
  assert.ok(label(rows[0]).includes('已撤回'))
  assert.ok(label(f.hooks.value).includes('消息已撤回'))
  assert.equal(button(f.hooks.value, '加载更早记录'), undefined)
  assert.equal(f.calls.length, 2)
  f.hooks.unmount()
})

test('earlier-read failure preserves loaded messages; retry uses the same exclusive cursor and rejects cross-thread pages', async () => {
  const f = fixture()
  f.answer(0, body([message(51, 'KEEP_READ'), ...events(52, 49)], true)); await f.hooks.settle()
  button(f.hooks.value, '加载更早记录').props.onClick()
  f.answer(1, { code: 'history_unavailable' }, 503); await f.hooks.settle()
  assert.equal(elements(f.hooks.value).find(item => item.type === 'message-body').props.content[0].data.text, 'KEEP_READ')
  let error = elements(f.hooks.value).find(item => item.type === 'error-alert')
  assert.equal(error.props.kind, '503')
  error.props.onRetry()
  assert.equal(new URL(f.calls[2].url, 'https://console.example').searchParams.get('beforeSequence'), '51')
  f.answer(2, body([message(1, 'OTHER_THREAD')], false, { ...conversation, threadId: 'other-topic' })); await f.hooks.settle()
  assert.equal(elements(f.hooks.value).find(item => item.type === 'message-body').props.content[0].data.text, 'KEEP_READ')
  error = elements(f.hooks.value).find(item => item.type === 'error-alert')
  error.props.onRetry()
  f.answer(3, body([message(1, 'OLDER')])); await f.hooks.settle()
  assert.deepEqual(elements(f.hooks.value).filter(item => item.type === 'message-body').map(item => item.props.content[0].data.text), ['OLDER', 'KEEP_READ'])
  f.hooks.unmount()
})

test('manual refresh is available on the final page, preserves read pages on failure, and retries refresh rather than older history', async () => {
  const f = fixture()
  f.answer(0, body([message(1, 'FINAL_PAGE')])); await f.hooks.settle()
  button(f.hooks.value, '刷新').props.onClick()
  assert.equal(new URL(f.calls[1].url, 'https://console.example').searchParams.has('beforeSequence'), false)
  f.answer(1, { code: 'history_unavailable' }, 503); await f.hooks.settle()
  assert.equal(elements(f.hooks.value).find(item => item.type === 'message-body').props.content[0].data.text, 'FINAL_PAGE')
  elements(f.hooks.value).find(item => item.type === 'error-alert').props.onRetry()
  assert.equal(new URL(f.calls[2].url, 'https://console.example').searchParams.has('beforeSequence'), false)
  f.answer(2, body([message(100, 'LATEST_PAGE')], true)); await f.hooks.settle()
  assert.deepEqual(elements(f.hooks.value).filter(item => item.type === 'message-body').map(item => item.props.content[0].data.text), ['LATEST_PAGE'])
  button(f.hooks.value, '加载更早记录').props.onClick()
  assert.equal(new URL(f.calls[3].url, 'https://console.example').searchParams.get('beforeSequence'), '100')
  f.hooks.unmount()
  assert.equal(f.calls[3].signal.aborted, true)
})

for (const change of ['switchHost', 'switchCredential']) test(`loaded/private and late history are hidden immediately after ${change}`, async () => {
  const f = fixture()
  f.answer(0, body([message(10, 'PRIVATE_OLD_IDENTITY')], true)); await f.hooks.settle()
  const staleLoad = button(f.hooks.value, '加载更早记录').props.onClick
  staleLoad()
  f[change]()
  assert.equal(f.hooks.render(false), null, 'old data must disappear even before effects or parent-key remount')
  f.props.connectionScope = f.authority.current()
  f.hooks.render()
  const before = f.calls.length; staleLoad(); assert.equal(f.calls.length, before)
  assert.equal(f.calls[1].signal.aborted, true)
  f.answer(1, body([message(1, 'LATE_OLD_IDENTITY')]))
  f.answer(2, body([message(20, 'CURRENT_IDENTITY')])); await f.hooks.settle()
  assert.deepEqual(elements(f.hooks.value).filter(item => item.type === 'message-body').map(item => item.props.content[0].data.text), ['CURRENT_IDENTITY'])
  f.hooks.unmount()
})

test('changing sessions cancels old reads, clears old data before effects, and never substitutes Agent records for an unavailable history endpoint', async () => {
  const f = fixture()
  f.answer(0, body([message(1, 'OLD_SESSION')])); await f.hooks.settle()
  button(f.hooks.value, '刷新').props.onClick()
  f.props.sessionKey = 'icqq:alias:channel:another-room'
  assert.equal(f.hooks.render(false), null)
  f.hooks.render()
  assert.equal(f.calls[1].signal.aborted, true)
  f.answer(1, body([message(2, 'LATE_OLD_SESSION')]))
  f.answer(2, { code: 'history_not_recorded' }, 404); await f.hooks.settle()
  assert.equal(elements(f.hooks.value).some(item => item.type === 'message-body'), false)
  assert.match(elements(f.hooks.value).find(item => item.type === 'error-alert').props.error, /尚无可读取的聊天记录/)
  assert.ok(f.calls.every(call => call.url.startsWith('/api/conversations/history?')))
  assert.equal(f.calls.length, 3)
  f.hooks.unmount()
})

test('the actual timeline and MessageBody render the entire long message and public canonical image without replacing them with an Agent excerpt', async () => {
  const f = fixture({ realMessageBody: true }), text = '正文'.repeat(12000) + 'ACTUAL_RENDERED_TAIL'
  const item = message(1, text)
  item.message.segments.push({ type: 'image', data: { media: { kind: 'url', value: 'https://assets.example/full.png' } } })
  f.answer(0, body([item])); await f.hooks.settle()
  const html = renderToStaticMarkup(f.hooks.value)
  assert.ok(html.includes(text))
  assert.match(html, /<img[^>]*src="https:\/\/assets\.example\/full\.png"/)
  assert.doesNotMatch(html, /查看全文|切换到此处|执行分支|line-clamp/)
  f.hooks.unmount()
})

test('history media without stored media reads as "not available in history", never a broken or empty preview (zhinjs/zhin#1250)', async () => {
  const f = fixture({ realMessageBody: true })
  const item = message(1, 'QR below')
  item.message.segments.push({ type: 'image', data: { alt: 'QR' } }, { type: 'video', data: {} }, { type: 'record', data: { duration: 3 } }, { type: 'file', data: { name: 'report.pdf' } })
  f.answer(0, body([item])); await f.hooks.settle()
  const html = renderToStaticMarkup(f.hooks.value)
  for (const label of ['[图片（历史中不可显示）]', '[视频（历史中不可显示）]', '[音频（历史中不可显示）]', '[文件（历史中不可显示）]']) assert.ok(html.includes(label), label)
  assert.match(html, /历史中不可显示）]<span class="truncate">QR<\/span>/)
  assert.match(html, /report\.pdf/)
  assert.doesNotMatch(html, /<img|<video|<audio|未识别消息类型/)
  f.hooks.unmount()
})

test('history media that still names a source is not labelled as unsaved: a dead link is not "not in history"', async () => {
  const f = fixture({ realMessageBody: true })
  const item = message(1, 'links')
  item.message.segments.push({ type: 'image', data: { media: { kind: 'url', value: 'https://assets.example/gone.png' } } },
    { type: 'image', data: { media: { kind: 'path', value: '/srv/bot/qr.png' } } }, { type: 'file', data: { name: 'a.zip', url: 'https://assets.example/a.zip' } })
  f.answer(0, body([item])); await f.hooks.settle()
  const html = renderToStaticMarkup(f.hooks.value)
  assert.doesNotMatch(html, /历史中不可显示/)
  assert.match(html, /<img[^>]*src="https:\/\/assets\.example\/gone\.png"/)
  // A Host local path cannot be fetched by the browser: the plain media fallback, not the history notice.
  assert.match(html, /\[图片\]/)
  assert.match(html, /href="https:\/\/assets\.example\/a\.zip"/)
  f.hooks.unmount()
})

test('media carried as a Buffer (live chat, component previews) keeps the plain media fallback, never the history notice', async () => {
  const f = fixture({ realMessageBody: true })
  const item = message(1, 'buffers')
  item.message.segments.push({ type: 'image', data: { media: { kind: 'buffer', value: { type: 'Buffer', data: [1, 2] } } } },
    { type: 'image', data: { file: Buffer.from('png') } })
  f.answer(0, body([item])); await f.hooks.settle()
  const html = renderToStaticMarkup(f.hooks.value)
  assert.doesNotMatch(html, /历史中不可显示/)
  assert.equal(html.match(/\[图片\]/g)?.length, 2)
  f.hooks.unmount()
})

test('message summaries treat voice like other audio segments', () => {
  assert.equal(bodyModule.exports.messageContentSummary([{ type: 'voice', data: {} }, { type: 'record', data: {} }]), '[语音] [语音]')
  assert.equal(bodyModule.exports.messageContentSummary([{ type: 'voice', data: {} }], 80, 'en'), '[Audio]')
})

test('a confirmed bubble with unavailable body is explicit instead of showing an empty or invented message', async () => {
  const f = fixture({ realMessageBody: true })
  const item = message(1, '')
  item.message.segments = []
  item.message.contentStatus = 'unavailable'
  f.answer(0, body([item])); await f.hooks.settle()
  assert.match(renderToStaticMarkup(f.hooks.value), /消息正文未保存/)
  f.hooks.unmount()
})

test('usage attaches to the precise triggering inbound message and never to an assumed reply', async()=>{
  const f=fixture(), observations=[]
  f.props.onConversation=(...args)=>observations.push(args)
  f.props.turns=[{turn_id:'turn-a',origin:{conversation,messageId:'msg-1'}}]
  f.hooks.render()
  f.answer(0,body([message(1,'trigger',{id:'member'}),message(2,'bot reply'),message(3,'other user',{id:'other'})]));await f.hooks.settle()
  const usage=elements(f.hooks.value).filter(node=>node.type==='conversation-usage')
  assert.equal(usage.length,2)
  assert.equal(usage[0].props.turns[0].turn_id,'turn-a');assert.equal(usage[1].props.turns.length,0)
  assert.deepEqual(observations[0][0],conversation)
  button(f.hooks.value,'刷新').props.onClick();f.answer(1,{code:'conversation_ambiguous'},409);await f.hooks.settle()
  assert.equal(observations.at(-1)[0],undefined);assert.match(observations.at(-1)[1],/多个频道或话题/)
  f.hooks.unmount()
})
