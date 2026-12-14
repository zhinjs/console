// Deployment feedback round zhinjs/zhin#1250: content width, instance log colours, self-check on
// loopback, purpose pickers, task classification, usage labels and Agent bindings.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { hasLeadingTime, parseAnsi, stripAnsi } from '../console-ui/src/utils/ansi-log.mjs'
import { groupSelectOptions, navigableValues, optionMatches } from '@zhin.js/console-ui'
import { profileChoiceGroup, purposeProfileChoices } from '../console-ui/src/pages/inference/model.mjs'
import { isPluginInternalSchedule, memoryScheduleLastRun, memoryScheduleTitle } from '../console-ui/src/pages/schedule-memory-model.mjs'
import { splitInternalTasks, taskOverviewRows } from '../console-ui/src/pages/task-overview-model.mjs'
import { collectModelKeys, mergeUsageModels, modelKey, usageModelIds, usageModelLabel, usageProviderLabel, usageSessionLabel } from '../console-ui/src/pages/token-usage-model.mjs'
import { bindingModel, recentAgentSessions } from '../console-ui/src/pages/agent-workbench-model.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'
import { SCOPE_TAB_LABELS } from '../console-ui/src/scope/scope-tree.mjs'

const src = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

test('content width: one column token; only split-pane workspaces opt out, never with their own caps', () => {
  // The column is the library's `data` width (80rem = 1280px, console-ui 1.3.0); the Console does not redefine it.
  assert.doesNotMatch(src('design-system.css'), /--console-content-max:/)
  assert.match(src('design-system.css'), /\.console-content-frame \{\s*max-width: var\(--console-content-max\);/)
  const shell = src('registerBuiltinShell.tsx')
  const wide = shell
    .split('app.addRoute(')
    .filter(block => /fullWidth: true/.test(block))
    .map(block => {
      const m = /path:\s*(?:P\.(\w+)|'([^']+)')/.exec(block)
      assert.ok(m, block.slice(0, 80))
      return m[1] ?? m[2]
    })
    .sort()
  assert.deepEqual(wide, ['/:adapter/:endpointId', '/ai', '/config', '/database', '/env', '/files', '/schedules', '/terminal', 'agentReplay', 'agentSessions', 'aiWorkroomCatalog', 'aiWorkrooms', 'dashboard', 'introspection', 'logs', 'opsDatabase', 'opsEnv', 'opsFiles', 'opsTerminal', 'plugins', 'scenarioLab', 'scopeConversation', 'scopeEndpoint'].sort())
  for (const tableLike of ['features', 'opsInstance', 'accessAudit']) {
    assert.doesNotMatch(shell, new RegExp(`path: P\\.${tableLike},[^\\n]*fullWidth`), `${tableLike} uses the content column`)
  }
  // Explicit workspace pages (`dashboard`, `bot-replay`) own a 1260px frame; other pages never invent extra caps.
  const pages = []
  const walk = dir => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (path.endsWith('.tsx')) pages.push(path) } }
  walk(new URL('../console-ui/src/pages', import.meta.url).pathname)
  for (const path of pages) {
    if (path.endsWith('/dashboard.tsx') || path.endsWith('/bot-replay.tsx')) continue
    assert.doesNotMatch(readFileSync(path, 'utf8'), /<PageShell[^>]*max-w-(?:\[\d+px\]|[4-7]xl)/, path)
  }
  assert.doesNotMatch(src('design-system.css'), /\.console-dashboard \{[^}]*max-width: 92rem/)
})

test('instance logs: SGR colours become theme tones, other escapes are dropped, ESC-less remnants are read too', () => {
  const line = '\u001b[90m[13:33:58.147]\u001b[39m \u001b[34m[INFO]\u001b[39m \u001b[1mready\u001b[22m \u001b]0;title\u0007\u001b[2K\u001b[38;5;196mplain\u001b[0m'
  const segments = parseAnsi(line)
  assert.deepEqual(segments.map(({ text, tone, bold }) => [text, tone, bold]), [
    ['[13:33:58.147]', 'muted', false], [' ', null, false], ['[INFO]', 'info', false], [' ', null, false], ['ready', null, true], [' plain', null, false],
  ])
  assert.equal(stripAnsi(line), '[13:33:58.147] [INFO] ready plain')
  const remnant = '[90m[13:33:58.147][39m[34m[INFO][39m [31mfailed[39m'
  assert.equal(stripAnsi(remnant), '[13:33:58.147][INFO] failed')
  assert.equal(parseAnsi(remnant).find(segment => segment.text === 'failed').tone, 'danger')
  assert.equal(stripAnsi('array[1m] stays text'), 'array[1m] stays text', 'a single bracket remnant is not taken for a colour code')
  assert.equal(stripAnsi('a\u0007b\u0000c'), 'abc')
  for (const own of [line, remnant, '2026-11-14 13:33:58 boot', '13:33:58,120 x']) assert.equal(hasLeadingTime(own), true, own)
  for (const plain of ['[preview] 加载插件', 'Error: 13:33 late']) assert.equal(hasLeadingTime(plain), false, plain)
  const page = src('pages/ops/instance.tsx')
  assert.match(page, /<AnsiText text=\{line\.line\} \/>/)
  assert.match(page, /ownTime \|\| !collected \? null/, 'a line with its own time does not repeat the collection time')
  assert.match(page, /title=\{collected \? i18n\.t\("采集于 \{0\}"/, 'the collection time moves to the tooltip')
  assert.match(src('components/ansi-text.css'), /\.console-ansi-muted \{ color: hsl\(var\(--muted-foreground\)\); \}/)
})

test('searchable select: groups keep first-appearance order, the empty choice survives any query', () => {
  const options = [
    { value: '', label: '未设置' },
    { value: 'a', label: 'Gemini Flash', group: 'Night Router', keywords: 'gemini-3.8-flash' },
    { value: 'b', label: 'DeepSeek Flash', group: 'DeepSeek' },
    { value: 'c', label: '子 Agent · planner', group: 'Agent 绑定', disabled: true },
    { value: 'd', label: 'Gemini Pro', group: 'Night Router' },
  ]
  assert.deepEqual(groupSelectOptions(options).map(entry => [entry.group, entry.options.map(option => option.value)]), [
    [null, ['']], ['Night Router', ['a', 'd']], ['DeepSeek', ['b']], ['Agent 绑定', ['c']],
  ])
  assert.deepEqual(groupSelectOptions(options, 'flash').map(entry => [entry.group, entry.options.map(option => option.value)]), [
    [null, ['']], ['Night Router', ['a']], ['DeepSeek', ['b']],
  ])
  assert.equal(optionMatches(options[1], 'router 3.8'), true, 'terms match label, keywords and group together')
  assert.deepEqual(navigableValues(groupSelectOptions(options)), ['', 'a', 'd', 'b'], 'disabled options are skipped')
})

test('purpose pickers: profiles grouped by service, Agent-only profiles in their own group, last', () => {
  const view = {
    services: {
      s1: { id: 's1', label: 'Night Router', driver: { id: 'd', owner: 'o', contractVersion: '1' }, models: { flash: { id: 'flash', kinds: ['language'] }, img: { id: 'img', kinds: ['image'] } } },
      s2: { id: 's2', driver: { id: 'd', owner: 'o', contractVersion: '1' }, models: { ds: { id: 'ds', kinds: ['language', 'decision'] } } },
    },
    accounts: { a1: { id: 'a1', serviceId: 's1', label: 'main' }, a2: { id: 'a2', serviceId: 's2' } },
    profiles: {
      p1: { id: 'p1', accountId: 'a1', model: 'flash', label: 'Gemini Flash' },
      p2: { id: 'p2', accountId: 'a2', model: 'ds', label: '子 Agent · 小编 planner · DeepSeek Flash' },
      p3: { id: 'p3', accountId: 'a2', model: 'ds' },
      p4: { id: 'p4', accountId: 'a1', model: 'img' },
    },
    drivers: [{ id: 'd', owner: 'o', contractVersion: '1', label: 'OpenAI compatible' }],
    purposes: { defaults: { chat: 'p1' }, agents: { helper: 'p3' } },
  }
  const choices = purposeProfileChoices(view, 'language')
  assert.deepEqual(choices.map(choice => [choice.value, choice.group]), [
    ['p1', 'Night Router'], ['p2', 'Agent 绑定'], ['p3', 'Agent 绑定'],
  ].sort((a, b) => (a[1] === 'Agent 绑定') - (b[1] === 'Agent 绑定')))
  assert.equal(choices[0].description, 'flash · main')
  assert.match(choices[0].keywords, /Night Router/)
  assert.deepEqual(purposeProfileChoices(view, 'image').map(choice => choice.value), ['p4'])
  assert.equal(profileChoiceGroup({ ...view, purposes: { defaults: { chat: 'p3' }, agents: { helper: 'p3' } } }, view.profiles.p3, 'en').label, 'OpenAI compatible', 'a profile chat also uses stays under its service')
  assert.equal(profileChoiceGroup(view, view.profiles.p2, 'en').label, 'Agent bindings')
  const purposes = src('pages/inference/Purposes.tsx')
  // ADR 0066 adds the interjection judge's model and compared-model pickers.
  assert.equal((purposes.match(/<SearchableSelectField/g) ?? []).length, 10, 'every model picker is searchable; mode / level selects stay plain')
  const profiles = src('pages/inference/Profiles.tsx')
  assert.match(profiles, /profileServiceGroups\(view, i18n\.locale\)/)
  assert.match(profiles, /i18n\.t\("在用"\)/)
  assert.match(profiles, /i18n\.t\("未引用"\)/)
  assert.match(profiles, /当前聊天模型/)
})

test('navigation and role names: 核心 / 插件页面 in the 功能 menu; Console 角色 and 聊天角色 are told apart', () => {
  const layout = src('layouts/dashboard.tsx')
  assert.match(layout, /NAV_GROUP_ORDER/)
  assert.match(layout, /className="console-nav-group-label"/)
  assert.match(src('navigation-sections.mjs'), /核心/)
  assert.match(src('navigation-sections.mjs'), /插件页面/)
  assert.match(src('bootstrap/loadConsoleEntries.ts'), /route\.element\.type === AdapterConsolePage/)
  assert.match(src('registerBuiltinShell.tsx'), /name: 'Console 角色'/)
  assert.match(src('i18n/navigation.ts'), /"\/access\/roles": "Console 角色"/)
  assert.equal(SCOPE_TAB_LABELS.roles, '聊天角色')
  for (const key of ['核心', '插件页面', 'Console 角色', '聊天角色']) assert.equal(typeof englishMessages[key], 'string', key)
  assert.equal(englishMessages['Console 角色'], 'Console roles')
  assert.equal(englishMessages['聊天角色'], 'Chat roles')
})

test('schedules: plugin housekeeping is its own folded type with a readable title and its last run', () => {
  const rss = { type: 'memory', id: 'rss/poll_feeds', kind: 'plugin-internal', title: '轮询 RSS 订阅', titleI18n: { en: 'Poll RSS feeds' }, description: 'Poll RSS subscriptions',
    expression: '*/20 * * * * *', running: true, plugin: 'root/rss', lastExecutedAt: 1_000, lastStatus: 'succeeded' }
  const broken = { ...rss, id: 'bili/poll', title: 'B 站轮询', titleI18n: undefined, lastStatus: 'failed', lastError: 'timeout' }
  const legacy = { type: 'memory', id: '__zhin_plugin__4_root_6_remind___reminders/scan', description: '', expression: '0 * * * * *', running: true, plugin: 'root/remind' }
  assert.equal(isPluginInternalSchedule(rss), true)
  assert.equal(isPluginInternalSchedule(legacy), false, 'an older Host has no kind: nothing is folded')
  assert.equal(memoryScheduleTitle(rss, 'en'), 'Poll RSS feeds')
  assert.equal(memoryScheduleTitle(rss, 'zh-CN'), '轮询 RSS 订阅')
  assert.equal(memoryScheduleTitle(legacy), 'remind')
  assert.deepEqual(memoryScheduleLastRun(broken), { status: 'failed', at: 1_000, error: 'timeout' })
  assert.equal(memoryScheduleLastRun(legacy), null)
  assert.deepEqual(memoryScheduleLastRun({ lastRun: { startedAt: 5, status: 'succeeded' } }), { status: 'succeeded', at: 5, error: null })
  const { rows } = taskOverviewRows({ admin: { providers: [] }, schedules: { memory: [rss, broken, legacy], persistent: [] }, assistant: { jobs: [] } }, 'zh-CN')
  const byId = Object.fromEntries(rows.map(row => [row.key.split(':')[1], row]))
  assert.equal(byId['rss/poll_feeds'].type, 'internal')
  assert.equal(byId['rss/poll_feeds'].typeLabel, '插件内部任务')
  assert.equal(byId['rss/poll_feeds'].lastResult.label, '成功')
  assert.equal(byId['rss/poll_feeds'].lastResult.at, 1_000)
  assert.equal(byId['bili/poll'].lastResult.tone, 'destructive')
  assert.equal(byId['bili/poll'].lastResult.error, 'timeout')
  assert.equal(byId[legacy.id].typeLabel, '定时提醒')
  const { main, internal } = splitInternalTasks(rows)
  assert.deepEqual(internal.map(row => row.title), ['轮询 RSS 订阅'])
  assert.ok(main.some(row => row.title === 'B 站轮询'), 'a failing internal task stays where problems are read')
  // task-hub.tsx no longer reads schedule:list itself: its cards use what TaskOverview read (#64 task-hub-overview-double-read).
  for (const page of ['pages/cron.tsx', 'pages/TaskOverview.tsx']) {
    assert.match(src(page), /SCHEDULE_LIST, locale: i18n\.locale/, `${page} asks for localized titles`)
  }
})

test('usage: names come from the Host shape (displayName / providerLabel / providerIds / modelLabels); opaque ids never show', () => {
  // The shape zhin's buildUsageStats returns (packages/host/gateway/src/usage/aggregate.ts).
  const tokens = (calls, inputTokens) => ({ calls, inputTokens, outputTokens: calls, cacheReadTokens: 0 })
  const night = 'services:7dfb2c4e-0000-4000-8000-000000000001'
  const stray = 'accounts:91aa0000-0000-4000-8000-000000000002'
  const stats = {
    range: { since: 0, until: 1, bucket: 'day' }, totals: { turns: 1, ...tokens(10, 110), cacheShare: 0 }, segments: { history: 0, fixed: 0, user: 0 }, bySession: [],
    byModel: [
      { provider: night, model: 'ag/gemini-3.8-flash', displayName: 'Night Router · ag/gemini-3.8-flash', providerLabel: 'Night Router', providerIds: [stray, night], claimsWithoutToolCall: 0, ...tokens(5, 60), cacheShare: 0.5 },
      // A second service id with the same name: one row.
      { provider: 'services:aa11', model: 'ag/gemini-3.8-flash', displayName: 'Night Router · ag/gemini-3.8-flash', providerLabel: 'Night Router', providerIds: ['services:aa11'], claimsWithoutToolCall: 0, ...tokens(4, 0) },
      { provider: 'deepseek', model: 'chat', displayName: 'deepseek · chat', providerIds: ['deepseek'], claimsWithoutToolCall: 0, ...tokens(1, 40) },
      // Unresolved opaque id: the Host names it by the model alone.
      { provider: 'profiles:ffee0000-0000-4000-8000-000000000003', model: 'gpt-6-luna', displayName: 'gpt-6-luna', providerIds: ['profiles:ffee0000-0000-4000-8000-000000000003'], claimsWithoutToolCall: 0, ...tokens(0, 10) },
    ],
    modelLabels: {},
    series: [{ bucketStart: 0, ...tokens(10, 110), byModel: { [`${night}/ag/gemini-3.8-flash`]: 60, 'services:aa11/ag/gemini-3.8-flash': 0, 'deepseek/chat': 40, 'profiles:ffee0000-0000-4000-8000-000000000003/gpt-6-luna': 10, 'services:dead/old-model': 3 } }],
  }
  stats.modelLabels = Object.fromEntries(stats.byModel.map(row => [`${row.provider}/${row.model}`, row.displayName]))
  assert.equal(usageModelLabel(stats.byModel[0]), 'Night Router · ag/gemini-3.8-flash')
  assert.equal(usageModelLabel(stats.byModel[3]), '未知服务 · gpt-6-luna')
  assert.equal(usageModelLabel(stats.byModel[3], null, 'en'), 'Unknown service · gpt-6-luna')
  // No displayName: modelLabels, then providerLabel + model.
  assert.equal(usageModelLabel({ provider: night, model: 'x' }, { [`${night}/x`]: 'Night Router · x' }), 'Night Router · x')
  assert.equal(usageModelLabel({ provider: night, model: 'x', providerLabel: 'Night Router' }), 'Night Router · x')
  assert.equal(usageModelLabel({ provider: night, model: 'x' }), '未知服务 · x')
  assert.equal(usageModelLabel({ provider: night, model: 'x', displayName: `${night} · x` }), '未知服务 · x', 'a name carrying an opaque id is not used')
  assert.equal(usageProviderLabel({ provider: night }), '未知服务')
  assert.equal(usageProviderLabel({ provider: night, providerLabel: 'Night Router' }), 'Night Router')
  assert.equal(usageProviderLabel({ provider: 'deepseek' }), 'deepseek')

  const merged = mergeUsageModels(stats)
  assert.deepEqual(merged.byModel.map(row => [modelKey(row.provider, row.model), row.calls, row.inputTokens]), [
    ['Night Router · ag/gemini-3.8-flash', 9, 60], ['deepseek · chat', 1, 40], ['未知服务 · gpt-6-luna', 0, 10],
  ])
  assert.equal(merged.byModel[0].cacheShare, undefined, 'a merged row recomputes its cache share')
  assert.deepEqual(usageModelIds(merged.byModel[0]), [`${night}/ag/gemini-3.8-flash`, 'services:aa11/ag/gemini-3.8-flash', stray, night, 'services:aa11'])
  assert.deepEqual(merged.series[0].byModel, { 'Night Router · ag/gemini-3.8-flash': 60, 'deepseek · chat': 40, '未知服务 · gpt-6-luna': 10, '未知服务 · old-model': 3 })
  // Nothing the main view shows (legend keys, bar names) carries an opaque id.
  for (const name of [...collectModelKeys(merged), ...merged.byModel.map(row => row.model)]) assert.doesNotMatch(name, /(services|accounts|profiles):/)

  // Sessions: displayName, else 「平台 · 类型 sceneId」, else a short hashed key.
  assert.equal(usageSessionLabel({ sessionKey: 'icqq:bot:group:123', displayName: 'icqq · 群 产品试验群' }), 'icqq · 群 产品试验群')
  assert.equal(usageSessionLabel({ sessionKey: 'personal-session:v1:8ceb', label: '小明的私聊' }), '小明的私聊')
  assert.equal(usageSessionLabel({ sessionKey: 'icqq:bot:group:123' }), 'icqq · 群 123')
  assert.equal(usageSessionLabel({ sessionKey: 'icqq:bot:private:42' }, 'en'), 'icqq · Private chat 42')
  const sha = 'ab12cd34'.padEnd(64, 'e')
  assert.equal(usageSessionLabel({ sessionKey: `personal-session:v1:${sha}` }), '私聊会话 #ab12cd34')
  assert.equal(usageSessionLabel({ sessionKey: `personal-session:v1:${sha}` }, 'en'), 'Private session #ab12cd34')
  assert.equal(usageSessionLabel({ sessionKey: `scene-task:v1:${sha}` }), '群聊 #ab12cd34', 'scene-task keys are group chats')
  assert.equal(usageSessionLabel({ sessionKey: 'schedule:assistant-profile-weatherReport' }), '定时任务 assistant-profile-weatherReport')

  const page = src('pages/token-usage.tsx') + src('pages/token-usage-report.tsx')
  assert.match(page, /mergeUsageModels\(validateUsageStats\(data, i18n\.locale\), i18n\.locale\)/)
  assert.match(page, /usageSessionNames\(stats\.bySession, i18n\.locale\)/)
  assert.doesNotMatch(page, /min-w-\[720px\]/, 'the session table has no minimum width (375px, ADR 0063 D18-6)')
  assert.match(page, /<TooltipContent[^>]*>\{row\.sessionKey\}<\/TooltipContent>/, 'the raw session key is only in the tooltip')
  assert.match(page, /\{header\('inputTokens', i18n\.t\("输入"\)\)\}/, 'input stays a primary column')
  assert.match(page, /\{header\('cache', i18n\.t\("缓存命中率"\)\)\}/, 'cache hit stays a primary column')
  assert.match(page, /每次模型调用的实际输入之和/)
  assert.match(page, /按每个回合的上下文预算估算/)
  assert.match(page, /按本机时区 \{0\} 显示/)
})

test('Agent workbench: the binding in force wins over the configured one; recent conversations include traces', () => {
  assert.deepEqual(bindingModel({ provider: '', model: '', effective: { serviceLabel: 'Night Router', model: 'gemini-3.8-flash' } }), { provider: 'Night Router', model: 'gemini-3.8-flash', source: 'effective' })
  assert.deepEqual(bindingModel({ provider: 'openai', model: 'gpt' }), { provider: 'openai', model: 'gpt', source: 'configured' })
  assert.deepEqual(bindingModel({ provider: '', model: '', effective: {} }), { provider: '', model: '', source: 'default' })
  const recent = recentAgentSessions(['qq:b:group:1'], [
    { sessionKey: 'qq:b:group:1', turns: 3 },
    { sessionKey: 'qq:b:private:2', turns: 9 },
    { sessionKey: 'qq:b:group:3', turns: 1, lastAt: 50, label: '发布群' },
  ])
  assert.deepEqual(recent.map(row => [row.key, row.source, row.label]), [
    ['qq:b:group:1', 'local', ''], ['qq:b:group:3', 'trace', '发布群'], ['qq:b:private:2', 'trace', ''],
  ])
  assert.equal(recentAgentSessions([], null).length, 0)
  assert.equal(recentAgentSessions([], Array.from({ length: 9 }, (_, i) => ({ sessionKey: `k${i}` }))).length, 6)
  assert.match(src('pages/agent-workbench.tsx'), /\('root', 'usage-stats', \{ since:/)
})
