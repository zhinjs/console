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
import * as richSegmentsModel from '../console-ui/src/pages/endpoint-detail/rich-segments-model.mjs'
import * as mediaThumbnailUrl from '../console-ui/src/pages/endpoint-detail/media-thumbnail-url.mjs'
import { readRendering, renderingLabels } from '../console-ui/src/pages/endpoint-detail/rendering-diagnostics.mjs'

const require = createRequire(import.meta.url)
const {
  extractCardMeta, extractMusicMeta, fileTypeBadge, formatSegmentFileSize, isStandaloneCardContent, urlDomain,
} = richSegmentsModel

async function loadMessageBody() {
  const code = await readFile(new URL('../console-ui/src/pages/endpoint-detail/MessageBody.tsx', import.meta.url), 'utf8')
  const mocks = {
    'lucide-react': new Proxy({}, { get: (_t, key) => (props) => createElement('span', { ...props, 'data-icon': String(key) }) }),
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (m, v) => translate('zh-CN', m, v) }) },
    '../../i18n/locale.mjs': { translate },
    '@zhin.js/console-ui': { Button: 'button', Dialog: ({ open, children }) => (open ? children : null), DialogContent: 'div', DialogDescription: 'div', DialogHeader: 'div', DialogTitle: 'div' },
    '@zhin.js/client': { MarkdownContent: 'div', pickMediaRawUrl: () => undefined, resolveMediaSrc: () => undefined },
    './media-source.mjs': mediaSource,
    './forward-history-model.mjs': { extractForwardMeta, normalizeForwardResponse: () => [] },
    './rich-segments-model.mjs': richSegmentsModel,
    './media-thumbnail-url.mjs': mediaThumbnailUrl,
    '../../utils/console-rpc': { requestConsole: async () => ({}) },
  }
  const module = { exports: {} }
  const output = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', output)((name) => (Object.hasOwn(mocks, name) ? mocks[name] : require(name)), module, module.exports)
  return module.exports
}

const song = {
  type: 'share',
  data: { title: '晴天', artist: '周杰伦', description: '周杰伦', platform: 'qq', url: 'https://y.qq.com/song/1', audio: 'https://music.example/1.mp3', image: 'https://music.example/c.jpg' },
}

test('a share that names a song is read as music with its service', () => {
  assert.deepEqual(extractMusicMeta(song.data), { artist: '周杰伦', audio: 'https://music.example/1.mp3', platform: 'QQ音乐' })
  assert.deepEqual(extractMusicMeta({ title: 'x', artist: 'Y', url: 'https://www.music.example/a' }), { artist: 'Y', audio: null, platform: 'music.example' })
  assert.equal(extractMusicMeta({ title: '文章', url: 'https://zhin.dev/blog' }), null)
  assert.equal(extractMusicMeta({ title: 'x', audio: 'javascript:alert(1)' }), null, 'an unsafe audio address is not a song')
  assert.equal(extractCardMeta({ title: 'Docs', url: 'https://www.zhin.dev/docs' }).domain, 'zhin.dev')
  assert.equal(urlDomain('ftp://x'), '')
})

test('file sizes and type badges read like a chat client', () => {
  assert.equal(formatSegmentFileSize(482133), '470.8 KB')
  assert.equal(formatSegmentFileSize('482133'), '470.8 KB')
  assert.equal(formatSegmentFileSize(512), '512 B')
  assert.equal(formatSegmentFileSize(3 * 1024 ** 3), '3 GB')
  assert.equal(formatSegmentFileSize('2.3 MB'), '2.3 MB')
  assert.equal(formatSegmentFileSize(undefined), '')
  assert.deepEqual(fileTypeBadge('十二月运行报告.pdf'), { label: 'PDF', tone: 'red' })
  assert.deepEqual(fileTypeBadge('data.XLSX'), { label: 'XLSX', tone: 'green' })
  assert.deepEqual(fileTypeBadge('README'), { label: '', tone: 'gray' })
})

test('a lone card stands without a bubble; a card with words around it keeps one', () => {
  assert.equal(isStandaloneCardContent([song]), true)
  assert.equal(isStandaloneCardContent([{ type: 'text', data: { text: '' } }, { type: 'file', data: {} }]), true)
  assert.equal(isStandaloneCardContent([{ type: 'text', data: { text: '听听' } }, song]), false)
  assert.equal(isStandaloneCardContent([song, song]), false)
  assert.equal(isStandaloneCardContent([{ type: 'image', data: {} }]), false)
})

test('a music share renders as a music card with a play control and its service', async () => {
  const { MessageBody, messageContentSummary } = await loadMessageBody()
  const html = renderToStaticMarkup(createElement(MessageBody, { content: [song] }))
  assert.match(html, /class="im-music-card im-music-card--link"/)
  assert.match(html, /href="https:\/\/y\.qq\.com\/song\/1"/)
  assert.doesNotMatch(html, /<a[^>]*>(?:(?!<\/a>).)*<button/s, 'the play button is never inside the link')
  assert.match(html, /aria-label="播放 晴天"/)
  assert.match(html, /QQ音乐/)
  assert.match(html, /周杰伦/)
  assert.equal(messageContentSummary([song]), '[音乐] 晴天 - 周杰伦')
})

test('a OneBot music segment is a music card too', async () => {
  const { MessageBody, messageContentSummary } = await loadMessageBody()
  const segment = { type: 'music', data: { type: '163', id: '28949444' } }
  const html = renderToStaticMarkup(createElement(MessageBody, { content: [segment] }))
  assert.match(html, /im-music-card/)
  assert.match(html, /网易云音乐/)
  assert.equal(messageContentSummary([segment]), '[音乐]')
})

test('an inline file is downloaded under its name instead of opened', async () => {
  const { MessageBody } = await loadMessageBody()
  const html = renderToStaticMarkup(createElement(MessageBody, { content: [{ type: 'file', data: { name: 'a.txt', url: 'data:text/plain;base64,aGk=' } }] }))
  assert.match(html, /download="a\.txt"/)
})

test('a link share shows its title, summary beside a thumbnail and the site', async () => {
  const { MessageBody } = await loadMessageBody()
  const html = renderToStaticMarkup(createElement(MessageBody, { content: [{ type: 'share', data: { title: 'Zhin 2.0', description: '十项变化', url: 'https://www.zhin.dev/blog', image: 'https://zhin.dev/c.png' } }] }))
  assert.match(html, /im-share-card--compact/)
  assert.match(html, /im-share-card-cover--thumb/)
  assert.match(html, /zhin\.dev<\/span>/)
})

test('dice and rock-paper-scissors show the thrown face, not an unknown segment', async () => {
  const { MessageBody, messageContentSummary } = await loadMessageBody()
  const html = renderToStaticMarkup(createElement(MessageBody, { content: [{ type: 'dice', data: { result: 5 } }, { type: 'rps', data: { result: 2 } }] }))
  assert.match(html, /aria-label="骰子：5 点"/)
  assert.match(html, /⚄/)
  assert.match(html, /✌️/)
  assert.doesNotMatch(html, /未识别消息类型/)
  assert.equal(messageContentSummary([{ type: 'dice', data: { result: 5 } }]), '[骰子]')
})

test('a degraded delivery is explained in the rendering diagnostics', () => {
  assert.deepEqual(readRendering({ forms: ['image', 'text'], fallbacks: ['segment_degraded'] }), { forms: ['image', 'text'], fallbacks: ['segment_degraded'] })
  assert.deepEqual(renderingLabels({ forms: ['text'], fallbacks: ['segment_degraded'] }).fallbacks, ['平台不支持的消息段已换成最接近的形式'])
  assert.deepEqual(renderingLabels({ forms: ['text'], fallbacks: ['segment_degraded'] }, 'en').fallbacks, ['Segments the platform cannot send were sent in their closest form'])
})
