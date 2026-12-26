import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import {
  buildOnlineTelemetryCells,
  formatCompactCount,
  formatCompactUptime,
  monogramOf,
  resolveBotAccountCardState,
  resolveFooterStatusMeta,
  resolvePlatformMicroBadge,
  sanitizeAvatarUrl,
  telemetryGridClass,
} from '../console-ui/src/components/bot-account-card-model.mjs'
import { HOST_FAILURE_TEXT, localizeFailureMessage, readEndpointError } from '../console-ui/src/components/endpoint-error-model.mjs'
import { readEndpointList } from '../console-ui/src/pages/endpoint-list-model.mjs'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'
import * as consoleRoutes from '../console-ui/src/console-routes.mjs'

const require = createRequire(import.meta.url)
const read = (path) => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

function compileBotAccountCard(locale = 'zh-CN') {
  const source = read('components/BotAccountCard.tsx')
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText

  const iconStub = (name) => (props) =>
    React.createElement('svg', { 'data-icon': name, className: props?.className })
  const lucide = new Proxy({}, { get: (_target, key) => iconStub(String(key)) })

  const ui = {
    cn: (...values) => values.filter(Boolean).join(' '),
    Button: ({ children, asChild, variant, size, ...rest }) =>
      asChild
        ? children
        : React.createElement('button', { 'data-variant': variant, 'data-size': size, ...rest }, children),
    StatusBadge: ({ status, children, className }) =>
      React.createElement('span', { 'data-slot': 'status-badge', 'data-status': status, className }, children),
    Switch: ({ checked, disabled, onCheckedChange: _onChange, ...rest }) =>
      React.createElement('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': String(Boolean(checked)),
        disabled,
        ...rest,
      }),
    DropdownMenu: ({ children }) => React.createElement('div', { 'data-dropdown': 'root' }, children),
    DropdownMenuTrigger: ({ children }) => React.createElement('div', { 'data-dropdown': 'trigger' }, children),
    DropdownMenuContent: ({ children }) => React.createElement('div', { 'data-dropdown': 'content' }, children),
    DropdownMenuItem: ({ children, asChild }) =>
      asChild ? children : React.createElement('div', { role: 'menuitem' }, children),
    DropdownMenuSeparator: () => React.createElement('hr'),
  }

  const mocks = {
    react: React,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-router-dom': {
      Link: ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children),
    },
    'lucide-react': lucide,
    '@zhin.js/ui': ui,
    '../console-routes.mjs': consoleRoutes,
    '../i18n': {
      useI18n: () => ({
        locale,
        t: (msg, values) => translate(locale, msg, values),
        number: (n) => String(n),
      }),
    },
    './endpoint-error-model.mjs': { localizeFailureMessage, readEndpointError },
    './PlatformGlyph': {
      PlatformGlyph: ({ icon, className }) => React.createElement('svg', { 'data-platform-icon': icon, className }),
    },
    './bot-account-card.css': {},
    './bot-account-card-model.mjs': {
      buildOnlineTelemetryCells,
      formatCompactCount,
      formatCompactUptime,
      monogramOf,
      resolveBotAccountCardState,
      resolveFooterStatusMeta,
      resolvePlatformMicroBadge,
      sanitizeAvatarUrl,
      telemetryGridClass,
    },
  }

  const mod = { exports: {} }
  new Function('require', 'module', 'exports', js)(
    (name) => (Object.hasOwn(mocks, name) ? mocks[name] : require(name)),
    mod,
    mod.exports,
  )
  return mod.exports.BotAccountCard
}

test('resolveBotAccountCardState classifies all 6 canonical states with deterministic priority', () => {
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: true, status: 'online' }), 'online')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', pendingLogin: true }), 'verify')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', loginStep: { index: 1, total: 2, title: '扫码' } }), 'verify')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline' }, { hasPendingLoginTask: true }), 'verify')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', transportState: 'connecting' }), 'connecting')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', transportState: 'reconnecting' }), 'connecting')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', lastError: { category: 'auth', message: 'Invalid token', at: 1 } }), 'error')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', startFailure: { code: 'ECONNREFUSED', at: 1 } }), 'error')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline' }), 'stopped')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', transportState: 'stopped' }), 'stopped')
  // Older Hosts report a failed start that waits for its retry as `stopped`.
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', phase: 'retrying', transportState: 'stopped', lastError: { category: 'network', message: 'x', at: 1 } }), 'error')
  // Dropped or refused is not 「已手动停用」, and a retry in progress does not hide why the last one failed.
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', transportState: 'closed' }), 'offline')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', transportState: 'unknown' }), 'offline')
  assert.equal(resolveBotAccountCardState({ name: 'a', adapter: 'qq', connected: false, status: 'offline', transportState: 'reconnecting', lastError: { category: 'auth', message: 'Invalid token', at: 1 } }), 'error')
})

test('adaptive online telemetry strip produces 2, 3, or 4 cells with zero empty placeholder cells', () => {
  const twoCells = buildOnlineTelemetryCells({
    messageStats: { sent: 120, received: 340 },
  })
  assert.equal(twoCells.length, 2)
  assert.equal(telemetryGridClass(twoCells.length), 'grid-cols-2')
  assert.deepEqual(twoCells.map((c) => c.id), ['sent', 'received'])

  const threeCellsGroup = buildOnlineTelemetryCells({
    messageStats: { sent: 120, received: 340 },
    contacts: { groups: 18 },
  })
  assert.equal(threeCellsGroup.length, 3)
  assert.equal(telemetryGridClass(threeCellsGroup.length), 'grid-cols-3')
  assert.deepEqual(threeCellsGroup.map((c) => c.label), ['发送', '接收', '群聊'])

  const threeCellsChannel = buildOnlineTelemetryCells({
    messageStats: { sent: 12, received: 45 },
    contacts: { channels: 9 },
  })
  assert.equal(threeCellsChannel.length, 3)
  assert.equal(telemetryGridClass(threeCellsChannel.length), 'grid-cols-3')
  assert.deepEqual(threeCellsChannel.map((c) => c.label), ['发送', '接收', '频道'])

  const fourCells = buildOnlineTelemetryCells({
    messageStats: { sent: 1500, received: 2800 },
    contacts: { friends: 42, groups: 15 },
  })
  assert.equal(fourCells.length, 4)
  assert.equal(telemetryGridClass(fourCells.length), 'grid-cols-4')
  assert.deepEqual(fourCells.map((c) => c.label), ['发送', '接收', '好友', '群聊'])
})

test('compact uptime, avatar sanitization, and platform micro-badges behave safely', () => {
  const now = 1_700_000_000_000
  assert.equal(formatCompactUptime(now - (2 * 3600 + 4 * 60) * 1000, now), '2h 4m')
  assert.equal(formatCompactUptime(now - (3 * 86400 + 5 * 3600) * 1000, now), '3d 5h')
  assert.equal(formatCompactUptime(now - 30 * 1000, now), '1m')
  assert.equal(formatCompactUptime(undefined, now), null)

  assert.equal(sanitizeAvatarUrl('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png')
  assert.equal(sanitizeAvatarUrl('data:image/png;base64,AAA'), 'data:image/png;base64,AAA')
  assert.equal(sanitizeAvatarUrl('data:image/svg+xml,<svg/>'), null)
  assert.equal(sanitizeAvatarUrl('javascript:alert(1)'), null)

  assert.equal(resolvePlatformMicroBadge('icqq').code, 'QQ')
  assert.equal(resolvePlatformMicroBadge('telegram').code, 'TG')
  assert.equal(resolvePlatformMicroBadge('discord').code, 'DC')
  assert.equal(resolvePlatformMicroBadge('sandbox').code, 'SB')
})

test('BotAccountCard renders all 6 states cleanly in both dashboard and workbench variants', () => {
  const BotAccountCard = compileBotAccountCard('zh-CN')

  // 1. Online (4-cell strip, dashboard variant with platform badge + no-referrer avatar)
  const onlineHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'dashboard',
      endpoint: {
        name: '8596238',
        nickname: '小知',
        adapter: 'icqq',
        connected: true,
        status: 'online',
        avatarUrl: 'https://q1.qlogo.cn/g?b=qq&nk=8596238&s=100',
        connectedAt: Date.now() - (2 * 3600 + 4 * 60) * 1000,
        messageStats: { sent: 1200, received: 3400 },
        contacts: { friends: 48, groups: 12 },
      },
    }),
  )
  assert.match(onlineHtml, /data-variant="dashboard"/)
  assert.match(onlineHtml, /data-state="online"/)
  assert.match(onlineHtml, /referrerPolicy="no-referrer"|referrerpolicy="no-referrer"/)
  assert.match(onlineHtml, /grid-cols-4/)
  assert.match(onlineHtml, /在线 2h 4m/)
  assert.match(onlineHtml, /进入聊天/)
  assert.match(onlineHtml, /QQ/)
  assert.doesNotMatch(onlineHtml, />—</)

  // 2. Error (workbench variant with controls + retry & edit credentials CTAs)
  const errorHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'workbench',
      endpoint: {
        name: 'bot-err',
        adapter: 'telegram',
        connected: false,
        status: 'offline',
        lastError: { category: 'auth', message: 'Invalid bot token', at: Date.now() },
      },
      toggle: { checked: false, onChange: () => {} },
      onEdit: () => {},
      onRestart: () => {},
      onDelete: () => {},
    }),
  )
  assert.match(errorHtml, /data-variant="workbench"/)
  assert.match(errorHtml, /data-state="error"/)
  assert.match(errorHtml, /连接失败/)
  assert.match(errorHtml, /Invalid bot token/)
  assert.match(errorHtml, /凭据错误/)
  assert.match(errorHtml, /重试/)
  assert.match(errorHtml, /修改凭据/)
  assert.match(errorHtml, /编辑凭据/)
  assert.match(errorHtml, /role="switch"/)

  // 3. Verify
  const verifyHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'dashboard',
      endpoint: {
        name: '1659488338',
        adapter: 'icqq',
        connected: false,
        status: 'offline',
        pendingLogin: true,
      },
    }),
  )
  assert.match(verifyHtml, /data-state="verify"/)
  assert.match(verifyHtml, /需验证/)
  assert.match(verifyHtml, /等待安全验证 \/ 扫码登录/)
  assert.match(verifyHtml, /立即验证/)

  // 4. Connecting
  const connectingHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'workbench',
      endpoint: {
        name: 'bot-conn',
        adapter: 'discord',
        connected: false,
        status: 'offline',
        transportState: 'connecting',
      },
    }),
  )
  assert.match(connectingHtml, /data-state="connecting"/)
  assert.match(connectingHtml, /连接中/)
  assert.match(connectingHtml, /正在建立连接…/)
  assert.match(connectingHtml, /animate-spin/)

  // 5. Offline
  const offlineHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'workbench',
      endpoint: { name: 'napcat-01', adapter: 'napcat', connected: false, status: 'offline', transportState: 'closed' },
    }),
  )
  assert.match(offlineHtml, /data-state="offline"/)
  assert.match(offlineHtml, /账号没有停用，但现在没连上/)
  assert.doesNotMatch(offlineHtml, /已手动停用|启动账号/)

  // An older Host calls the transport of a retrying account stopped: the card must not repeat it.
  const retryingHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'workbench',
      endpoint: { name: 'napcat-02', adapter: 'napcat', connected: false, status: 'offline', transportState: 'stopped',
        transportLabel: '已停用', lastError: { code: 'x', message: 'connect ECONNREFUSED', category: 'network' } },
      onEdit: () => {},
    }),
  )
  assert.match(retryingHtml, /data-state="error"/)
  assert.doesNotMatch(retryingHtml, /已停用/)
  assert.match(retryingHtml, /编辑账号/)
  assert.doesNotMatch(retryingHtml, /修改凭据/)

  // 6. Stopped
  const stoppedHtml = renderToStaticMarkup(
    React.createElement(BotAccountCard, {
      variant: 'workbench',
      endpoint: {
        name: 'bot-off',
        adapter: 'slack',
        connected: false,
        status: 'offline',
      },
      onStart: () => {},
    }),
  )
  assert.match(stoppedHtml, /data-state="stopped"/)
  assert.match(stoppedHtml, /已停用/)
  assert.match(stoppedHtml, /已手动停用，随时可重新启动/)
  assert.match(stoppedHtml, /启动账号/)
})

test('「启动账号」 on a stopped account starts it or opens the page that can, never the chat', () => {
  const BotAccountCard = compileBotAccountCard('zh-CN')
  const endpoint = { name: 'sandbox-two', adapter: 'sandbox', connected: false, status: 'offline', transportState: 'stopped' }
  const render = (props) => renderToStaticMarkup(React.createElement(BotAccountCard, { variant: 'workbench', endpoint, ...props }))

  const linked = render()
  assert.match(linked, /<a href="\/scope\/sandbox\/sandbox-two\?tab=access">(?:(?!<\/a>).)*启动账号/)
  assert.doesNotMatch(linked, /href="\/chat/)
  // A card that opens the account's chat (the adapter page) still does not send 「启动账号」 there.
  assert.match(render({ detailHref: '/scope/sandbox/sandbox-two?tab=chat' }), /<a href="\/scope\/sandbox\/sandbox-two\?tab=access">(?:(?!<\/a>).)*启动账号/)

  const button = render({ onStart: () => {} })
  assert.match(button, /<button(?![^>]*disabled)[^>]*>(?:(?!<\/button>).)*启动账号/)
  assert.match(render({ onStart: () => {}, startDisabled: true }), /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*启动账号/)
})

test('BotAccountCard translates cleanly to English with zero leftover CJK copy', () => {
  const BotAccountCardEn = compileBotAccountCard('en')
  const samples = [
    { name: 'offline-bot', adapter: 'napcat', connected: false, status: 'offline', transportState: 'closed' },
    { name: 'a', adapter: 'qq', connected: true, status: 'online', messageStats: { sent: 5, received: 10 }, contacts: { friends: 3, groups: 2 } },
    { name: 'b', adapter: 'qq', connected: false, status: 'offline', pendingLogin: true },
    { name: 'c', adapter: 'qq', connected: false, status: 'offline', transportState: 'connecting' },
    { name: 'd', adapter: 'qq', connected: false, status: 'offline', lastError: { category: 'config', message: 'Missing appId', at: 1 } },
    { name: 'e', adapter: 'qq', connected: false, status: 'offline' },
  ]
  for (const endpoint of samples) {
    const html = renderToStaticMarkup(React.createElement(BotAccountCardEn, { variant: 'dashboard', endpoint }))
    assert.doesNotMatch(html, /[\u3400-\u9fff]/, `Unexpected CJK in English render for ${endpoint.name}: ${html}`)
  }

  for (const key of [
    '需验证', '接收', '好友', '等待验证', '凭据错误', '进程异常',
    '等待安全验证 / 扫码登录', '正在建立连接…', '已手动停用，随时可重新启动',
    '进入聊天', '立即验证', '修改凭据', '编辑凭据', '更多操作', '启停账号 {0}',
  ]) {
    assert.ok(Object.hasOwn(englishMessages, key), `Missing English i18n entry for ${key}`)
  }
})

test('Dashboard and Scope GlobalOverview wire BotAccountCard v2 densities and endpoint-list preserves contacts', () => {
  const dashboard = read('pages/dashboard.tsx')
  assert.match(dashboard, /<BotAccountCard[\s\S]*?variant="dashboard"/)

  const overview = read('pages/scope/overview-panels.tsx')
  assert.match(overview, /<BotAccountCard[\s\S]*?variant="workbench"/)

  const parsed = readEndpointList({
    endpoints: [
      {
        name: 'bot-1',
        adapter: 'icqq',
        connected: true,
        status: 'online',
        nickname: 'Alpha',
        avatarUrl: 'https://example.com/a.png',
        connectedAt: 1700000000000,
        messageStats: { sent: 10, received: 20 },
        contacts: { friends: 5, groups: 3, channels: -1, invalid: 'x' },
      },
    ],
  })
  assert.deepEqual(parsed[0].contacts, { friends: 5, groups: 3 })
})

test('BotAccountCard strictly follows @zhin.js/ui soft-card primitives and CSS tokens', () => {
  const cardTsx = read('components/BotAccountCard.tsx')
  const cardCss = read('components/bot-account-card.css')
  assert.match(cardTsx, /<StatusBadge\b/)
  assert.match(cardTsx, /<Button\b/)
  assert.match(cardTsx, /<Switch\b/)
  assert.match(cardTsx, /<DropdownMenu\b/)
  assert.doesNotMatch(cardTsx, /#[0-9a-fA-F]{3,8}|teal-|emerald-|sky-|amber-|rose-|slate-/)
  assert.doesNotMatch(cardCss, /#[0-9a-fA-F]{3,8}/)
  assert.match(cardCss, /--console-surface-raised/)
  assert.match(cardCss, /--console-tint-1/)
  assert.match(cardCss, /--console-chart-1/)
  assert.match(cardCss, /--console-chart-2/)
})

test('the Host’s English start-failure summaries read in the operator’s language', () => {
  assert.equal(localizeFailureMessage('The platform could not be reached (ECONNREFUSED)'), '连不上对方，请检查地址和端口，并确认对方程序正在运行 (ECONNREFUSED)')
  assert.equal(localizeFailureMessage('Bad credentials (401)'), 'Bad credentials (401)')
  for (const text of Object.values(HOST_FAILURE_TEXT)) assert.ok(Object.hasOwn(englishMessages, text), `Missing English entry for ${text}`)
})
