import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { pickPreferredContent, readMessageHistory } from '../console-ui/src/pages/endpoint-detail/inbox-history-model.mjs'
import { normalizeMediaUrlInput } from '../console-ui/src/pages/endpoint-detail/media-source.mjs'
import {
  extractForwardMeta,
  normalizeForwardEntry,
  normalizeForwardResponse,
} from '../console-ui/src/pages/endpoint-detail/forward-history-model.mjs'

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

const walkNodes = (node) =>
  node && typeof node === 'object'
    ? [node, ...[node.props?.children].flat(Infinity).flatMap(walkNodes)]
    : []

// --- Part 1: Full-width 3-column layout ---
test('ObjectPageLayout passes width="full" for flushTabs and dashboard flushes scope chat tabs', async () => {
  const layout = await read('scope/ObjectPageLayout.tsx')
  assert.match(layout, /const isFlushTab = flushTabs\.includes\(tab\)/)
  assert.match(layout, /width=\{isFlushTab \? 'full' : undefined\}/)

  const dashboard = await read('layouts/dashboard.tsx')
  assert.match(dashboard, /\/scope\/:adapter\/:endpoint/)
  assert.match(dashboard, /new URLSearchParams\(location\.search\)\.get\('tab'\) === 'chat'/)
  assert.match(dashboard, /isScopeChatTab/)

  const css = await read('im-workspace.css')
  assert.match(css, /\.im-layout > \.channel-sidebar, \.im-sidebar\.channel-sidebar \{[^}]*width: 240px;/)
  assert.match(css, /\.im-right-panel \{[^}]*width: 256px;/)
  assert.match(css, /\.im-right-panel\.is-collapsed \{[^}]*width: 0;/)
  assert.match(css, /\.im-message-main \{[^}]*max-width: min\(72%, 40rem\);/)

  const objectCss = await read('scope/object-page.css')
  assert.match(objectCss, /\.console-object-page\.is-flush-tab \{[^}]*gap: 0;[^}]*padding: 0;/s)
  assert.match(objectCss, /\.console-object-page\.is-flush-tab \.console-object-chat \{[^}]*border: 0;[^}]*border-radius: 0;[^}]*background: transparent;[^}]*box-shadow: none;/s)
})

test('ObjectPageLayout omits header and tablist on flush chat tab while keeping them on non-flush tabs', async () => {
  const layoutSource = await read('scope/ObjectPageLayout.tsx')
  const { createConsoleAccess } = await import('../console-ui/src/utils/console-access.mjs')
  const scopeTree = await import('../console-ui/src/scope/scope-tree.mjs')

  const renderLayout = ({ tab, permissions = ['endpoint.view', 'endpoint.operate', 'feature.view', 'iam.manage', 'agent.view'], panels = {} }) => {
    const access = createConsoleAccess({ permissions })
    const searchParams = new URLSearchParams(tab ? `tab=${tab}` : '')
    const { ObjectPageLayout } = compileTsx(layoutSource, {
      react: {
        useCallback: (fn) => fn,
        useId: () => 'test-id',
        useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
      },
      'react-router-dom': {
        useSearchParams: () => [searchParams, () => {}],
      },
      'lucide-react': new Proxy({}, { get: (_t, key) => key }),
      '@zhin.js/console-ui': {
        Badge: 'Badge',
        Button: 'Button',
        PageShell: 'PageShell',
        Tabs: 'Tabs',
        TabsContent: 'TabsContent',
        TabsList: 'TabsList',
        TabsTrigger: 'TabsTrigger',
        cn: (...args) => args.filter(Boolean).join(' '),
      },
      '../i18n': { useI18n: () => ({ t: (msg) => msg }) },
      '../components/StatusState': { StatusState: 'StatusState' },
      '../hooks/use-console-access': { useConsoleAccess: () => access },
      '../pages/clipboard-copy.mjs': { copyText: async () => true },
      './ScopeBreadcrumb': { ScopeBreadcrumb: 'ScopeBreadcrumb' },
      './ScopePicker': { ScopePicker: 'ScopePicker' },
      './scope-tree.mjs': scopeTree,
      './object-page.css': {},
    })
    return ObjectPageLayout({
      scope: { level: 'endpoint', adapter: 'icqq', endpoint: '8596238' },
      title: '8596238',
      flushTabs: ['chat'],
      panels: {
        overview: { type: 'div', props: { className: 'mock-overview' } },
        chat: { type: 'div', props: { className: 'mock-chat-panel' } },
        ...panels,
      },
    })
  }

  // Flush tab (?tab=chat): full width, no header, no tablist, renders flush stage with chat panel.
  const chatTree = renderLayout({ tab: 'chat' })
  assert.equal(chatTree.props.width, 'full')
  assert.match(chatTree.props.className, /\bis-flush-tab\b/)
  const chatNodes = walkNodes(chatTree)
  assert.equal(chatNodes.some((n) => n.props?.className === 'console-object-header'), false)
  assert.equal(chatNodes.some((n) => n.props?.className === 'console-object-tablist-scroll'), false)
  assert.equal(chatNodes.some((n) => n.props?.className === 'console-object-flush-stage'), true)
  assert.equal(chatNodes.some((n) => n.props?.className === 'mock-chat-panel'), true)

  // Flush tab without permission: still omits header/tablist and renders forbidden StatusState.
  const deniedChatTree = renderLayout({ tab: 'chat', permissions: [] })
  const deniedNodes = walkNodes(deniedChatTree)
  assert.equal(deniedNodes.some((n) => n.props?.className === 'console-object-header'), false)
  assert.equal(deniedNodes.some((n) => n.props?.className === 'console-object-tablist-scroll'), false)
  assert.equal(deniedNodes.some((n) => n.type === 'StatusState' && n.props?.kind === 'forbidden'), true)

  // Non-flush tabs (overview, access, features, roles, records): keep header and tablist.
  for (const nonFlushTab of ['overview', 'access', 'features', 'roles', 'records']) {
    const tree = renderLayout({ tab: nonFlushTab })
    assert.equal(tree.props.width, undefined, `${nonFlushTab} uses default PageShell width`)
    assert.doesNotMatch(tree.props.className, /\bis-flush-tab\b/)
    const nodes = walkNodes(tree)
    assert.equal(nodes.some((n) => n.props?.className === 'console-object-header'), true, `${nonFlushTab} keeps header`)
    assert.equal(nodes.some((n) => n.props?.className === 'console-object-tablist-scroll'), true, `${nonFlushTab} keeps tablist`)
  }
})

test('account and conversation chat views provide clean return links to overview', async () => {
  const detailSource = await read('pages/endpoint-detail/index.tsx')
  assert.match(detailSource, /backHref=\{endpointHref\(adapter, endpointId\)\}/)
  assert.match(detailSource, /mode === 'conversation'[\s\S]*?scopeHref\(\{ adapter, endpoint: endpointId, kind: selection\.channelType, id: selection\.id \}\)[\s\S]*?返回会话概览/)
})

// --- Part 2: Rich image echo & lightbox ---
test('readMessageHistory preserves structured segments and pickPreferredContent prefers segments over content', () => {
  const payload = {
    inboxEnabled: true,
    messages: [
      {
        id: 101,
        platformMessageId: 'pm-1',
        sender: { id: 'u1', name: 'Alice' },
        content: '[图片]',
        segments: [
          { type: 'text', data: { text: 'look' } },
          { type: 'image', data: { url: 'https://example.com/cat.png' } },
        ],
        raw: null,
        timestamp: 1700000000000,
        channel: { id: 'g1', type: 'group' },
        direction: 'inbound',
      },
      {
        id: 102,
        platformMessageId: 'pm-2',
        sender: { id: 'u2', name: 'Bob' },
        content: 'plain text fallback',
        raw: null,
        timestamp: 1700000001000,
        channel: { id: 'g1', type: 'group' },
        direction: 'inbound',
      },
    ],
  }
  const rows = readMessageHistory(payload)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].segments?.length, 2)
  assert.deepEqual(pickPreferredContent(rows[0]), payload.messages[0].segments)
  assert.equal(rows[1].segments, undefined)
  assert.equal(pickPreferredContent(rows[1]), 'plain text fallback')
})

test('MessageBody renders image thumbnail with lightbox Dialog and error fallback', async () => {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  assert.match(source, /className="im-image-thumb"/)
  assert.match(source, /className="im-lightbox-dialog"/)
  assert.match(source, /className="im-image-fallback"/)
  assert.match(source, /onError=\{\(\) => setFailed\(true\)\}/)
})

// --- Part 3: Composer paste, drag-drop, thumbnails, emoji picker, media URLs ---
test('normalizeMediaUrlInput accepts https, http, data:image, and base64:// and rejects invalid inputs', () => {
  assert.equal(normalizeMediaUrlInput('  https://example.com/a.png  ', 'image'), 'https://example.com/a.png')
  assert.equal(normalizeMediaUrlInput('http://cdn.local/pic.jpg', 'image'), 'http://cdn.local/pic.jpg')
  assert.equal(normalizeMediaUrlInput('data:image/png;base64,iVBORw0KGgo=', 'image'), 'data:image/png;base64,iVBORw0KGgo=')
  assert.equal(normalizeMediaUrlInput('base64://iVBORw0KGgo=', 'image'), 'base64://iVBORw0KGgo=')
  assert.equal(normalizeMediaUrlInput('   ', 'image'), null)
  assert.equal(normalizeMediaUrlInput('javascript:alert(1)', 'image'), null)
  assert.equal(normalizeMediaUrlInput('ftp://example.com/a.png', 'image'), null)
})

test('ComposerEmojiPicker emits Unicode emoji and QQ face tokens', async () => {
  const source = await read('pages/endpoint-detail/ComposerEmojiPicker.tsx')
  let stateSlot = ['emoji']
  let openSlot = [true]
  let callIndex = 0
  const selected = []
  const i18n = { locale: 'en', t: (msg, values) => translate('en', msg, values) }
  const { ComposerEmojiPicker } = compileTsx(source, {
    react: {
      useState: (initial) => {
        const idx = callIndex++
        if (idx === 0) return [openSlot[0], (v) => { openSlot[0] = typeof v === 'function' ? v(openSlot[0]) : v }]
        return [stateSlot[0], (v) => { stateSlot[0] = typeof v === 'function' ? v(stateSlot[0]) : v }]
      },
    },
    'lucide-react': new Proxy({}, { get: (_t, key) => key }),
    '../../i18n': { useI18n: () => i18n },
    '@zhin.js/console-ui': {
      Button: 'button',
      cn: (...args) => args.filter(Boolean).join(' '),
      Popover: 'Popover',
      PopoverTrigger: 'PopoverTrigger',
      PopoverContent: 'PopoverContent',
    },
  })

  callIndex = 0
  const emojiTree = ComposerEmojiPicker({ onSelect: (token) => selected.push(token) })
  const emojiButtons = walkNodes(emojiTree).filter((n) => n.type === 'button' && n.props?.className === 'im-emoji-item')
  assert.ok(emojiButtons.length >= 12)
  emojiButtons[0].props.onClick()
  assert.equal(selected[0], '😀')

  // Switch to QQ Faces tab
  stateSlot = ['face']
  callIndex = 0
  const faceTree = ComposerEmojiPicker({ onSelect: (token) => selected.push(token) })
  const faceButtons = walkNodes(faceTree).filter((n) => n.type === 'button' && n.props?.className === 'im-emoji-item')
  assert.ok(faceButtons.length >= 8)
  faceButtons[0].props.onClick()
  assert.equal(selected[1], '[face:14]')
})

test('endpoint-detail composer wires paste, drag-drop, thumbnail previews, and ForwardViewerProvider', async () => {
  const source = await read('pages/endpoint-detail/index.tsx')
  assert.match(source, /onPaste=\{onPasteComposer\}/)
  assert.match(source, /onDragEnter=\{onComposerDragEnter\}/)
  assert.match(source, /onDragOver=\{onComposerDragOver\}/)
  assert.match(source, /onDrop=\{onComposerDrop\}/)
  assert.match(source, /className="im-attachment-thumb-card"/)
  assert.match(source, /<ComposerEmojiPicker disabled=\{sending\} onSelect=\{insertAtCursor\} \/>/)
  assert.match(source, /<ForwardViewerProvider[\s\S]*?adapter=\{adapter\}[\s\S]*?endpointId=\{endpointId\}/)
})

// --- Part 4: Interactive Forward History Viewer ---
test('extractForwardMeta parses inline entries, remote forward_id, previews, and count', () => {
  const inline = extractForwardMeta({
    title: '项目讨论',
    entries: [
      { id: 'm1', senderName: 'Alice', timestamp: 1700000000, content: 'hello' },
      { id: 'm2', sender: { id: '2', name: 'Bob' }, timestamp: 1700000060000, segments: [{ type: 'image', data: { url: 'https://example.com/x.png' } }] },
    ],
  })
  assert.equal(inline.title, '项目讨论')
  assert.equal(inline.count, 2)
  assert.equal(inline.inlineEntries.length, 2)
  assert.equal(inline.inlineEntries[0].timestamp, 1700000000000)
  assert.equal(inline.inlineEntries[1].senderName, 'Bob')
  assert.deepEqual(inline.previewLines, ['Alice: hello', 'Bob: [图片]'])

  const remote = extractForwardMeta({
    resid: 'resid-abc-123',
    summary: 'Alice: hi\nBob: ok',
    count: 5,
  })
  assert.equal(remote.title, '聊天记录')
  assert.equal(remote.forwardId, 'resid-abc-123')
  assert.equal(remote.inlineEntries.length, 0)
  assert.equal(remote.count, 5)
  assert.deepEqual(remote.previewLines, ['Alice: hi', 'Bob: ok'])
})

test('normalizeForwardResponse unwraps OneBot nodes, entries, and nested forwards', () => {
  const fromNodes = normalizeForwardResponse({
    entries: [
      {
        type: 'node',
        data: {
          user_id: '10001',
          nickname: 'Carol',
          time: 1700000100,
          content: [
            { type: 'text', data: { text: 'nested' } },
            { type: 'forward', data: { resid: 'inner-1' } },
          ],
        },
      },
    ],
  })
  assert.equal(fromNodes.length, 1)
  assert.equal(fromNodes[0].senderName, 'Carol')
  assert.equal(fromNodes[0].senderId, '10001')
  assert.equal(fromNodes[0].timestamp, 1700000100000)
  assert.equal(fromNodes[0].content.length, 2)
  assert.equal(fromNodes[0].content[1].type, 'forward')

  assert.equal(normalizeForwardEntry(null), null)
})

test('MessageBody resolves remote forwards via endpoint.resolve_forward RPC and caches results', async () => {
  const source = await read('pages/endpoint-detail/MessageBody.tsx')
  assert.match(source, /type:\s*'endpoint\.resolve_forward'/)
  assert.match(source, /viewer\.cache\.has\(cacheKey\)/)
  assert.match(source, /viewer\.cache\.set\(cacheKey, list\)/)
  assert.match(source, /<MessageBody content=\{entry\.content\} \/>/)
})
