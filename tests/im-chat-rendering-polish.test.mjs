import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as mediaSource from '../console-ui/src/pages/endpoint-detail/media-source.mjs'
import { extractForwardMeta } from '../console-ui/src/pages/endpoint-detail/forward-history-model.mjs'
import * as mediaThumbnailUrl from '../console-ui/src/pages/endpoint-detail/media-thumbnail-url.mjs'
import * as qqImageUrl from '../console-ui/src/pages/endpoint-detail/qq-image-url.mjs'
import * as richSegmentsModel from '../console-ui/src/pages/endpoint-detail/rich-segments-model.mjs'
import {
  buildMemberNameMap,
  buildMemberRoleMap,
  extractCardMeta,
  isImageOnlyContent,
  resolveMentionName,
  resolveReplyReference,
  safeExternalUrl,
} from '../console-ui/src/pages/endpoint-detail/rich-segments-model.mjs'
import {
  CONTINUATION_WINDOW_MS,
  continuationFlags,
} from '../console-ui/src/pages/endpoint-detail/chat-workspace-model.mjs'

const require = createRequire(import.meta.url)
const read = (path) => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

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

// --- 1. QQ Image URL rewriting & bounded media proxy cache ---
test('qq-image-url rewrites QQNT download URLs between spec=720 and spec=0 while preserving raw rkey/fileid encoding', () => {
  const qqntUrl =
    'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=EhS+abc/def=123%2F456&rkey=CAQSKAB6+abc/==&spec=0'

  assert.equal(qqImageUrl.isQqImageUrl(qqntUrl), true)
  const thumb = qqImageUrl.getQqImageThumbnailUrl(qqntUrl)
  assert.equal(
    thumb,
    'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=EhS+abc/def=123%2F456&rkey=CAQSKAB6+abc/==&spec=720',
  )
  // Raw rkey/fileid characters (+, /, =, %2F) must NOT be re-encoded
  assert.ok(thumb.includes('fileid=EhS+abc/def=123%2F456'))
  assert.ok(thumb.includes('rkey=CAQSKAB6+abc/=='))

  assert.equal(qqImageUrl.getQqImageOriginalUrl(thumb), qqntUrl)

  // QQNT download URL without existing spec= appends spec before hash
  const noSpec = 'https://gchat.qpic.cn/download?appid=1407&rkey=ABC+DEF==#frag'
  assert.equal(
    qqImageUrl.getQqImageThumbnailUrl(noSpec),
    'https://gchat.qpic.cn/download?appid=1407&rkey=ABC+DEF==&spec=720#frag',
  )
  assert.equal(
    qqImageUrl.getQqImageOriginalUrl(noSpec),
    'https://gchat.qpic.cn/download?appid=1407&rkey=ABC+DEF==&spec=0#frag',
  )
})

test('qq-image-url rewrites legacy QPic URLs between /720 and /0 and leaves non-QQ URLs unchanged', () => {
  const gchatLegacy = 'https://gchat.qpic.cn/gchatpic_new/12345/98765-111-ABCDEF/0?term=2'
  assert.equal(qqImageUrl.isQqImageUrl(gchatLegacy), true)
  assert.equal(
    qqImageUrl.getQqImageThumbnailUrl(gchatLegacy),
    'https://gchat.qpic.cn/gchatpic_new/12345/98765-111-ABCDEF/720?term=2',
  )
  assert.equal(
    qqImageUrl.getQqImageOriginalUrl('https://gchat.qpic.cn/gchatpic_new/12345/98765-111-ABCDEF/198?term=2'),
    gchatLegacy,
  )

  const c2cLegacy = 'http://c2cpicdw.qpic.cn/offpic_new/12345/abcdef-0/0'
  assert.equal(qqImageUrl.isQqImageUrl(c2cLegacy), true)
  assert.equal(
    qqImageUrl.getQqImageThumbnailUrl(c2cLegacy),
    'http://c2cpicdw.qpic.cn/offpic_new/12345/abcdef-0/720',
  )
  assert.equal(
    qqImageUrl.getQqImageOriginalUrl('http://c2cpicdw.qpic.cn/offpic_new/12345/abcdef-0'),
    'http://c2cpicdw.qpic.cn/offpic_new/12345/abcdef-0/0',
  )

  // Non-QQ URLs & data URLs stay untouched
  assert.equal(qqImageUrl.isQqImageUrl('https://cdn.example.com/photo.png'), false)
  assert.equal(qqImageUrl.getQqImageThumbnailUrl('https://cdn.example.com/photo.png'), 'https://cdn.example.com/photo.png')
  assert.equal(qqImageUrl.getQqImageOriginalUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA')
  assert.equal(qqImageUrl.getQqImageThumbnailUrl(''), '')
})

test('isMixedContentUrl detects http image on https page and createMediaProxyCache enforces LRU bound', () => {
  assert.equal(qqImageUrl.isMixedContentUrl('http://gchat.qpic.cn/a.jpg', 'https:'), true)
  assert.equal(qqImageUrl.isMixedContentUrl('https://gchat.qpic.cn/a.jpg', 'https:'), false)
  assert.equal(qqImageUrl.isMixedContentUrl('http://gchat.qpic.cn/a.jpg', 'http:'), false)

  const cache = qqImageUrl.createMediaProxyCache(2)
  cache.set('k1', 'data:image/png;base64,1')
  cache.set('k2', 'data:image/png;base64,2')
  // Touch k1 so k2 becomes least-recently-used
  assert.equal(cache.get('k1'), 'data:image/png;base64,1')
  cache.set('k3', 'data:image/png;base64,3')
  assert.equal(cache.size, 2)
  assert.equal(cache.has('k2'), false)
  assert.equal(cache.get('k1'), 'data:image/png;base64,1')
  assert.equal(cache.get('k3'), 'data:image/png;base64,3')
})

// --- 2. Quote-reply resolution with image thumbnail extraction ---
test('resolveReplyReference extracts QQ thumbnail from matched message and matches platformMessageId', () => {
  const qqOriginal = 'https://multimedia.nt.qq.com.cn/download?appid=1407&rkey=XYZ+123==&spec=0'
  const messages = [
    {
      id: 'row-10',
      platformMessageId: 'plat-10',
      sender: { id: 'u1', name: 'Alice' },
      content: [
        { type: 'image', data: { media: { kind: 'url', value: qqOriginal } } },
        { type: 'text', data: { text: '看这张截图' } },
      ],
    },
    {
      id: 'row-11',
      messageId: 'pm-11',
      sender: { id: 'u2', name: 'Bob' },
      content: [{ type: 'text', data: { text: '纯文本消息' } }],
    },
  ]

  const summarize = (content) =>
    content.map((s) => (s.type === 'text' ? s.data?.text : `[${s.type}]`)).join(' ')

  const withThumb = resolveReplyReference({ message_id: 'plat-10' }, messages, 'zh-CN', summarize)
  assert.equal(withThumb.found, true)
  assert.equal(withThumb.rowId, 'row-10')
  assert.equal(withThumb.senderName, 'Alice')
  assert.equal(
    withThumb.thumbnailUrl,
    'https://multimedia.nt.qq.com.cn/download?appid=1407&rkey=XYZ+123==&spec=720',
  )

  const textOnly = resolveReplyReference({ message_id: 'pm-11' }, messages, 'zh-CN', summarize)
  assert.equal(textOnly.found, true)
  assert.equal(textOnly.thumbnailUrl, null)

  const unloaded = resolveReplyReference({ message_id: 'pm-old' }, messages, 'zh-CN', summarize)
  assert.equal(unloaded.found, false)
  assert.equal(unloaded.messageId, 'pm-old')
  assert.equal(unloaded.thumbnailUrl, null)
})

// --- 3. @Mention name resolution & role map ---
test('buildMemberNameMap, buildMemberRoleMap, and resolveMentionName resolve numeric IDs to member names', () => {
  const members = [
    { user_id: 3220300337, nickname: '小智', card: '群主小智', role: 'owner' },
    { uid: '20002', nickname: 'Alice', role: 'admin' },
    { id: '30003', name: 'Charlie', role: 'member' },
  ]
  const messages = [
    { id: '1', sender: { id: '3220300337', name: '旧名字' }, content: [], timestamp: 1 },
    { id: '2', sender: { id: '40004', name: '路人甲' }, content: [], timestamp: 2 },
    { id: '3', outgoing: true, sender: { id: '99999', name: 'Bot' }, content: [], timestamp: 3 },
  ]

  const nameMap = buildMemberNameMap(members, messages)
  assert.equal(nameMap.get('3220300337'), '群主小智', 'group card takes precedence over message sender name')
  assert.equal(nameMap.get('20002'), 'Alice')
  assert.equal(nameMap.get('30003'), 'Charlie')
  assert.equal(nameMap.get('40004'), '路人甲', 'fallback to senders seen in channelMessages')
  assert.equal(nameMap.has('99999'), false, 'outgoing self sender is skipped')

  const roleMap = buildMemberRoleMap(members)
  assert.equal(roleMap.get('3220300337'), 'owner')
  assert.equal(roleMap.get('20002'), 'admin')
  assert.equal(roleMap.has('30003'), false)

  // Raw numeric target with absent or identical explicit name resolves via map
  assert.equal(resolveMentionName('3220300337', '', nameMap), '群主小智')
  assert.equal(resolveMentionName('3220300337', '3220300337', nameMap), '群主小智')
  // Explicit distinct name is preserved
  assert.equal(resolveMentionName('3220300337', '特别备注', nameMap), '特别备注')
  // Unknown target falls back to target
  assert.equal(resolveMentionName('55555', '', nameMap), '55555')
})

test('MessageBody renders @nickname from MemberNameProvider with title={target} and unloaded quote hint', async () => {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  const { MessageBody, MemberNameProvider, ReplyProvider } = compileTsx(source, {
    'lucide-react': new Proxy({}, { get: (_t, key) => (props) => createElement('span', { ...props, 'data-icon': String(key) }) }),
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (m, v) => translate('zh-CN', m, v) }) },
    '../../i18n/locale.mjs': { translate },
    '@zhin.js/console-ui': {
      Button: 'button',
      Dialog: ({ open, children }) => (open ? children : null),
      DialogContent: 'div',
      DialogDescription: 'div',
      DialogHeader: 'div',
      DialogTitle: 'div',
    },
    '@zhin.js/client': {
      MarkdownContent: 'div',
      pickMediaRawUrl: () => undefined,
      resolveMediaSrc: () => undefined,
    },
    './media-source.mjs': mediaSource,
    './forward-history-model.mjs': {
      extractForwardMeta,
      normalizeForwardResponse: () => [],
    },
    './rich-segments-model.mjs': richSegmentsModel,
    './media-thumbnail-url.mjs': mediaThumbnailUrl,
    './qq-image-url.mjs': qqImageUrl,
    '../../utils/console-rpc': { requestConsole: async () => ({}) },
  })

  const memberNameMap = new Map([['3220300337', '小智']])
  const html = renderToStaticMarkup(
    createElement(
      MemberNameProvider,
      { memberNameMap },
      createElement(
        ReplyProvider,
        { messages: [], onJumpToMessage: () => {} },
        createElement(MessageBody, {
          content: [
            { type: 'reply', data: { message_id: 'old-999', senderName: 'Bob', summary: '很早之前的消息' } },
            { type: 'mention', data: { target: '3220300337' } },
            { type: 'text', data: { text: ' 收到！' } },
          ],
        }),
      ),
    ),
  )

  assert.match(html, /title="3220300337"[^>]*>@小智<\/span>/)
  assert.match(html, /im-reference-card--unloaded/)
  assert.match(html, /原消息在更早记录中/)
  assert.match(html, /im-inline-run/)
})

// --- 4. Consecutive message grouping (3-minute window) & standalone image detection ---
test('continuationFlags groups same-sender messages within 3 minutes and breaks beyond 3 minutes', () => {
  assert.equal(CONTINUATION_WINDOW_MS, 3 * 60 * 1000)
  const base = Date.UTC(2026, 5, 1, 12, 0, 0)
  const day = (ts) => new Date(ts).toISOString().slice(0, 10)

  const flags = continuationFlags(
    [
      { sender: { id: 'u1' }, timestamp: base },
      { sender: { id: 'u1' }, timestamp: base + 60 * 1000 }, // +1m -> grouped
      { sender: { id: 'u1' }, timestamp: base + 4 * 60 * 1000 }, // +3m from prev -> grouped (exact boundary)
      { sender: { id: 'u1' }, timestamp: base + 7 * 60 * 1000 + 1000 }, // +3m01s -> new group
      { sender: { id: 'u2' }, timestamp: base + 7 * 60 * 1000 + 5000 }, // different sender -> new group
    ],
    day,
  )

  assert.deepEqual(flags, [false, true, true, false, false])
})

test('isImageOnlyContent detects standalone image bubbles cleanly', () => {
  assert.equal(isImageOnlyContent([{ type: 'image', data: { url: 'https://example.com/1.png' } }]), true)
  assert.equal(
    isImageOnlyContent([
      { type: 'text', data: { text: '   ' } },
      { type: 'image', data: { url: 'https://example.com/1.png' } },
    ]),
    true,
  )
  assert.equal(
    isImageOnlyContent([
      { type: 'image', data: { url: 'https://example.com/1.png' } },
      { type: 'text', data: { text: '附言' } },
    ]),
    false,
  )
  assert.equal(isImageOnlyContent([{ type: 'image', data: {} }]), false, 'unsaved history placeholder keeps bubble frame')
  assert.equal(isImageOnlyContent([]), false)
})

// --- 5. End-to-end wiring checks ---
test('endpoint-detail wires MediaProxyProvider, MemberNameProvider, avatars, role badges, and jump pulse', async () => {
  const indexSrc = await read('pages/endpoint-detail/index.tsx')
  assert.match(indexSrc, /<MediaProxyProvider adapter=\{adapter\} endpointId=\{endpointId\}>/)
  assert.match(indexSrc, /<MemberNameProvider memberNameMap=\{memberNameMap\}>/)
  assert.match(indexSrc, /platformMessageId/)

  const bodySrc = await read('pages/endpoint-detail/MessageBody.tsx')
  assert.match(bodySrc, /endpoint\.proxy_media/)
  assert.match(bodySrc, /im-image-skeleton/)
  assert.match(bodySrc, /im-reference-thumb/)
  assert.match(bodySrc, /im-reference-card--unloaded/)

  const rowSrc = await read('pages/endpoint-detail/ChatMessageRow.tsx')
  assert.match(rowSrc, /im-message-row--highlighted/)
  assert.match(rowSrc, /im-message-avatar/)
  assert.match(rowSrc, /im-meta-role--owner/)
  assert.match(rowSrc, /im-meta-role--admin/)
  assert.match(rowSrc, /im-bubble--media-only/)
  assert.match(rowSrc, /data-platform-message-id=/)
})
