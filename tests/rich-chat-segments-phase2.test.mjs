import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as mediaSource from '../console-ui/src/pages/endpoint-detail/media-source.mjs'
import { extractForwardMeta, normalizeForwardEntry } from '../console-ui/src/pages/endpoint-detail/forward-history-model.mjs'
import * as richSegmentsModel from '../console-ui/src/pages/endpoint-detail/rich-segments-model.mjs'
import {
  MAX_LOCAL_ATTACHMENT_BYTES,
  buildTextAndMentionSegments,
  classifyFileAttachmentType,
  extractCardMeta,
  extractReplyMessageId,
  filterMentionCandidates,
  findActiveMentionQuery,
  formatFileSize,
  formatRecordingDuration,
  isAttachmentTooLarge,
  resolveMentionName,
  resolveReplyReference,
  safeExternalUrl,
} from '../console-ui/src/pages/endpoint-detail/rich-segments-model.mjs'
import * as mediaThumbnailUrl from '../console-ui/src/pages/endpoint-detail/media-thumbnail-url.mjs'
import * as qqImageUrl from '../console-ui/src/pages/endpoint-detail/qq-image-url.mjs'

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
  new Function('require', 'module', 'exports', output)(
    (name) => (Object.hasOwn(mocks, name) ? mocks[name] : require(name)),
    module,
    module.exports,
  )
  return module.exports
}

// --- 1. Mention rendering & messageContentSummary ---
test('messageContentSummary formats mention, at, @all, share, and card segments cleanly', async () => {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  const { messageContentSummary } = compileTsx(source, {
    react: {
      createContext: () => ({ Provider: 'Provider' }),
      useContext: () => null,
      useEffect: () => {},
      useMemo: (fn) => fn(),
      useRef: () => ({ current: null }),
      useState: (v) => [v, () => {}],
    },
    'lucide-react': new Proxy({}, { get: (_t, key) => key }),
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (m, v) => translate('zh-CN', m, v) }) },
    '../../i18n/locale.mjs': { translate },
    '@zhin.js/console-ui': {
      Button: 'button',
      Dialog: 'Dialog',
      DialogContent: 'DialogContent',
      DialogDescription: 'DialogDescription',
      DialogHeader: 'DialogHeader',
      DialogTitle: 'DialogTitle',
    },
    '@zhin.js/client': {
      MarkdownContent: 'MarkdownContent',
      pickMediaRawUrl: () => undefined,
      resolveMediaSrc: () => undefined,
    },
    './media-source.mjs': {
      historyMediaKind: () => null,
      isUnsavedHistoryMedia: () => false,
      pickMessageMediaRaw: () => undefined,
      unsavedHistoryMediaLabel: () => '',
    },
    './forward-history-model.mjs': {
      extractForwardMeta: () => ({ title: '', inlineEntries: [], previewLines: [] }),
      normalizeForwardResponse: () => [],
    },
    './rich-segments-model.mjs': richSegmentsModel,
    './media-thumbnail-url.mjs': mediaThumbnailUrl,
    './qq-image-url.mjs': qqImageUrl,
    '../../utils/console-rpc': { requestConsole: async () => ({}) },
  })

  assert.equal(
    messageContentSummary([
      { type: 'mention', data: { target: '10001', name: 'Alice' } },
      { type: 'text', data: { text: '你好' } },
    ]),
    '@Alice 你好',
  )
  assert.equal(
    messageContentSummary([{ type: 'mention', data: { target: 'all' } }], 80, 'zh-CN'),
    '@全体成员',
  )
  assert.equal(
    messageContentSummary([{ type: 'mention', data: { target: 'all' } }], 80, 'en'),
    '@Everyone',
  )
  assert.equal(
    messageContentSummary([{ type: 'at', data: { qq: '20002' } }]),
    '@20002',
  )
  assert.equal(
    messageContentSummary([{ type: 'share', data: { title: 'Zhin.js 发布说明' } }], 80, 'zh-CN'),
    '[卡片] Zhin.js 发布说明',
  )
  assert.equal(
    messageContentSummary([{ type: 'card', data: { title: 'Release Notes' } }], 80, 'en'),
    '[Card] Release Notes',
  )
  assert.equal(
    messageContentSummary([{ type: 'card', data: {} }], 80, 'zh-CN'),
    '[卡片]',
  )
})

test('MessageBody handles both mention and at segments, share/card, and video/audio playback fallbacks', async () => {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  assert.match(source, /if \(seg\.type === 'mention' \|\| seg\.type === 'at'\)/)
  assert.match(source, /if \(seg\.type === 'share' \|\| seg\.type === 'card' \|\| seg\.type === 'music'\) return <CardSegment seg=\{seg\} \/>/)
  assert.match(source, /im-media-error-fallback/)
  assert.match(source, /onError=\{\(\) => setFailed\(true\)\}/)
  assert.match(source, /im-reference-card--clickable/)

  // Every <img> in MessageBody must set referrerPolicy="no-referrer" to avoid CDN hotlink 403s
  const imgTags = source.match(/<img\b[\s\S]*?\/>/g) ?? []
  assert.ok(imgTags.length >= 4, `expected at least 4 <img> tags in MessageBody, found ${imgTags.length}`)
  for (const tag of imgTags) {
    assert.match(tag, /referrerPolicy="no-referrer"/, `missing referrerPolicy="no-referrer" on ${tag}`)
  }

  // FaceSegment cycles through apng -> png -> gif and falls back to readable text
  assert.match(source, /function FaceSegment/)
  assert.match(source, /https:\/\/face\.viki\.moe\/apng\/\$\{id\}\.png/)
  assert.match(source, /https:\/\/face\.viki\.moe\/png\/\$\{id\}\.png/)
  assert.match(source, /https:\/\/face\.viki\.moe\/gif\/\$\{id\}\.gif/)
  assert.match(source, /im-face-fallback/)
})

// --- 2. Mention autocomplete & canonical mention segment builder ---
test('findActiveMentionQuery detects active @query and ignores email / whitespace / legacy [@]', () => {
  assert.deepEqual(findActiveMentionQuery('@', 1), { start: 0, end: 1, query: '' })
  assert.deepEqual(findActiveMentionQuery('hello @ali', 10), { start: 6, end: 10, query: 'ali' })
  assert.deepEqual(findActiveMentionQuery('你好@张三', 5), { start: 2, end: 5, query: '张三' })
  assert.equal(findActiveMentionQuery('user@example.com', 16), null)
  assert.equal(findActiveMentionQuery('[@Alice]', 7), null)
  assert.equal(findActiveMentionQuery('@Alice hi', 9), null)
})

test('filterMentionCandidates includes @all and filters members by name or uid', () => {
  const members = [
    { uid: '10001', name: 'Alice', role: 'owner' },
    { uid: '10002', name: 'Bob', role: 'admin' },
    { uid: '20003', name: '张三', role: 'member' },
  ]
  const all = filterMentionCandidates(members, '')
  assert.equal(all.length, 4)
  assert.equal(all[0].uid, 'all')
  assert.equal(all[0].isAll, true)

  const byName = filterMentionCandidates(members, 'bob')
  assert.deepEqual(byName.map((m) => m.uid), ['10002'])

  const byUid = filterMentionCandidates(members, '20003')
  assert.deepEqual(byUid.map((m) => m.uid), ['20003'])

  const byAll = filterMentionCandidates(members, '全体')
  assert.deepEqual(byAll.map((m) => m.uid), ['all'])
})

test('buildTextAndMentionSegments emits canonical mention segments with numeric uid target', () => {
  const parseBase = (chunk) => [{ type: 'text', data: { text: chunk } }]
  const pending = [
    { target: '10001', name: 'Alice' },
    { target: '10002', name: 'Alice Smith' },
    { target: 'all', name: '全体成员' },
  ]

  const segments = buildTextAndMentionSegments(
    'Hi @Alice Smith and @Alice and @全体成员!',
    pending,
    parseBase,
  )
  assert.deepEqual(segments, [
    { type: 'text', data: { text: 'Hi ' } },
    { type: 'mention', data: { target: '10002', name: 'Alice Smith' } },
    { type: 'text', data: { text: ' and ' } },
    { type: 'mention', data: { target: '10001', name: 'Alice' } },
    { type: 'text', data: { text: ' and ' } },
    { type: 'mention', data: { target: 'all', name: '全体成员' } },
    { type: 'text', data: { text: '!' } },
  ])

  // Deleted mentions are not emitted
  const afterDelete = buildTextAndMentionSegments('just plain text', pending, parseBase)
  assert.deepEqual(afterDelete, [{ type: 'text', data: { text: 'just plain text' } }])
})

// --- 3. Reply local lookup resolution & jump helper ---
test('resolveReplyReference resolves sender and summary from local channelMessages', () => {
  const messages = [
    {
      id: 'row-1',
      messageId: 'pm-101',
      sender: { id: 'u1', name: 'Alice' },
      content: [{ type: 'text', data: { text: '今晚八点开会' } }],
    },
    {
      id: 'row-2',
      messageId: 'pm-102',
      outgoing: true,
      sender: { id: 'self', name: 'Bot' },
      content: [{ type: 'image', data: { url: 'https://example.com/a.png' } }],
    },
  ]

  const summarize = (content) =>
    content.map((s) => (s.type === 'text' ? s.data?.text : `[${s.type}]`)).join(' ')

  const resolved1 = resolveReplyReference({ message_id: 'pm-101' }, messages, 'zh-CN', summarize)
  assert.equal(resolved1.found, true)
  assert.equal(resolved1.messageId, 'pm-101')
  assert.equal(resolved1.rowId, 'row-1')
  assert.equal(resolved1.senderName, 'Alice')
  assert.equal(resolved1.summary, '今晚八点开会')

  const resolved2 = resolveReplyReference({ id: 'pm-102' }, messages, 'zh-CN', summarize)
  assert.equal(resolved2.found, true)
  assert.equal(resolved2.senderName, '我')
  assert.equal(resolved2.summary, '[image]')

  // Explicit fields take precedence over fallback
  const explicit = resolveReplyReference(
    { message_id: 'pm-999', senderName: 'Carol', summary: '已缓存摘要' },
    messages,
    'zh-CN',
    summarize,
  )
  assert.equal(explicit.found, false)
  assert.equal(explicit.senderName, 'Carol')
  assert.equal(explicit.summary, '已缓存摘要')
  assert.equal(extractReplyMessageId({ message_id: 'pm-999' }), 'pm-999')
})

// --- 4. Card metadata & URL safety ---
test('extractCardMeta parses rich card fields and filters unsafe URLs', () => {
  const meta = extractCardMeta({
    title: 'Zhin.js 1.11',
    subtitle: 'Release Announcement',
    description: 'Full rich segments support',
    image: 'https://example.com/cover.png',
    url: 'https://zhin.js.org',
    source: 'GitHub',
    fields: [
      { label: 'Version', value: '1.11.0' },
      { name: 'License', text: 'MIT' },
    ],
  })
  assert.equal(meta.title, 'Zhin.js 1.11')
  assert.equal(meta.subtitle, 'Release Announcement')
  assert.equal(meta.description, 'Full rich segments support')
  assert.equal(meta.image, 'https://example.com/cover.png')
  assert.equal(meta.url, 'https://zhin.js.org')
  assert.equal(meta.source, 'GitHub')
  assert.deepEqual(meta.fields, [
    { label: 'Version', value: '1.11.0' },
    { label: 'License', value: 'MIT' },
  ])

  assert.equal(safeExternalUrl('javascript:alert(1)'), null)
  assert.equal(safeExternalUrl('data:text/html,<h1>hi</h1>'), null)
  assert.equal(safeExternalUrl('https://zhin.js.org'), 'https://zhin.js.org')
})

// --- 5. MIME-based attachment classification & size/duration helpers ---
test('classifyFileAttachmentType classifies image/video/audio/file by MIME and filename fallback', () => {
  assert.equal(classifyFileAttachmentType({ type: 'image/png', name: 'a.bin' }), 'image')
  assert.equal(classifyFileAttachmentType({ type: 'video/mp4', name: 'clip.bin' }), 'video')
  assert.equal(classifyFileAttachmentType({ type: 'audio/webm;codecs=opus', name: 'voice.bin' }), 'audio')
  assert.equal(classifyFileAttachmentType({ type: '', name: 'movie.mov' }), 'video')
  assert.equal(classifyFileAttachmentType({ type: '', name: 'record.silk' }), 'audio')
  assert.equal(classifyFileAttachmentType({ type: 'application/pdf', name: 'doc.pdf' }), 'file')

  assert.equal(isAttachmentTooLarge({ size: MAX_LOCAL_ATTACHMENT_BYTES }), false)
  assert.equal(isAttachmentTooLarge({ size: MAX_LOCAL_ATTACHMENT_BYTES + 1 }), true)
  assert.equal(formatFileSize(512), '512 B')
  assert.equal(formatFileSize(2048), '2 KB')
  assert.equal(formatFileSize(3 * 1024 * 1024), '3 MB')
  assert.equal(formatRecordingDuration(3), '00:03')
  assert.equal(formatRecordingDuration(125), '02:05')
})

test('endpoint-detail wires local video/audio pickers, voice recorder, mention popover, and ReplyProvider', async () => {
  const indexSrc = await read('pages/endpoint-detail/index.tsx')
  assert.match(indexSrc, /<ReplyProvider messages=\{channelMessages\} onJumpToMessage=\{handleJumpToMessage\}>/)
  assert.match(indexSrc, /<ComposerMentionPopover/)
  assert.match(indexSrc, /<ComposerVoiceRecorder/)
  assert.match(indexSrc, /accept="video\/\*"/)
  assert.match(indexSrc, /accept="audio\/\*"/)

  const menuSrc = await read('pages/endpoint-detail/ComposerAttachmentMenu.tsx')
  assert.match(menuSrc, /本地视频/)
  assert.match(menuSrc, /本地音频/)

  const rowSrc = await read('pages/endpoint-detail/ChatMessageRow.tsx')
  assert.match(rowSrc, /data-message-id=/)
  assert.match(rowSrc, /is-jump-highlight/)
  assert.match(rowSrc, /onMention/)
})

// --- 6. FileSegment canonical media URL & inline forward actor ---
test('FileSegment renders download link for canonical data.media url and legacy url', async () => {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  const { MessageBody } = compileTsx(source, {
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

  const canonicalHtml = renderToStaticMarkup(
    createElement(MessageBody, {
      content: [
        {
          type: 'file',
          data: {
            name: 'report.pdf',
            media: { kind: 'url', value: 'https://example.com/report.pdf' },
          },
        },
      ],
    }),
  )
  assert.match(canonicalHtml, /report\.pdf/)
  assert.match(canonicalHtml, /<a[^>]+href="https:\/\/example\.com\/report\.pdf"[^>]*class="im-file-card im-file-card--link"/)

  const legacyHtml = renderToStaticMarkup(
    createElement(MessageBody, {
      content: [
        {
          type: 'file',
          data: {
            name: 'notes.txt',
            url: 'https://example.com/notes.txt',
          },
        },
      ],
    }),
  )
  assert.match(legacyHtml, /<a[^>]+href="https:\/\/example\.com\/notes\.txt"[^>]*class="im-file-card im-file-card--link"/)

  const localPathHtml = renderToStaticMarkup(
    createElement(MessageBody, {
      content: [
        {
          type: 'file',
          data: {
            name: 'secret.txt',
            media: { kind: 'path', value: '/tmp/secret.txt' },
          },
        },
      ],
    }),
  )
  assert.match(localPathHtml, /secret\.txt/)
  assert.doesNotMatch(localPathHtml, /im-file-card--link|href=/)
})

test('normalizeForwardEntry preserves sender name and ID from inline actor field', () => {
  const entry = normalizeForwardEntry({
    id: 'fwd-1',
    actor: { id: 'u1', displayName: '小智' },
    segments: [{ type: 'text', data: { text: '你好' } }],
  })
  assert.equal(entry.senderId, 'u1')
  assert.equal(entry.senderName, '小智')
  assert.deepEqual(entry.content, [{ type: 'text', data: { text: '你好' } }])

  const nameFallback = normalizeForwardEntry({
    actor: { id: 'u2', name: 'Alice' },
    segments: [{ type: 'text', data: { text: 'hi' } }],
  })
  assert.equal(nameFallback.senderId, 'u2')
  assert.equal(nameFallback.senderName, 'Alice')

  const idFallback = normalizeForwardEntry({
    actor: { id: 'u3' },
    segments: [{ type: 'text', data: { text: 'hey' } }],
  })
  assert.equal(idFallback.senderId, 'u3')
  assert.equal(idFallback.senderName, 'u3')

  const meta = extractForwardMeta({
    title: '转发记录',
    entries: [
      { actor: { id: 'u1', displayName: '小智' }, segments: [{ type: 'text', data: { text: '收到' } }] },
    ],
  })
  assert.deepEqual(meta.previewLines, ['小智: 收到'])
})
