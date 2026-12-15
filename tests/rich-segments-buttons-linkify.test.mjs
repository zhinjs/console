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

const require = createRequire(import.meta.url)
const read = (path) => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

async function loadMessageBody(locale = 'zh-CN') {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  const module = { exports: {} }
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText

  const mocks = {
    'lucide-react': new Proxy({}, { get: (_t, key) => (props) => createElement('svg', { 'data-icon': String(key), ...props }) }),
    '../../i18n': { useI18n: () => ({ locale, t: (m, v) => translate(locale, m, v) }) },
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
      MarkdownContent: ({ text }) => createElement('div', { className: 'zhin-markdown' }, text),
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
    '../../utils/console-rpc': { requestConsole: async () => ({}) },
  }

  const localRequire = (specifier) => (Object.hasOwn(mocks, specifier) ? mocks[specifier] : require(specifier))
  new Function('require', 'module', 'exports', output)(localRequire, module, module.exports)
  return module.exports
}

// --- 1. tokenizeTextLinks ---
test('tokenizeTextLinks detects HTTP/HTTPS URLs, strips trailing ASCII/CJK punctuation, and preserves balanced parens', () => {
  assert.deepEqual(richSegmentsModel.tokenizeTextLinks('查看 https://example.com/docs，谢谢！'), [
    { type: 'text', value: '查看 ' },
    { type: 'link', href: 'https://example.com/docs', label: 'https://example.com/docs' },
    { type: 'text', value: '，谢谢！' },
  ])

  assert.deepEqual(
    richSegmentsModel.tokenizeTextLinks('Wiki: (https://en.wikipedia.org/wiki/Foo_(bar)).'),
    [
      { type: 'text', value: 'Wiki: (' },
      {
        type: 'link',
        href: 'https://en.wikipedia.org/wiki/Foo_(bar)',
        label: 'https://en.wikipedia.org/wiki/Foo_(bar)',
      },
      { type: 'text', value: ').' },
    ],
  )

  assert.deepEqual(
    richSegmentsModel.tokenizeTextLinks('See http://localhost:8068/health?ok=1! and https://zhin.dev/a[0].'),
    [
      { type: 'text', value: 'See ' },
      { type: 'link', href: 'http://localhost:8068/health?ok=1', label: 'http://localhost:8068/health?ok=1' },
      { type: 'text', value: '! and ' },
      { type: 'link', href: 'https://zhin.dev/a[0]', label: 'https://zhin.dev/a[0]' },
      { type: 'text', value: '.' },
    ],
  )
})

test('tokenizeTextLinks never linkifies javascript:, data:, vbscript:, or malformed schemes', () => {
  const unsafeSamples = [
    'javascript:alert(1)',
    'javascript:https://evil.example/xss',
    'data:text/html,https://evil.example',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'http://',
    'foohttp://example.com',
  ]
  for (const sample of unsafeSamples) {
    const tokens = richSegmentsModel.tokenizeTextLinks(sample)
    assert.equal(
      tokens.some((t) => t.type === 'link'),
      false,
      `expected no link token for ${sample}, got ${JSON.stringify(tokens)}`,
    )
  }
})

test('MessageBody renders safe auto-linked URLs with im-inline-link and keeps inline code untouched', async () => {
  const { MessageBody } = await loadMessageBody('zh-CN')
  const html = renderToStaticMarkup(
    createElement(MessageBody, {
      content: [
        {
          type: 'text',
          data: {
            text: '文档：https://en.wikipedia.org/wiki/Foo_(bar)，代码 `https://not-a-link.example` 与 javascript:alert(1)',
          },
        },
      ],
    }),
  )
  assert.match(
    html,
    /<a href="https:\/\/en\.wikipedia\.org\/wiki\/Foo_\(bar\)" target="_blank" rel="noreferrer" class="im-inline-link im-message-link">https:\/\/en\.wikipedia\.org\/wiki\/Foo_\(bar\)<\/a>，代码/,
  )
  assert.match(html, /<code class="im-inline-code">https:\/\/not-a-link\.example<\/code>/)
  assert.doesNotMatch(html, /href="javascript:/)
})

// --- 2. Interactive Button Groups ---
test('extractButtonRows normalizes single buttons, 2D rows, Telegram inline_keyboard, QQ rows, and Discord styles', () => {
  const single = richSegmentsModel.extractButtonRows({
    type: 'button',
    data: { label: '确认', style: 'primary', callbackData: 'confirm:1' },
  })
  assert.deepEqual(single, [
    [{ id: 'confirm:1', label: '确认', variant: 'primary', url: null, callbackData: 'confirm:1', disabled: false }],
  ])

  const telegram = richSegmentsModel.extractButtonRows({
    type: 'keyboard',
    data: {
      inline_keyboard: [
        [{ text: '官网', url: 'https://zhin.dev' }, { text: '取消', callback_data: 'cancel', style: 'danger' }],
        [{ text: '禁用项', callback_data: 'noop', disabled: true }],
      ],
    },
  })
  assert.equal(telegram.length, 2)
  assert.equal(telegram[0][0].variant, 'link')
  assert.equal(telegram[0][0].url, 'https://zhin.dev')
  assert.equal(telegram[0][1].variant, 'danger')
  assert.equal(telegram[1][0].disabled, true)

  // QQ official keyboard shape: rows: [{ buttons: [{ render_data, action }] }]
  const qq = richSegmentsModel.extractButtonRows({
    type: 'buttons',
    data: {
      rows: [
        {
          buttons: [
            { id: 'b1', render_data: { label: '打开文档', style: 1 }, action: { type: 0, data: 'https://zhin.dev/docs' } },
            { id: 'b2', render_data: { label: '恶意链接' }, action: { type: 0, data: 'javascript:alert(1)' } },
          ],
        },
      ],
    },
  })
  assert.equal(qq.length, 1)
  assert.equal(qq[0][0].url, 'https://zhin.dev/docs')
  assert.equal(qq[0][0].variant, 'primary')
  assert.equal(qq[0][1].url, null)

  // Discord action_row numeric styles
  const discord = richSegmentsModel.extractButtonRows({
    type: 'action_row',
    data: {
      components: [
        { label: 'Approve', style: 1, custom_id: 'approve' },
        { label: 'Reject', style: 4, custom_id: 'reject' },
      ],
    },
  })
  assert.equal(discord[0][0].variant, 'primary')
  assert.equal(discord[0][1].variant, 'danger')
})

test('MessageBody groups consecutive standalone button segments into one wrapping row and summarizes cleanly', async () => {
  const { MessageBody, messageContentSummary } = await loadMessageBody('zh-CN')
  const content = [
    { type: 'text', data: { text: '请选择操作：' } },
    { type: 'button', data: { label: '确认', variant: 'primary', id: 'ok' } },
    { type: 'button', data: { label: '取消', variant: 'danger', id: 'cancel' } },
    { type: 'button', data: { label: '查看详情', url: 'https://zhin.dev/detail' } },
    { type: 'button', data: { label: '已失效', url: 'https://zhin.dev/old', disabled: true } },
  ]
  const html = renderToStaticMarkup(createElement(MessageBody, { content }))

  // Consecutive standalone `button` segments render in ONE im-button-group and ONE im-button-row
  assert.equal((html.match(/class="im-button-group"/g) ?? []).length, 1)
  assert.equal((html.match(/class="im-button-row"/g) ?? []).length, 1)
  assert.doesNotMatch(html, /im-unknown-segment/)
  assert.match(html, /im-action-btn--primary/)
  assert.match(html, /im-action-btn--danger/)
  assert.match(html, /<a href="https:\/\/zhin\.dev\/detail" target="_blank" rel="noreferrer" class="im-action-btn im-action-btn--link"/)
  assert.match(html, /<button type="button" disabled="" class="im-action-btn im-action-btn--link"/)

  // Summaries
  assert.equal(
    messageContentSummary([{ type: 'button', data: { label: '确认' } }], 80, 'zh-CN'),
    '[按钮] 确认',
  )
  assert.equal(
    messageContentSummary([{ type: 'button', data: { label: 'Confirm' } }], 80, 'en'),
    '[Button] Confirm',
  )
  assert.equal(
    messageContentSummary(
      [
        {
          type: 'button_group',
          data: { buttons: [{ label: '同意' }, { label: '拒绝' }] },
        },
      ],
      80,
      'zh-CN',
    ),
    '[按钮] 同意 / 拒绝',
  )
  assert.equal(
    messageContentSummary([{ type: 'buttons', data: {} }], 80, 'zh-CN'),
    '[按钮]',
  )
})

// --- 3. media-thumbnail-url.mjs ---
test('media-thumbnail-url rewrites QQNT, legacy QPic, and Discord CDN URLs while keeping arbitrary URLs intact', () => {
  // QQNT
  const qqnt = 'https://multimedia.nt.qq.com.cn/download?appid=1407&rkey=ABC+DEF==&spec=0'
  assert.equal(mediaThumbnailUrl.isRewritableMediaUrl(qqnt), true)
  assert.equal(
    mediaThumbnailUrl.getMediaThumbnailUrl(qqnt),
    'https://multimedia.nt.qq.com.cn/download?appid=1407&rkey=ABC+DEF==&spec=720',
  )
  assert.equal(mediaThumbnailUrl.getMediaOriginalUrl(mediaThumbnailUrl.getMediaThumbnailUrl(qqnt)), qqnt)

  // Legacy QPic
  const qpic = 'https://gchat.qpic.cn/gchatpic_new/123/456-789/0?term=2'
  assert.equal(
    mediaThumbnailUrl.getMediaThumbnailUrl(qpic),
    'https://gchat.qpic.cn/gchatpic_new/123/456-789/720?term=2',
  )
  assert.equal(mediaThumbnailUrl.getMediaOriginalUrl(mediaThumbnailUrl.getMediaThumbnailUrl(qpic)), qpic)

  // Discord CDN (preserves signed ex/is/hm query params)
  const discordSigned = 'https://cdn.discordapp.com/attachments/111/222/photo.png?ex=66a1&is=669f&hm=abc123'
  assert.equal(mediaThumbnailUrl.isRewritableMediaUrl(discordSigned), true)
  assert.equal(
    mediaThumbnailUrl.getMediaThumbnailUrl(discordSigned),
    'https://cdn.discordapp.com/attachments/111/222/photo.png?ex=66a1&is=669f&hm=abc123&width=720',
  )
  assert.equal(
    mediaThumbnailUrl.getMediaOriginalUrl(
      'https://media.discordapp.net/attachments/111/222/photo.webp?width=480&ex=66a1',
    ),
    'https://media.discordapp.net/attachments/111/222/photo.webp?ex=66a1',
  )
  // Non-image Discord attachments stay untouched
  const discordVideo = 'https://cdn.discordapp.com/attachments/111/222/clip.mp4?ex=66a1'
  assert.equal(mediaThumbnailUrl.isRewritableMediaUrl(discordVideo), false)
  assert.equal(mediaThumbnailUrl.getMediaThumbnailUrl(discordVideo), discordVideo)

  // Arbitrary URLs & data URLs pass through unchanged
  assert.equal(mediaThumbnailUrl.isRewritableMediaUrl('https://example.com/pic.jpg'), false)
  assert.equal(mediaThumbnailUrl.getMediaThumbnailUrl('https://example.com/pic.jpg'), 'https://example.com/pic.jpg')
  assert.equal(mediaThumbnailUrl.getMediaOriginalUrl('data:image/png;base64,AAA'), 'data:image/png;base64,AAA')

  // Thin backward-compatible wrapper qq-image-url.mjs still works
  assert.equal(qqImageUrl.getQqImageThumbnailUrl(qqnt), mediaThumbnailUrl.getMediaThumbnailUrl(qqnt))
  assert.equal(qqImageUrl.isQqImageUrl(discordSigned), false)
})

// --- 4. Card & Markdown bubble polish ---
test('CardSegment rewrites cover thumbnail via media-thumbnail-url and keeps referrerPolicy=no-referrer', async () => {
  const { MessageBody } = await loadMessageBody('zh-CN')
  const html = renderToStaticMarkup(
    createElement(MessageBody, {
      content: [
        {
          type: 'card',
          data: {
            title: 'Zhin Console',
            description: 'Rich card preview',
            image: 'https://cdn.discordapp.com/attachments/1/2/cover.png?ex=1',
            url: 'https://console.zhin.dev',
            source: 'Discord',
            fields: [{ label: 'Status', value: 'Active' }],
          },
        },
      ],
    }),
  )
  assert.match(html, /src="https:\/\/cdn\.discordapp\.com\/attachments\/1\/2\/cover\.png\?ex=1&amp;width=720"/)
  assert.match(html, /referrerPolicy="no-referrer"/i)
  assert.match(html, /im-share-card--link/)
  assert.match(html, /im-share-card-fields/)
})

test('im-workspace.css defines soft-card styles for buttons, inline links, cards, and bubble Markdown with zero hardcoded hex colors', async () => {
  const css = await read('im-workspace.css')
  assert.match(css, /\.im-button-group\b/)
  assert.match(css, /\.im-action-btn--primary\b/)
  assert.match(css, /\.im-action-btn--danger\b/)
  assert.match(css, /\.im-action-btn--link\b/)
  assert.match(css, /\.im-inline-link\b/)
  assert.match(css, /\.im-bubble-out \.im-inline-link\b/)
  assert.match(css, /\.im-bubble \.zhin-markdown\b/)
  assert.match(css, /\.im-bubble \.zhin-code-block\b/)
  assert.match(css, /\.im-share-card--link:hover\b/)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/)
})
