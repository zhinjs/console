import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as chatModel from '../console-ui/src/pages/endpoint-detail/chat-workspace-model.mjs'
import * as reactionsModel from '../console-ui/src/pages/endpoint-detail/message-reactions-model.mjs'

// Loaded lazily so the page tests below fail on behaviour, not on a missing import, against old code.
const referenceModel = await import('../console-ui/src/pages/endpoint-detail/message-reference-model.mjs').catch(() => ({}))
const require = createRequire(import.meta.url)
const clipboardModel = await import('../console-ui/src/pages/endpoint-detail/message-clipboard-model.mjs')
const t = (message, values) => translate('zh-CN', message, values)

test('quote and forward drafts are sent as an honest plain-text prefix', () => {
  const { textReferenceSendOptions } = referenceModel
  assert.equal(typeof textReferenceSendOptions, 'function')
  const reference = { id: 'platform-1', senderName: '甲', summary: '原消息摘要' }
  assert.deepEqual(textReferenceSendOptions({ quote: null, forward: null }, t), {})
  const quote = textReferenceSendOptions({ quote: reference, forward: null }, t)
  assert.equal(quote.textPrefix, '引用 甲: 原消息摘要')
  assert.deepEqual(quote.displayPrefixSegments, [{ type: 'text', data: { text: '引用 甲: 原消息摘要\n' } }])
  assert.ok(!JSON.stringify(quote).includes('platform-1'), 'no reply segment or original id is invented')
  assert.equal(textReferenceSendOptions({ quote: null, forward: reference }, t).textPrefix, '转发 甲: 原消息摘要')
})

test('native quote-replies are offered only where the Host says the kind has them', () => {
  const { nativeQuoteAvailable } = referenceModel
  assert.equal(typeof nativeQuoteAvailable, 'function')
  const kinds = { private: { quote: true }, group: { quote: false } }
  assert.equal(nativeQuoteAvailable(kinds, 'private'), true)
  assert.equal(nativeQuoteAvailable(kinds, 'group'), false)
  assert.equal(nativeQuoteAvailable(kinds, 'channel'), false)
  assert.equal(nativeQuoteAvailable(undefined, 'private'), false, 'an older Host without kinds keeps the text quote')
  assert.equal(nativeQuoteAvailable({ private: { quote: 'yes' } }, 'private'), false)
  assert.equal(nativeQuoteAvailable(kinds, 'thread'), false)
})

test('a native quote draft is sent as replyTo and echoed as a quote card; anything else stays text', () => {
  const { referenceSendOptions } = referenceModel
  assert.equal(typeof referenceSendOptions, 'function')
  const native = { id: 'platform-1', platformId: 'platform-1', senderName: '甲', summary: '原消息摘要', native: true }
  assert.deepEqual(referenceSendOptions({ quote: native, forward: null }, true, t), {
    replyTo: { messageId: 'platform-1' },
    displayPrefixSegments: [{ type: 'reply', data: { message_id: 'platform-1', senderName: '甲', summary: '原消息摘要' } }],
  })
  // The kind stopped supporting it, or the draft was taken as text: the honest text prefix.
  assert.equal(referenceSendOptions({ quote: native, forward: null }, false, t).textPrefix, '引用 甲: 原消息摘要')
  assert.equal(referenceSendOptions({ quote: { ...native, native: undefined }, forward: null }, true, t).replyTo, undefined)
  assert.equal(referenceSendOptions({ quote: { ...native, platformId: undefined }, forward: null }, true, t).replyTo, undefined)
  assert.deepEqual(referenceSendOptions({ quote: null, forward: null }, true, t), {})
})

test('copying a summary reports copied, failed and unavailable clipboards', async () => {
  const { copyMessageSummary } = referenceModel
  assert.equal(typeof copyMessageSummary, 'function')
  const written = []
  assert.equal(await copyMessageSummary('摘要', { writeText: async text => { written.push(text) } }, undefined), 'copied')
  assert.deepEqual(written, ['摘要'])
  assert.equal(await copyMessageSummary('摘要', { writeText: async () => { throw new Error('denied') } }, undefined), 'failed')
  assert.equal(await copyMessageSummary('摘要', undefined, undefined), 'unavailable')
  // Without the Clipboard API the textarea + execCommand path is tried before giving up.
  const doc = result => ({ activeElement: null, createElement: () => ({ style: {}, select() {} }), body: { appendChild(el) { el.parentNode = this }, removeChild(el) { el.parentNode = null } }, execCommand: () => result })
  assert.equal(await copyMessageSummary('摘要', undefined, doc(true)), 'copied')
  assert.equal(await copyMessageSummary('摘要', undefined, doc(false)), 'failed')
})

const source = await readFile(new URL('../console-ui/src/pages/endpoint-detail/ChatMessageRow.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText

function renderRow({ toasts, onQuote = () => {}, onForward = () => {}, message: override, ...extra }) {
  const module = { exports: {} }
  const record = variant => (description, title) => { toasts.push({ variant, description, title }) }
  const mocks = {
    '../../i18n/locale.mjs': { translate },
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t }) },
    'lucide-react': new Proxy({}, { get: (_object, key) => key }),
    '@zhin.js/client': { cn: (...values) => values.filter(Boolean).join(' ') }, '@zhin.js/console-ui': { cn: (...values) => values.filter(Boolean).join(' ') },
    './RenderingDiagnostics': { RenderingDiagnostics: 'rendering-diagnostics' },
    './MessageBody': { MessageBody: 'message-body', messageContentSummary: content => content.map(seg => seg.data?.text ?? '').join(' '), messageCopyText: content => content.map(seg => seg.data?.text ?? `[${seg.type}]`).join(''), messageCopyTextWithoutMedia: content => content.filter(seg => seg.type !== 'image').map(seg => seg.data?.text ?? '').join(''), messageCopyMedia: content => content.filter(seg => seg.type === 'image').map(seg => ({ type: 'image', url: seg.data.url, name: 'image' })) },
    './message-clipboard-model.mjs': clipboardModel,
    './MessageDiagnostics': { MessageDiagnosticsAction: 'message-diagnostics-action' },
    '../../components/toast': { useToast: () => ({ success: record('success'), error: record('error'), toast() {}, warning() {}, info() {} }) },
    './message-reference-model.mjs': referenceModel,
    './chat-workspace-model.mjs': chatModel,
    './ChatAvatar': { ChatAvatar: 'chat-avatar' },
    './ChatContextMenu': { ChatContextMenu: 'chat-context-menu' },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    './ReactionPickerDialog': { ReactionPickerDialog: () => null },
    './message-reactions-model.mjs': reactionsModel,
    './rich-segments-model.mjs': { isImageOnlyContent: () => false, isStandaloneCardContent: () => false },
  }
  new Function('require', 'module', 'exports', compiled)(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), module, module.exports)
  const message = { id: 'row-1', messageId: 'platform-1', channelId: 'g', channelType: 'group', sender: { id: 'u1', name: '甲' }, content: [{ type: 'text', data: { text: '你好' } }], timestamp: 0 }
  return module.exports.ChatMessageRow({ message: override ? { ...message, ...override } : message, onQuote, onForward, ...extra })
}

/** The row's right-click menu entries. */
const menu = tree => tree.props.items
/** The row itself, as the menu draws it (its keyboard button left out). */
const article = tree => tree.props.children({ menuButton: null, Trigger: 'menu-region' })

function buttons(node, found = []) {
  if (!node || typeof node !== 'object') return found
  if (Array.isArray(node)) { node.forEach(child => buttons(child, found)); return found }
  if (node.type === 'button') found.push(node.props)
  buttons(node.props?.children, found)
  return found
}

test('message actions are named after what they really send', () => {
  const quoted = [], forwarded = []
  const tree = renderRow({ toasts: [], onQuote: ref => quoted.push(ref), onForward: ref => forwarded.push(ref) })
  assert.equal(buttons(article(tree)).length, 0, 'nothing is drawn on the message: actions live in the right-click menu')
  const items = menu(tree)
  assert.deepEqual(items.map(item => item.label), ['复制', '引用文本', '以文本转发', '诊断这条入站消息'], 'no entry claims a platform quote or an original forward')
  const actions = items.slice(1)
  assert.match(actions[0].title, /纯文本/)
  assert.match(actions[1].title, /不是原样转发/)
  actions[0].onSelect(); actions[1].onSelect()
  assert.deepEqual(quoted, [{ id: 'platform-1', platformId: 'platform-1', senderName: '甲', summary: '你好' }])
  assert.deepEqual(forwarded, quoted)
})

test('回应 and 撤回 appear only where the page offers them, never on a pending bubble', () => {
  const plain = menu(renderRow({ toasts: [] })).map(item => item.key)
  assert.ok(!plain.includes('react') && !plain.includes('recall'), 'no Host facts: neither is offered')
  const recalled = []
  const items = menu(renderRow({ toasts: [], reactions: [{ value: '76', label: '赞' }], onReact() {}, onRecall: () => recalled.push(1) }))
  assert.deepEqual(items.map(item => item.label), ['复制', '引用文本', '以文本转发', '回应', '撤回', '诊断这条入站消息'])
  assert.equal(typeof items[3].dialog, 'function', '回应 opens the picker')
  assert.equal(items[4].separated, true)
  items[4].onSelect()
  assert.deepEqual(recalled, [1])
  const pending = menu(renderRow({ toasts: [], message: { outgoing: true, local: true, delivery: 'sending' }, reactions: [], onReact() {}, onRecall() {} })).map(item => item.key)
  assert.ok(!pending.includes('react') && !pending.includes('recall'))
})

test('reactions show under the bubble; clicking one the account has not chosen adds it', () => {
  const all = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(all)] : []
  const chipsOf = tree => { const node = all(article(tree)).find(item => typeof item.type === 'function' && item.type.name === 'ReactionChips'); return node ? node.type(node.props) : null }
  assert.equal(chipsOf(renderRow({ toasts: [] })), null, 'no reactions, nothing drawn')
  const reacted = []
  const chips = chipsOf(renderRow({
    toasts: [], reactions: [{ value: '76', label: '赞' }], onReact: emoji => reacted.push(emoji),
    reactionCounts: [{ emoji: '76', count: 2, mine: true, names: ['乙'] }, { emoji: '66', count: 1, mine: false, names: ['丙'] }],
  }))
  const [mine, other] = buttons(chips)
  assert.equal(mine['aria-pressed'], true)
  assert.equal(mine.disabled, true, 'the account already reacted with it')
  assert.match(mine.title, /赞/)
  assert.equal(other.disabled, false)
  other.onClick()
  assert.deepEqual(reacted, ['66'])
  const readOnly = chipsOf(renderRow({ toasts: [], reactionCounts: [{ emoji: '66', count: 1, mine: false, names: [] }] }))
  assert.equal(buttons(readOnly)[0].disabled, true, 'without 回应 the chips only show')
})

async function clickCopy(clipboard, document) {
  const toasts = []
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const previousDocument = globalThis.document
  Object.defineProperty(globalThis, 'navigator', { value: clipboard ? { clipboard } : {}, configurable: true })
  globalThis.document = document
  try {
    const copy = menu(renderRow({ toasts })).find(item => item.key === 'copy')
    copy.onSelect()
    for (let i = 0; i < 10 && !toasts.length; i++) await new Promise(resolve => setImmediate(resolve))
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous); else delete globalThis.navigator
    globalThis.document = previousDocument
  }
  return toasts
}

test('copying a picture message remembers its picture for pasting back into the composer', async () => {
  clipboardModel.forgetCopiedMessage()
  const toasts = []
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true })
  try {
    const copy = menu(renderRow({ toasts, message: { content: [{ type: 'text', data: { text: '看' } }, { type: 'image', data: { url: 'https://example.invalid/a.png' } }] } })).find(item => item.key === 'copy')
    copy.onSelect()
    for (let i = 0; i < 10 && !toasts.length; i++) await new Promise(resolve => setImmediate(resolve))
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous); else delete globalThis.navigator
  }
  assert.deepEqual(clipboardModel.copiedMessageFor('看[image]'), { plainText: '看', media: [{ type: 'image', url: 'https://example.invalid/a.png', name: 'image' }] })
})

test('copying a summary always tells the user whether it worked', async () => {
  const copied = []
  assert.deepEqual(await clickCopy({ writeText: async text => { copied.push(text) } }), [{ variant: 'success', description: '已复制', title: undefined }])
  assert.deepEqual(copied, ['你好'])
  const denied = await clickCopy({ writeText: async () => { throw new Error('denied') } })
  assert.equal(denied[0]?.variant, 'error'); assert.match(denied[0].description, /手动复制/)
  const unavailable = await clickCopy(undefined, undefined)
  assert.equal(unavailable[0]?.variant, 'error'); assert.match(unavailable[0].description, /无法访问剪贴板/)
})

test('a Console-sent message shows its receipt state, and only problems offer dismiss / put back', () => {
  const all = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(all)] : []
  const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''
  const sent = renderRow({ toasts: [], message: { local: true, outgoing: true, delivery: 'sent' } })
  // DeliveryStatus is a component: render it to read its output.
  const render = tree => { const node = all(article(tree)).find(item => typeof item.type === 'function' && item.type.name === 'DeliveryStatus'); return node ? node.type(node.props) : null }
  const sentStatus = render(sent)
  assert.match(text(sentStatus), /已发送/)
  assert.equal(sentStatus.props.role, undefined)
  assert.equal(buttons(sentStatus).length, 0, 'nothing to do about a sent message')
  const dismissed = [], restored = []
  const unknown = render(renderRow({ toasts: [], message: { local: true, outgoing: true, delivery: 'unknown', restorable: true }, onDismiss: id => dismissed.push(id), onRestore: id => restored.push(id) }))
  assert.equal(unknown.props.role, 'alert')
  assert.match(text(unknown), /结果未知/)
  assert.match(text(unknown), /不要直接重发/)
  const [restore, dismiss] = buttons(unknown)
  restore.onClick(); dismiss.onClick()
  assert.deepEqual(restored, ['row-1']); assert.deepEqual(dismissed, ['row-1'])
  const failed = render(renderRow({ toasts: [], message: { local: true, outgoing: true, delivery: 'failed', failure: '没有权限' }, onDismiss() {}, onRestore() {} }))
  assert.match(text(failed), /未发送/); assert.match(text(failed), /没有权限/)
  assert.equal(buttons(failed).length, 1, 'a refused send is not offered back: its text never left the box')
  assert.equal(render(renderRow({ toasts: [] })), null, 'received messages carry no receipt')
})

test('the quote action becomes a native quote-reply where the kind supports it and the row has a platform id', () => {
  const quoted = []
  const quoteEntry = tree => menu(tree).find(item => item.key === 'quote')
  const native = quoteEntry(renderRow({ toasts: [], nativeQuote: true, onQuote: ref => quoted.push(ref) }))
  assert.equal(native.label, '引用回复')
  native.onSelect()
  assert.deepEqual(quoted, [{ id: 'platform-1', platformId: 'platform-1', senderName: '甲', summary: '你好', native: true }])
  const withoutId = quoteEntry(renderRow({ toasts: [], nativeQuote: true, message: { messageId: undefined } }))
  assert.equal(withoutId.label, '引用文本', 'a row without a platform id cannot be quoted natively')
  const failed = quoteEntry(renderRow({ toasts: [], nativeQuote: true, message: { delivery: 'failed', local: true } }))
  assert.equal(failed.label, '引用文本')
})
