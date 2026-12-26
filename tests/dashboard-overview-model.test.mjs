import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { endpointStatusLabel, endpointStatusTone, latestConversations } from '../console-ui/src/pages/dashboard-overview-model.mjs'
import { accountStatus } from '../console-ui/src/pages/scope/scope-overview-model.mjs'

const account = (fields = {}) => ({ name: 'bot', adapter: 'qq', connected: false, ...fields })

test('account rows: 在线 / 待登录 / 连接中 / 离线 with the library status tones', () => {
  assert.equal(endpointStatusTone(account({ connected: true })), 'ok')
  assert.equal(endpointStatusTone(account({ status: 'online' })), 'ok')
  assert.equal(endpointStatusTone(account({ pendingLogin: true })), 'warn')
  assert.equal(endpointStatusTone(account({ transportState: 'connecting' })), 'progress')
  assert.equal(endpointStatusTone(account({ transportState: 'reconnecting' })), 'progress')
  assert.equal(endpointStatusTone(account()), 'neutral')
  assert.equal(endpointStatusTone(null), 'neutral')
  assert.equal(endpointStatusTone(undefined, [{ adapter: 'qq', endpointKey: 'bot' }]), 'neutral')
})

test('待登录 uses the object pages’ test: an unfinished loginStep or a LoginAssist task counts too', () => {
  // ADR 0058: the Host reports an unfinished login flow on the row itself.
  assert.equal(endpointStatusTone(account({ loginStep: { kind: 'qrcode' } })), 'warn')
  assert.equal(endpointStatusTone(account({ loginStep: null })), 'neutral')
  assert.equal(endpointStatusTone(account({ loginStep: 'done' })), 'neutral', 'only an object is a login step')
  // A LoginAssist task (`login.list`) for this account, not for another one.
  const tasks = [{ id: 't1', adapter: 'qq', endpointKey: 'bot' }]
  assert.equal(endpointStatusTone(account(), tasks), 'warn')
  assert.equal(endpointStatusTone(account({ transportState: 'connecting' }), tasks), 'warn', 'a login prompt outranks 连接中')
  assert.equal(endpointStatusTone(account({ name: 'other' }), tasks), 'neutral')
  assert.equal(endpointStatusTone(account({ adapter: 'kook' }), tasks), 'neutral')
  assert.equal(endpointStatusTone(account(), null), 'neutral')
  assert.equal(endpointStatusTone(account(), [null]), 'neutral')
})

test('the overview and the account pages agree on 在线 / 待登录', () => {
  const tasks = [{ id: 't1', adapter: 'qq', endpointKey: 'bot' }]
  const rows = [
    account({ connected: true }),
    account({ connected: true, pendingLogin: true }),
    account({ pendingLogin: true }),
    account({ loginStep: { kind: 'sms' } }),
    account(),
    account({ name: 'other' }),
  ]
  const expected = { online: 'ok', waiting: 'warn' }
  for (const row of rows) {
    const status = accountStatus(row, tasks)
    if (status in expected) assert.equal(endpointStatusTone(row, tasks), expected[status], JSON.stringify(row))
    else assert.notEqual(endpointStatusTone(row, tasks), 'warn', JSON.stringify(row))
  }
})

test('the status word follows the tone and is translated', () => {
  const t = text => `[${text}]`
  assert.equal(endpointStatusLabel(account({ connected: true })), '在线')
  assert.equal(endpointStatusLabel(account(), t, [{ adapter: 'qq', endpointKey: 'bot' }]), '[待登录]')
  assert.equal(endpointStatusLabel(account({ transportState: 'connecting' }), t), '[连接中]')
  assert.equal(endpointStatusLabel(account(), t), '[离线]')
})

test('latest conversations: newest record per conversation, newest first, at most limit', () => {
  const records = [
    { conversationKey: 'a', timestamp: 1 },
    { conversationKey: 'a', timestamp: 5 },
    { conversationKey: 'b', timestamp: 3 },
    null,
    { adapter: 'qq', endpoint: 'bot', kind: 'group', channelId: '1', timestamp: 4 },
    { adapter: 'qq', endpoint: 'bot', kind: 'group', channelId: '1', timestamp: 2 },
  ]
  assert.deepEqual(latestConversations(records).map(record => record.timestamp), [5, 4, 3])
  assert.deepEqual(latestConversations(records, 2).map(record => record.timestamp), [5, 4])
  assert.deepEqual(latestConversations(records, -1), [])
  assert.deepEqual(latestConversations(undefined), [])
})

test('the overview account list passes the LoginAssist tasks and shows a read error with 重试 instead of a skeleton', () => {
  const page = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')
  assert.match(page, /endpointStatusTone\(endpoint, accounts\.tasks\)/)
  assert.match(page, /endpointStatusLabel\(endpoint, i18n\.t, accounts\.tasks\)/)
  const list = page.slice(page.indexOf('aria-labelledby="accounts-title"'), page.indexOf('aria-labelledby="resource-title"'))
  const error = list.indexOf('accounts.error && !accounts.loaded ?')
  assert.ok(error > 0, 'an error branch before the empty state and the skeleton')
  assert.ok(error < list.indexOf('<Skeleton'), 'the error is checked before the skeleton')
  assert.match(list, /<StatusState compact error=\{accounts\.error\} onRetry=\{accounts\.refresh\} \/>/)
})

test('the open-Host banner and the unreachable-Host hero keep their full explanation, in both languages', async () => {
  const { translate } = await import('../console-ui/src/i18n/locale.mjs')
  const banner = readFileSync(new URL('../console-ui/src/components/onboarding-banner.tsx', import.meta.url), 'utf8')
  const risk = '没有访问令牌也没有所有者，任何能访问的人都有全部权限'
  assert.ok(banner.includes(`<span className="console-banner-detail"> · {i18n.t('${risk}')}</span>`), 'the risk is the banner detail')
  assert.equal(translate('en', risk), 'no access token and no owner, so anyone who can reach it has full access')
  const page = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')
  const note = '导航与配置仍可用，重连后自动恢复运行状态。'
  const heroStart = page.indexOf('{!hostAvailable ? (')
  const hero = page.slice(heroStart, page.indexOf('<FirstRunChecklist', heroStart))
  assert.ok(hero.includes("i18n.t('控制面仍可继续使用')") && hero.includes(`i18n.t('${note}')`), 'the short state and the longer note, as secondary text')
  assert.notEqual(translate('en', note), note)
})

test('dashboard overview renders all configured bot accounts by default without 6-card truncation', async () => {
  const { translate } = await import('../console-ui/src/i18n/locale.mjs')
  const { readEndpointList } = await import('../console-ui/src/pages/endpoint-list-model.mjs')
  const page = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')

  // All 7+ accounts (online, offline, stopped/failed, including 7th Slack account) are preserved by readEndpointList.
  const endpoints = readEndpointList({
    endpoints: [
      { name: 'sandbox-1', adapter: 'sandbox', connected: true, status: 'online' },
      { name: 'qq-1', adapter: 'qq', connected: true, status: 'online' },
      { name: 'icqq-1', adapter: 'icqq', connected: true, status: 'online' },
      { name: 'icqq-2', adapter: 'icqq', connected: false, status: 'offline', pendingLogin: true },
      { name: 'github-1', adapter: 'github', connected: true, status: 'online' },
      { name: 'telegram-1', adapter: 'telegram', connected: false, status: 'offline', startFailure: { code: 'auth', at: 1700000000000 } },
      { name: 'slack-workspace', adapter: 'slack', connected: false, status: 'offline' },
    ],
  })
  assert.equal(endpoints.length, 7)
  assert.equal(endpoints[6].adapter, 'slack')
  assert.equal(endpoints[6].name, 'slack-workspace')

  // Dashboard Overview passes all accounts directly to a grid whose columns stay wide enough for a card, with no 6-card cap.
  assert.match(page, /const accountRows = accounts\.endpoints\b/)
  assert.doesNotMatch(page, /showAllEndpoints|accounts\.endpoints\.slice\(|accounts\.endpoints\.length > 6/)

  const section = page.slice(page.indexOf('aria-labelledby="accounts-title"'), page.indexOf('aria-labelledby="recent-activity-title"'))
  assert.match(section, /i18n\.t\('Bot 账号'\)/)
  assert.equal(translate('en', 'Bot 账号'), 'Bot accounts')
  assert.match(section, /repeat\(auto-fill,minmax\(min\(100%,22rem\),1fr\)\)/)
  assert.match(section, /accountRows\.map\(\(endpoint\)/)
})

test('最近运行动态: an unread list reads 暂时读不到, only a list read empty reads 暂无 (Host 500 / timeout repro)', async () => {
  const { recentActivityNotice } = await import('../console-ui/src/pages/dashboard-overview-model.mjs')
  // /api/stats or /api/system/status failed: the page drops the list (null) and the log stats error.
  assert.equal(recentActivityNotice(null, null), '暂时读不到运行动态')
  assert.equal(recentActivityNotice(undefined), '暂时读不到运行动态')
  assert.equal(recentActivityNotice([], null), '暂无近期运行记录')
  assert.equal(recentActivityNotice(null, '日志统计读取失败'), '日志统计读取失败')
  assert.equal(recentActivityNotice([], '日志统计读取失败'), '日志统计读取失败')
  assert.equal(recentActivityNotice([{ id: '1' }], '日志统计读取失败'), null)
  assert.equal(recentActivityNotice(null, null, (text) => `en:${text}`), 'en:暂时读不到运行动态')

  const page = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')
  const failure = page.slice(page.indexOf('} catch (caught) {'), page.indexOf('} finally {'))
  assert.match(failure, /setRecentLogs\(null\)/, 'a failed read leaves the list unread, not empty')
  assert.doesNotMatch(page, /setRecentLogs\(\[\]\)/)
  const fetcher = page.slice(page.indexOf('async function fetchRecentLogs'), page.indexOf('function formatLogTime'))
  assert.doesNotMatch(fetcher, /return \[\]/, 'a failed /api/logs read is not an empty list')
})

test('recentLogs errors-only filter, /logs deep links, and permission-gated BotAccountCard quick actions', async () => {
  const { isRecentLogErrorOrWarn, filterRecentLogs, recentLogHref } = await import('../console-ui/src/pages/dashboard-overview-model.mjs')
  const { englishMessages } = await import('../console-ui/src/i18n/messages.en.mjs')

  const sample = [
    { id: '1', level: 'info', source: 'core', message: 'booted', timestamp: '2026-12-26T00:00:00Z' },
    { id: '2', level: 'warn', source: 'adapter:qq', message: 'slow', timestamp: '2026-12-26T00:00:01Z' },
    { id: '3', level: 'WARNING', source: 'agent', message: 'retry', timestamp: '2026-12-26T00:00:02Z' },
    { id: '4', level: 'error', source: 'icqq', message: 'disconnected', timestamp: '2026-12-26T00:00:03Z' },
    { id: '5', level: 'fatal', source: '', message: 'crash', timestamp: '2026-12-26T00:00:04Z' },
  ]
  assert.equal(isRecentLogErrorOrWarn(sample[0]), false)
  assert.equal(isRecentLogErrorOrWarn(sample[1]), true)
  assert.equal(isRecentLogErrorOrWarn(sample[2]), true)
  assert.equal(isRecentLogErrorOrWarn(sample[3]), true)
  assert.equal(isRecentLogErrorOrWarn(sample[4]), true)

  assert.equal(filterRecentLogs(sample, false).length, 5)
  assert.deepEqual(filterRecentLogs(sample, true).map(item => item.id), ['2', '3', '4', '5'])
  assert.equal(filterRecentLogs(null, true), null)

  assert.equal(recentLogHref(sample[0]), '/logs?source=core')
  assert.equal(recentLogHref(sample[1]), '/logs?source=adapter%3Aqq&level=warn')
  assert.equal(recentLogHref(sample[2]), '/logs?source=agent&level=warn')
  assert.equal(recentLogHref(sample[3]), '/logs?source=icqq&level=error')
  assert.equal(recentLogHref(sample[4]), '/logs?level=error')
  assert.equal(recentLogHref({ level: 'info', source: '' }), '/logs')

  const page = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')
  assert.match(page, /i18n\.t\('仅错误'\)/)
  assert.match(page, /aria-pressed=\{recentLogsErrorsOnly\}/)
  assert.match(page, /to=\{recentLogHref\(entry\)\}/)
  assert.match(page, /const canManageAccounts = hasConsolePermission\('endpoint\.manage', access\)/)
  assert.match(page, /onStart=\{canManageAccounts \?/)
  assert.match(page, /onRetry=\{canManageAccounts \?/)

  for (const key of ['仅错误', '最近动态中没有警告或错误日志', '正在重启账号「{0}」…', '没能在这里重启账号「{0}」', '账号没有重启。请到它的「接入」页签查看状态，或在连接管理里操作。']) {
    assert.ok(Object.hasOwn(englishMessages, key), `Missing English i18n entry for ${key}`)
  }
})
