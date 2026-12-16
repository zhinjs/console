import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('P0-4: menuByGroup includes adapterWorkbenchRoutes in its useMemo dependency array', () => {
  const layout = read('console-ui/src/layouts/dashboard.tsx')
  assert.match(
    layout,
    /const menuByGroup = useMemo\([\s\S]*?\}, \[menuRoutes, pluginTabRoutes, adapterWorkbenchRoutes\]\)/,
    'adapterWorkbenchRoutes must trigger sidebar recomputation when workbenches register dynamically',
  )
})

test('P0-2: scope ?tab=chat renders topbar breadcrumb and account identity chips in sidebar and mobile chat header', () => {
  const layout = read('console-ui/src/layouts/dashboard.tsx')
  const sidebar = read('console-ui/src/pages/endpoint-detail/ConversationSidebar.tsx')
  const detail = read('console-ui/src/pages/endpoint-detail/index.tsx')

  assert.match(layout, /const scopeChatContext = useMemo\(/, 'dashboard layout derives scopeChatContext for ?tab=chat')
  assert.match(layout, /scopeChatContext \? \(\s*<nav aria-label=\{i18n\.t\("当前位置"\)\} className="console-breadcrumb">/, 'renders topbar breadcrumb when on scope ?tab=chat')
  assert.match(layout, /to=\{scopeHref\(\{ level: 'endpoint', adapter: scopeChatContext\.adapter, endpoint: scopeChatContext\.endpoint \}\)\}/, 'topbar breadcrumb links back to account overview')

  assert.match(sidebar, /endpointId\?: string/, 'ConversationSidebar accepts endpointId prop')
  assert.match(sidebar, /title=\{`\$\{adapter\} · \$\{endpointId\}`\}/, 'ConversationSidebar renders compact adapter · endpoint chip')
  assert.match(detail, /<ConversationSidebar[\s\S]*?endpointId=\{endpointId\}/, 'EndpointWorkspace passes endpointId to ConversationSidebar')
  assert.match(detail, /\{isMobile \? \(\s*<span[\s\S]*?title=\{`\$\{adapter\} · \$\{endpointId\}`\}/, 'mobile chat header renders compact adapter · endpoint chip')
})

test('P0-1 & P2-5: scope pages use human-readable adapter title, StatusBadge ok, edit deep-link, and drop filler subtitles', () => {
  const adapterPage = read('console-ui/src/pages/scope/adapter-page.tsx')
  const endpointPage = read('console-ui/src/pages/scope/endpoint-page.tsx')
  const overviewPanels = read('console-ui/src/pages/scope/overview-panels.tsx')

  assert.match(adapterPage, /title=\{i18n\.t\(platform\)\}/, 'adapter page uses human-readable platform name as main title')
  assert.doesNotMatch(adapterPage, /该适配器下的账号、连接与功能覆盖。/, 'adapter page removes repetitive filler subtitle')
  assert.match(adapterPage, /searchParams\.get\('edit'\)/, 'adapter page consumes ?edit=<endpoint> deep-link')

  assert.doesNotMatch(endpointPage, /账号的接入、会话、功能与聊天角色。/, 'endpoint page removes repetitive filler subtitle')
  assert.match(endpointPage, /<StatusBadge status="ok">\{i18n\.t\('在线'\)\}<\/StatusBadge>/, 'endpoint page uses StatusBadge ok for online status')
  assert.match(endpointPage, /to=\{`\$\{adapterHref\(adapter\)\}\?edit=\$\{encodeURIComponent\(endpoint\)\}`\}/, '编辑账号 links directly with ?edit= param')

  assert.match(overviewPanels, /<StatusBadge status="ok" className="whitespace-nowrap">\{i18n\.t\('在线'\)\}<\/StatusBadge>/, 'overview panels use StatusBadge ok for online status')
})

test('P1-10: group member panel refresh icon, guarded onLoadOlder, and delete-friend in the conversation settings', () => {
  const detail = read('console-ui/src/pages/endpoint-detail/index.tsx')
  const settings = read('console-ui/src/pages/endpoint-detail/ConversationSettingsSheet.tsx')

  assert.doesNotMatch(detail, /当前群聊成员/, 'removes redundant 当前群聊成员 description under 群成员')
  assert.match(detail, /aria-label=\{i18n\.t\("刷新成员列表"\)\}/, 'compact refresh icon button lives in group members panel header')
  assert.match(detail, /\{members\.length === 0 \? \(\s*<Button[\s\S]*?\{i18n\.t\("加载成员"\)\}/, 'body 加载成员 button only renders when members are not loaded / empty')
  assert.match(detail, /onDeleteFriend=\{!readOnly && selection\.channelType === 'private' && capabilities\.deleteFriend \? \(\) => void handleDeleteFriend\(\) : undefined\}/, '删除好友 is offered only to operators, in private chats the account can delete')
  assert.match(settings, /label=\{i18n\.t\('删除好友'\)\} danger/, '删除好友 sits in 「更多」 as a danger row')
  assert.match(detail, /onLoadOlder=\{\(\) => \{\s*if \(inboxMessages\.length === 0\) return/, 'guards onLoadOlder against empty inboxMessages (Math.min(...[]) === Infinity)')
})

test('P1-11 & P2-4: SlideOverDrawer follows ADR 0063 D40 and bot-account-card uses borderless soft-card elevation', () => {
  const drawer = read('console-ui/src/components/SlideOverDrawer.tsx')
  const cardCss = read('console-ui/src/components/bot-account-card.css')

  assert.match(drawer, /max-h-\[90dvh\][\s\S]*?rounded-t-\[var\(--console-radius-7,28px\)\]/, 'mobile drawer uses 90dvh bottom-sheet with top radius-7')
  assert.match(drawer, /sm:rounded-\[var\(--console-radius-7,28px\)\]/, 'desktop drawer uses radius-7 floating card')
  assert.doesNotMatch(drawer, /border-b border-border/, 'drawer header drops harsh border-b')
  assert.match(drawer, /h-1 w-10 shrink-0 rounded-full[\s\S]*?sm:hidden/, 'mobile bottom-sheet includes subtle drag handle')

  assert.match(cardCss, /\.console-bot-card\s*\{[\s\S]*?border:\s*0;[\s\S]*?border-radius:\s*var\(--console-card-radius\);[\s\S]*?box-shadow:\s*var\(--console-elevation-1\);/, 'bot-account-card uses borderless elevation-1 and --console-card-radius')
})
