#!/usr/bin/env node
/** Loopback-only, in-memory UI fixture. It never connects to a real Host, platform, model, or database. */
import { createServer } from 'node:http'
import { answerDatabaseRpc } from './ui-preview-database.mjs'
import { answerLoginRpc, attachLoginEvents, captchaHelperPage, configureLoginFixture, loginEndpointRows } from './ui-preview-login.mjs'

const port = Number(process.argv[2] ?? process.env.UI_PREVIEW_PORT ?? 18087)
configureLoginFixture({ port })
const origins = new Set(['http://localhost:9000', 'http://127.0.0.1:9000', 'http://localhost:5173', 'http://127.0.0.1:5173', ...(process.env.UI_PREVIEW_ORIGIN ? [process.env.UI_PREVIEW_ORIGIN] : [])])
const endpoints = [
  { name: 'preview-community', adapter: 'icqq', connected: true, status: 'online', transportState: 'open', phase: 'ready', endpoint: { adapter: 'icqq', id: 'preview-community' }, managementCapabilities: ['listFriends', 'listGroups', 'listChannels', 'listGroupMembers'], pendingRequestCount: 0, pendingNoticeCount: 0,
    kinds: { private: { quote: true, recall: { timeLimitSeconds: 120 } }, group: { quote: true, recall: { timeLimitSeconds: 120 }, reaction: { emojis: [{ value: '76', label: '赞' }, { value: '66', label: '爱心' }, { value: '124', label: 'OK' }, { value: '99', label: '鼓掌' }, { value: '182', label: '笑哭' }, { value: '271', label: '吃瓜' }] } }, channel: { quote: false } } },
  { name: 'preview-support', adapter: 'telegram', connected: false, status: 'offline', transportState: 'stopped', phase: 'stopped', endpoint: { adapter: 'telegram', id: 'preview-support' }, managementCapabilities: [], pendingRequestCount: 0, pendingNoticeCount: 0 },
]
const logs = [
  { id: 6, timestamp: Date.now() - 5_000, level: 'warn', name: 'telegram', plugin: 'telegram', message: 'preview-support 等待短信验证码，登录尚未完成' },
  { id: 5, timestamp: Date.now() - 8_000, level: 'info', name: 'telegram', plugin: 'telegram', message: 'preview-support 已发送登录验证请求（sms）' },
  { id: 4, timestamp: Date.now() - 10_000, level: 'info', name: 'icqq', plugin: 'icqq', message: 'preview-community 向 group 20001 发送消息成功' },
  { id: 3, timestamp: Date.now() - 20_000, level: 'info', name: 'preview', plugin: 'preview', message: '这是本地界面预览，不连接真实平台。' },
  { id: 2, timestamp: Date.now() - 40_000, level: 'warn', name: 'preview', plugin: 'preview', message: '客服账号尚未启动。请在账号页检查状态。' },
  { id: 1, timestamp: Date.now() - 60_000, level: 'info', name: 'preview', plugin: 'preview', message: '会话目录已加载。' },
]
// Routine lines so the log list fills a panel in screenshots.
for (let index = 0; index < 14; index++) logs.push({ id: -index - 1, timestamp: Date.now() - 70_000 - index * 15_000, level: index % 5 === 0 ? 'warn' : 'info', name: index % 2 ? 'icqq' : 'preview', plugin: 'preview', message: index % 2 ? `preview-community 心跳正常（第 ${index + 1} 次），延迟 ${20 + index} ms` : `定时任务 preview-digest 第 ${index + 1} 次检查完成，没有需要发送的摘要；下一次检查在 15 秒后` })
// MCP rows in every status of #1250 batch 28 (idle = waiting to connect, a neutral state).
const previewMcpRows = [
  { name: 'filesystem', connected: false, toolCount: 0, transport: 'stdio', status: 'idle' },
  { name: 'web-search', connected: false, toolCount: 0, transport: 'streamable-http', status: 'failed', lastError: { category: 'auth', message: 'HTTP 401', at: Date.now() - 25 * 60_000 } },
  { name: 'calendar', connected: true, toolCount: 6, transport: 'sse', status: 'connected' },
  { name: 'notes', connected: false, toolCount: 0, transport: 'stdio', status: 'not_loaded' },
]
const previewMcpCooldown = new Map()
const engagement = {
  summary: { engagementId: 'preview-engagement-1', venue: 'preview-room', status: 'completed', startedAt: Date.now() - 300_000, endedAt: Date.now() - 296_000,
    eventCount: 5, hops: 2, turns: 3, tokensUsed: 1840, wallClockMs: 4200, participants: ['agent:planner', 'agent:reviewer'], stopReason: 'done' },
  events: [
    { kind: 'engagement.started', initiator: { kind: 'human', principalId: 'preview-user' }, venue: 'preview-room' },
    { kind: 'mail.sent', envelope: { from: { kind: 'agent', name: 'planner' }, to: { kind: 'agent', name: 'reviewer' }, kind: 'request' } },
    { kind: 'board.updated', entry: { key: 'plan', version: 2, updatedBy: { kind: 'agent', name: 'planner' } } },
    { kind: 'budget.recorded', hops: 2, turns: 3, tokensUsed: 1840 },
    { kind: 'engagement.stopped', status: 'completed', reason: 'done' },
  ],
  board: [{ key: 'plan', value: { steps: ['draft', 'review'] }, version: 2, updatedBy: { kind: 'agent', name: 'planner' }, updatedAt: Date.now() - 297_000 }],
}
const venues = [{ key: 'preview-room', channel: { endpoint: { adapter: 'icqq', id: 'preview-community' }, kind: 'group', id: '20001' }, floor: 'moderated' }]
const envelope = data => ({ success: true, data })
// Chat fixtures (聊天 / 记录 tabs): several senders in one group, a private chat, members, sessions.
const MINUTE = 60_000
/** Card covers are served by this host (`/preview-cover.svg`), so the Console loads them as web images. */
function svgCover(from, to, mark) {
  return `http://127.0.0.1:${port}/preview-cover.svg?${new URLSearchParams({ from, to, mark })}`
}
function svgCoverBody(from, to, mark) {
  const safe = value => String(value ?? '').replace(/[^#a-z0-9♪]/giu, '')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${safe(from)}"/><stop offset="1" stop-color="${safe(to)}"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><text x="240" y="170" font-size="120" text-anchor="middle" fill="rgba(255,255,255,.85)" font-family="sans-serif">${safe(mark)}</text></svg>`
}
const chatHistory = {
  'group:20001': [
    { sender: { id: '10001', name: '演示同事' }, at: 26 * 60 * MINUTE, direction: 'inbound', text: '昨天的版本已经合并了，今天上午开始灰度。' },
    { sender: { id: '10002', name: '测试同学' }, at: 25.9 * 60 * MINUTE, direction: 'inbound', text: '收到，我先看一下监控。' },
    { sender: { id: '10001', name: '演示同事' }, at: 14 * MINUTE, direction: 'inbound', text: '今天的发布准备完成了吗？',
      // Reactions under the bubble: one shared with the account itself (its endpoint key), one from someone else.
      reactions: [{ emoji: '76', count: 2, actors: [{ id: '10002', name: '测试同学' }, { id: 'preview-community' }] }, { emoji: '124', count: 1, actors: [{ id: '10002', name: '测试同学' }] }] },
    { sender: { id: '10001', name: '演示同事' }, at: 13 * MINUTE, direction: 'inbound', text: '我想确认一下机器人账号和任务的运行情况。' },
    { sender: { id: 'self', name: 'Zhin' }, at: 12 * MINUTE, direction: 'outbound', text: '账号已连接，定时任务在 10:00 正常执行过一次。', reactions: [{ emoji: '66', count: 1, actors: [{ id: '10001', name: '演示同事' }] }] },
    { sender: { id: 'self', name: 'Zhin' }, at: 11.5 * MINUTE, direction: 'outbound', text: '运行记录也已检查，没有失败的回合。' },
    { sender: { id: '10002', name: '测试同学' }, at: 4 * MINUTE, direction: 'inbound', text: '好的，那我这边开始回归。有问题在群里说。' },
    // A picture message (an inline SVG, so screenshots need no network): 「复制」 then paste brings it back.
    { sender: { id: '10002', name: '测试同学' }, at: 3 * MINUTE, direction: 'inbound', text: '[图片]', image: `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96"><rect width="160" height="96" rx="10" fill="#0f766e"/><text x="80" y="56" font-size="22" text-anchor="middle" fill="#fff">回归截图</text></svg>').toString('base64')}` },
  ],
  // A group the account has left: history only (not in endpoint.groups).
  'group:20009': [
    { sender: { id: '10002', name: '测试同学' }, at: 3 * 24 * 60 * MINUTE, direction: 'inbound', text: '这个群下周解散，大家移步新群。' },
  ],
  'private:10001': [
    { sender: { id: '10001', name: '演示用户' }, at: 30 * MINUTE, direction: 'inbound', text: '你好，帮我看看今天的提醒有没有发出去？' },
    { sender: { id: 'self', name: 'Zhin' }, at: 29 * MINUTE, direction: 'outbound', text: '已发送：今天 9:00 的站会提醒。' },
    // Rich segments for the card screenshots (inline SVG covers, so no network is needed).
    { sender: { id: '10001', name: '演示用户' }, at: 20 * MINUTE, direction: 'inbound', content: [{ type: 'text', data: { text: '来首歌' } }] },
    { sender: { id: 'self', name: 'Zhin' }, at: 19.5 * MINUTE, direction: 'outbound', content: [{ type: 'share', data: { title: '晴天', artist: '周杰伦', description: '周杰伦', platform: 'qq', url: 'https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV', audio: 'https://example.com/qingtian.mp3', image: svgCover('#1e3a8a', '#7c3aed', '♪') } }] },
    { sender: { id: '10001', name: '演示用户' }, at: 18 * MINUTE, direction: 'inbound', content: [{ type: 'share', data: { title: 'Zhin 2.0 发布：插件运行时、管理网关与全新控制台', description: '一次重写带来的十项变化，以及从 1.x 迁移需要注意的地方。', url: 'https://zhin.dev/blog/zhin-2', image: svgCover('#0f766e', '#22d3ee', 'Z') } }] },
    { sender: { id: 'self', name: 'Zhin' }, at: 17 * MINUTE, direction: 'outbound', content: [{ type: 'card', data: { title: '今日运行摘要', subtitle: '2026-12-20 · 生产实例', description: '所有账号在线，定时任务按计划执行。', source: '运行状态', fields: [{ label: '收到消息', value: '1,284' }, { label: 'AI 回合', value: '312' }, { label: '失败', value: '0' }, { label: '平均耗时', value: '1.8 s' }], url: 'https://zhin.dev/console' } }] },
    { sender: { id: '10001', name: '演示用户' }, at: 16 * MINUTE, direction: 'inbound', content: [{ type: 'forward', data: { forward_id: 'preview-forward-1', title: '群聊的聊天记录', messages: [
      { name: '演示同事', content: [{ type: 'text', data: { text: '今天的发布准备完成了吗？' } }] },
      { name: '测试同学', content: [{ type: 'text', data: { text: '回归跑完了，没有失败。' } }] },
      { name: 'Zhin', content: [{ type: 'text', data: { text: '账号已连接，定时任务正常。' } }] },
    ] } }] },
    { sender: { id: 'self', name: 'Zhin' }, at: 15 * MINUTE, direction: 'outbound', content: [{ type: 'file', data: { media: { kind: 'url', value: 'https://example.com/report.pdf', file_name: '十二月运行报告.pdf' }, name: '十二月运行报告.pdf', size: 482133 } }] },
    { sender: { id: '10001', name: '演示用户' }, at: 14 * MINUTE, direction: 'inbound', content: [{ type: 'link', data: { url: 'https://zhin.dev/docs/adapters', text: '适配器能力对照表' } }] },
    { sender: { id: 'self', name: 'Zhin' }, at: 13 * MINUTE, direction: 'outbound', content: [{ type: 'text', data: { text: '掷个骰子：' } }, { type: 'dice', data: { result: 5 } }] },
    { sender: { id: 'self', name: 'Zhin' }, at: 12 * MINUTE, direction: 'outbound', content: [{ type: 'image', data: { media: { kind: 'url', value: svgCover('#1e3a8a', '#7c3aed', '♪') }, alt: '晴天' } }, { type: 'text', data: { text: '🎵 晴天 - 周杰伦\nhttps://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV' } }],
      rendering: { forms: ['image', 'text'], fallbacks: ['segment_degraded'] } },
  ],
}
const groupMembers = [
  { user_id: 10000, nickname: '群主小王', role: 'owner' },
  { user_id: 10001, nickname: '演示同事', role: 'admin' },
  { user_id: 10002, nickname: '测试同学', role: 'member' },
  { user_id: 10005, nickname: '新同学', role: 'member' },
  // The preview account itself (its endpoint key is its uid, as on QQ): an admin, so 撤回 shows on members' messages.
  { user_id: 'preview-community', nickname: 'Zhin', role: 'admin' },
]
const traceSessions = [
  { session_key: 'icqq:preview-community:group:20001', turns: 18, last_started_at: Date.now() - 12 * MINUTE, last_status: 'completed' },
  { session_key: 'icqq:preview-community:private:10001', turns: 4, last_started_at: Date.now() - 29 * MINUTE, last_status: 'failed' },
  { session_key: 'telegram:preview-support:private:777', turns: 2, last_started_at: Date.now() - 26 * 60 * MINUTE, last_status: 'completed' },
  // zhin 1.9 hashes conversation keys and names scheduled runs `schedule:<id>`; the archive sends only the key, so
  // (until zhinjs/zhin#1250 b63 adds `origin`) these cannot be placed on an account. UI_PREVIEW_SESSIONS=hashed keeps
  // only the hashed ones (the owner's report).
  { session_key: 'personal-session:v1:ab12cd34ef56a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2', turns: 3, last_started_at: Date.now() - 40 * MINUTE, last_status: 'completed' },
  { session_key: 'scene-task:v1:9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0', turns: 1, last_started_at: Date.now() - 3 * 60 * MINUTE, last_status: 'completed' },
  { session_key: 'schedule:job-daily', turns: 1, last_started_at: Date.now() - 10 * 60 * MINUTE, last_status: 'completed' },
].filter(row => process.env.UI_PREVIEW_SESSIONS !== 'hashed' || /:v1:/.test(row.session_key))
let sentCount = 0
// One clock for every chat fixture, so repeated reads (list, previews, history) agree on timestamps.
const CHAT_NOW = Date.now()
// Message events in the bounded Console journal (首页消息量与最近消息).
const now = Date.now()
const conversation = (kind, id) => ({ endpoint: { adapter: 'icqq', id: 'preview-community' }, kind, id, ...(kind === 'group' ? { name: '发布协调群' } : {}) })
const messageEvent = (eventId, minutesAgo, direction, kind, id, text, sender) => ({ runtimeId: 'ui-preview', eventId, type: 'message.receive', timestamp: now - minutesAgo * 60_000,
  data: { direction, timestamp: now - minutesAgo * 60_000, endpointKey: 'preview-community', adapter: 'icqq', conversation: conversation(kind, id), channelType: kind, channelId: id,
    content: [{ type: 'text', data: { text } }], ...(sender ? { sender } : {}) } })
const messageEvents = [
  messageEvent(1, 300, 'inbound', 'group', '20001', '早上好，今天的例会几点？', { id: '10001', name: '演示同事' }),
  messageEvent(2, 299, 'outbound', 'group', '20001', '例会在上午 10 点，会议室 3。'),
  messageEvent(3, 180, 'inbound', 'private', '10001', '帮我查一下昨天的发布记录', { id: '10001', name: '演示用户' }),
  messageEvent(4, 179, 'outbound', 'private', '10001', '昨天共发布 2 次，均已完成。'),
  messageEvent(5, 42, 'inbound', 'group', '20001', '有人知道新版本什么时候上线吗？', { id: '10005', name: '产品同学' }),
  messageEvent(6, 12, 'inbound', 'group', '20001', '今天的发布准备完成了吗？', { id: '10001', name: '演示同事' }),
  messageEvent(7, 11, 'outbound', 'group', '20001', '准备完成，等待最后确认。'),
]
// plugin.root.* fixtures (决策回放、Token 用量、群聊插话、技能助手、工具审批).
const decisionRow = (minutesAgo, extra) => ({ id: `d-${minutesAgo}`, ts: now - minutesAgo * 60_000, turn_id: `turn-${minutesAgo}`, instance_id: 'preview-community', platform: 'icqq',
  scene_id: 'group:20001', user_id: '10001', kind: 'speak_gate', outcome: 'allow', reason_code: 'addressed', reason_detail: null, payload: {}, actor: 'policy', actor_id: null, ...extra })
const HOUR = 3_600_000
const decisions = [decisionRow(11, {}),
  // Generated conversation ids (Sandbox): one is named in feature.conversations, one only shows its short id.
  decisionRow(20, { platform: 'sandbox', instance_id: 'default', scene_id: 'private:private-3f2a9c1e-5b7d-4e2f-9a1b-0c8d7e6f5a4b' }),
  decisionRow(25, { platform: 'sandbox', instance_id: 'default', scene_id: 'private:private-7c41b0d2-8e3f-4a6b-9c1d-2e5f8a7b6c4d' }),
  decisionRow(42, { outcome: 'deny', reason_code: 'cannot_speak_muted' }),
  decisionRow(55, { kind: 'ambient_decision', outcome: 'skip', reason_code: 'ambient_not_engaged', reason_detail: 'shadow', actor: 'agent', payload: {
    decision: 'shadow', confidence: 0.82, judge: 'Night Router/gemini-3.8-flash', judgeKind: 'language', judgeProfile: 'night:gemini-3.8-flash', judgeModel: 'gemini-3.8-flash',
    judgeFallbackFrom: 'DeepSeek/deepseek-v4-flash', judgeMs: 710, judgeUsage: { inputTokens: 412, outputTokens: 19 }, compare: 'quiet', compareJudge: 'OpenAI/gpt-5.5-mini' } }),
  decisionRow(180, { scene_id: 'private:10001' })]
// The shape zhin's buildUsageStats returns (gateway/usage/aggregate.ts): byModel rows keyed by the
// resolved service id (`services:<uuid>`), named by `displayName` / `providerLabel`, with the recorded
// ids in `providerIds`, and `modelLabels` for the series keys. One unresolved opaque id (a removed
// Profile) has only the model as its displayName; the Console shows it as 「未知服务 · 模型」.
// zhin batch 58 (`schemaVersion: 2`) adds driverLabel / profileName, byAgent / byPurpose, `previous`
// (with `compare: 'previous'`), sessionsTotal / othersTotals and bySession scopeKind / sceneLabel /
// shortKey / accountLabel, and `platform` of hashed keys (from the recorded origin). `previous` is the
// full window right before (`truncated: false`: the Host cuts nothing up to 31 days, 「近 30 天」 included);
// profileName / accountLabel are left out where the Host cannot name them. UI_PREVIEW_USAGE=legacy
// answers like an instance before batch 58: none of those fields, `compare` ignored (the Console then
// asks for the previous window itself). UI_PREVIEW_USAGE=truncated sends a `previous` cut short
// (`truncated: true`, as only near the epoch), which the Console shows without a change (no second request).
const legacyUsage = process.env.UI_PREVIEW_USAGE === 'legacy'
const truncatedPrevious = process.env.UI_PREVIEW_USAGE === 'truncated'
const USAGE_SERVICES = {
  night: 'services:5e6ea66f-9b1d-4c3e-8a77-2f1d0c4b535a',
  deepseek: 'services:0c8f2a51-63d4-4b8e-9f10-7a2e64c1d9b0',
  removed: 'profiles:9d41e7c2-58ab-4f6e-b2c0-1e3f5a7d8c90',
}
const usageModels = [
  { provider: USAGE_SERVICES.night, model: 'gpt-6-luna', displayName: 'Night Router · gpt-6-luna', providerLabel: 'Night Router', providerIds: ['accounts:3b7e1f20-9c4d-4a8b-bc15-6d2e0f9a1c47', USAGE_SERVICES.night], share: 0.5,
    v2: { driverLabel: 'OpenAI 兼容', profileId: 'profiles:1f0e2d3c-4b5a-4968-8776-655443322110', profileName: '夜间主力' } },
  { provider: USAGE_SERVICES.night, model: 'gpt-6-luna-mini', displayName: 'Night Router · gpt-6-luna-mini', providerLabel: 'Night Router', providerIds: [USAGE_SERVICES.night], share: 0.12, v2: { driverLabel: 'OpenAI 兼容' } },
  { provider: USAGE_SERVICES.deepseek, model: 'deepseek-v4-flash', displayName: 'DeepSeek · deepseek-v4-flash', providerLabel: 'DeepSeek', providerIds: [USAGE_SERVICES.deepseek], share: 0.3, v2: { driverLabel: 'DeepSeek' } },
  { provider: USAGE_SERVICES.removed, model: 'gemini-3.8-flash', displayName: 'gemini-3.8-flash', providerIds: [USAGE_SERVICES.removed], share: 0.08, v2: {} },
]
const usageSessionRows = [
  { sessionKey: 'icqq:preview-community:group:20001', platform: 'icqq', endpoint: 'preview-community', scope: 'group', sceneId: '20001', displayName: 'icqq · 群 产品试验群', turns: 6, calls: 9, inputTokens: 18_400, outputTokens: 2_100, cacheReadTokens: 9_800,
    v2: { scopeKind: 'group', sceneLabel: '产品试验群', accountLabel: '社区号' } },
  // The same group name on another account: told apart by the account name.
  { sessionKey: 'icqq:preview-support:group:20001', platform: 'icqq', endpoint: 'preview-support', scope: 'group', sceneId: '20001', displayName: 'icqq · 群 产品试验群', turns: 2, calls: 3, inputTokens: 5_600, outputTokens: 700, cacheReadTokens: 2_900,
    v2: { scopeKind: 'group', sceneLabel: '产品试验群', accountLabel: '客服号' } },
  { sessionKey: 'icqq:preview-community:private:10001', platform: 'icqq', endpoint: 'preview-community', scope: 'private', sceneId: '10001', displayName: 'icqq · 私聊 演示用户', turns: 2, calls: 3, inputTokens: 4_200, outputTokens: 600, cacheReadTokens: 1_100,
    v2: { scopeKind: 'private', sceneLabel: '演示用户', accountLabel: '社区号' } },
  // Hashed keys carry no address: batch 58 sends their platform (and endpoint) from the recorded origin.
  { sessionKey: 'personal-session:v1:ab12cd34ef56a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2', turns: 3, calls: 5, inputTokens: 7_300, outputTokens: 900, cacheReadTokens: 2_600,
    v2: { platform: 'icqq', endpoint: 'preview-community', accountLabel: '社区号' } },
  { sessionKey: 'scene-task:v1:9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0', turns: 1, calls: 2, inputTokens: 1_200, outputTokens: 150, cacheReadTokens: 400,
    v2: { platform: 'icqq', endpoint: 'preview-support', scopeKind: 'group' } },
  // Two HTTP API sessions: one name, two keys.
  { sessionKey: 'http:api:session:7f3a9c21-55d0-4e8b-a1c2-90b7d6e5f4a3', displayName: 'HTTP', turns: 2, calls: 2, inputTokens: 3_100, outputTokens: 400, cacheReadTokens: 900, v2: { scopeKind: 'http' } },
  { sessionKey: 'http:api:session:c41e0b8d-2f6a-4c97-b3d5-18e9a0f7c6b2', displayName: 'HTTP', turns: 1, calls: 1, inputTokens: 1_900, outputTokens: 200, cacheReadTokens: 0, v2: { scopeKind: 'http' } },
  // Scheduled runs: one task the 定时任务 list names, one it does not know.
  { sessionKey: 'schedule:job-daily', turns: 1, calls: 2, inputTokens: 2_400, outputTokens: 500, cacheReadTokens: 0, v2: {} },
  { sessionKey: 'schedule:sched_mwio9qd6_k2p8x', turns: 1, calls: 1, inputTokens: 900, outputTokens: 120, cacheReadTokens: 0, v2: {} },
  // A group without a name, on an account whose name is just its endpoint id (no accountLabel).
  { sessionKey: 'icqq:8596238:group:30002', platform: 'icqq', endpoint: '8596238', scope: 'group', sceneId: '30002', turns: 1, calls: 2, inputTokens: 2_100, outputTokens: 300, cacheReadTokens: 0, v2: {} },
]
const shortUsageKey = key => { const hashed = /^([a-z-]+):v\d+:([0-9a-f]{16,})$/u.exec(key); return hashed ? `${hashed[1]}:${hashed[2].slice(0, 8)}` : key }
const usageStats = (body = {}) => {
  const session = body.session
  // The previous window (since / until before the last 7 days) used a bit less, DeepSeek more.
  const previousWindow = typeof body.until === 'number' && body.until < now - 30 * 60_000
  const scale = previousWindow ? 0.78 : 1
  const sessions = usageSessionRows
    .filter(row => !session || (session.endsWith('*') ? row.sessionKey.startsWith(session.slice(0, -1)) : row.sessionKey.includes(session)))
    .map(({ v2, ...row }) => ({ ...row, ...(['turns', 'calls', 'inputTokens', 'outputTokens', 'cacheReadTokens'].reduce((acc, key) => ({ ...acc, [key]: Math.round(row[key] * scale) }), {})),
      ...(legacyUsage ? {} : { ...v2, shortKey: shortUsageKey(row.sessionKey), cacheWriteTokens: 0, cacheShare: row.inputTokens ? row.cacheReadTokens / row.inputTokens : 0 }) }))
  const sum = key => sessions.reduce((total, row) => total + row[key], 0)
  const since = typeof body.since === 'number' ? body.since : now - 7 * 24 * HOUR
  const until = typeof body.until === 'number' ? body.until : now
  const start = Math.floor(since / (24 * HOUR)) * 24 * HOUR
  const days = Math.max(1, Math.round((until - since) / (24 * HOUR)))
  const part = (value, share) => Math.round(value * share)
  const byModel = sum('calls') ? usageModels.map(({ share, v2, ...row }) => ({ ...row, calls: Math.max(1, part(sum('calls'), share)), inputTokens: part(sum('inputTokens'), share), outputTokens: part(sum('outputTokens'), share),
    cacheReadTokens: row.provider === USAGE_SERVICES.deepseek ? 0 : part(sum('cacheReadTokens'), share * 1.4), claimsWithoutToolCall: row.provider === USAGE_SERVICES.deepseek ? 2 : 0, ...(legacyUsage ? {} : v2) })) : []
  const key = row => `${row.provider}/${row.model}`
  const active = index => index >= days - 3
  const daily = index => active(index) ? Math.round(sum('inputTokens') / 3) : 0
  const totals = { turns: sum('turns'), calls: sum('calls'), inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'), cacheReadTokens: sum('cacheReadTokens'), cacheShare: sum('inputTokens') ? sum('cacheReadTokens') / sum('inputTokens') : 0 }
  const stats = { range: { since, until, bucket: 'day', timeZone: typeof body.timeZone === 'string' && body.timeZone ? body.timeZone : 'Asia/Shanghai' },
    totals,
    byModel,
    bySession: sessions,
    series: Array.from({ length: days }, (_, index) => ({ bucketStart: start + index * 24 * HOUR, calls: active(index) ? 4 : 0, inputTokens: daily(index), outputTokens: active(index) ? 900 : 0, cacheReadTokens: active(index) ? Math.round(sum('cacheReadTokens') / 3) : 0,
      byModel: active(index) ? Object.fromEntries(usageModels.map(row => [key(row), Math.round(daily(index) * (index === days - 1 && row.provider === USAGE_SERVICES.deepseek ? row.share * 1.6 : row.share))])) : {} })),
    modelLabels: Object.fromEntries(byModel.map(row => [key(row), row.displayName])),
    promptCacheHints: sum('calls') ? [{ provider: USAGE_SERVICES.deepseek, label: 'DeepSeek', providerIds: [USAGE_SERVICES.deepseek], zeroCacheCalls: 12, sessions: 3, reportedZeroCalls: 12, comparedPairs: 10, samePrefixPairs: 9, samePrefixRatio: 0.9 }] : [],
    segments: { history: 12_000, fixed: 6_000, user: 4_600 }, filesRead: 1, malformedLines: 0 }
  if (legacyUsage) return stats
  const tokens = share => ({ calls: Math.round(totals.calls * share), inputTokens: Math.round(totals.inputTokens * share), outputTokens: Math.round(totals.outputTokens * share), cacheReadTokens: Math.round(totals.cacheReadTokens * share), cacheWriteTokens: 0, cacheShare: totals.cacheShare })
  Object.assign(stats, {
    schemaVersion: 2,
    totals: { ...totals, cacheWriteTokens: 0, cacheShareByCall: { p50: 0.41, p90: 0.83 }, inputBasis: 'reported-all-calls', claimsWithoutToolCall: 2, unexecutedToolNotices: 0 },
    sessionsTotal: sessions.length + (sessions.length ? 3 : 0),
    othersTotals: sessions.length ? { sessions: 3, turns: 3, calls: 3, inputTokens: 1_400, outputTokens: 210, cacheReadTokens: 300, cacheWriteTokens: 0, cacheShare: 0.21 } : { sessions: 0, turns: 0, calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cacheShare: 0 },
    byAgent: sum('calls') ? [
      { agent: '@main', label: '主助手', kind: 'main', turns: Math.round(totals.turns * 0.7), ...tokens(0.64) },
      { agent: 'researcher', label: 'researcher', kind: 'agent', turns: Math.round(totals.turns * 0.2), ...tokens(0.3) },
      { agent: '@unrecorded', label: '未记录', kind: 'unrecorded', turns: Math.round(totals.turns * 0.1), ...tokens(0.06) },
    ] : [],
    byPurpose: sum('calls') ? [
      { purpose: 'chat', label: '对话', turns: Math.round(totals.turns * 0.6), ...tokens(0.58) },
      { purpose: 'agent', label: '子 Agent', turns: Math.round(totals.turns * 0.2), ...tokens(0.3) },
      { purpose: 'ambient-judge', label: '插话判断', turns: Math.round(totals.turns * 0.15), ...tokens(0.08) },
      { purpose: 'summary', label: '摘要', turns: 1, ...tokens(0.04) },
    ] : [],
  })
  if (body.compare === 'previous') {
    const length = truncatedPrevious ? Math.round((until - since) / 2) : until - since
    const previous = usageStats({ since: since - length, until: since, session })
    stats.previous = { since: since - length, until: since, truncated: truncatedPrevious, totals: previous.totals }
  }
  return stats
}
// ADR 0066 / #1250 batch 47: the merged interjection judge (UI_PREVIEW_AMBIENT=legacy answers like an older instance).
const legacyAmbient = process.env.UI_PREVIEW_AMBIENT === 'legacy'
// UI_PREVIEW_AMBIENT=unknown: the judge route answers 503 and the status RPC fails (a busy instance):
// the Console must neither assume an older instance nor write the judge mode.
const unknownAmbient = process.env.UI_PREVIEW_AMBIENT === 'unknown'
// UI_PREVIEW_JUDGE_TODAY=0: judge usage of an instance from before zhin batch 48 (judgeDaily without judgeToday).
const legacyJudgeToday = process.env.UI_PREVIEW_JUDGE_TODAY === '0'
const DAY = 24 * HOUR
const judgeDay = (daysAgo, calls, extra = {}) => ({ day: new Date(now - daysAgo * DAY).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' }), calls, failed: 0, fallbacks: 0,
  byKind: { language: Math.round(calls / 3), decision: calls - Math.round(calls / 3) }, averageMs: 640, inputTokens: calls * 410, outputTokens: calls * 18, cacheReadTokens: calls * 120, cacheWriteTokens: 0, unreportedCalls: 0, ...extra })
const ambientStatus = { enabled: true, mode: 'shadow', groups: 1, judges: ['preview/chat-small'], last24h: { spoke: 0, watched: 3, stayed_quiet: 5, skipped: 1 }, decisionShadow: { agreed: 3, disagreed: 0 },
  recent: [{ at: now - 42 * 60_000, group: 'icqq:20001', outcome: 'watched', confidence: 0.7, judge: 'decision' }, { at: now - 90 * 60_000, group: 'icqq:20001', outcome: 'stayed_quiet' }], updatedAt: now - 42 * 60_000,
  ...(legacyAmbient ? {} : {
    judges: ['DeepSeek/deepseek-v4-flash', 'Night Router/gemini-3.8-flash'],
    judgeChain: [
      { profile: 'deepseek:deepseek-v4-flash', label: 'DeepSeek/deepseek-v4-flash', kind: 'decision', role: 'primary', skippedUntil: now + 40 * 60_000, skipReason: 'quota_exhausted' },
      { profile: 'night:gemini-3.8-flash', label: 'Night Router/gemini-3.8-flash', kind: 'language', role: 'fallback' },
      { profile: 'openai:gpt-5.5-mini', label: 'OpenAI/gpt-5.5-mini', kind: 'language', role: 'compare' },
    ],
    minConfidence: 0.75,
    compare: { windowMs: DAY, agreed: 17, primaryOnly: 2, comparedOnly: 1, failed: 1, comparedProfiles: ['openai:gpt-5.5-mini'],
      byMember: [{ member: 0, profile: 'deepseek:deepseek-v4-flash', agreed: 12, primaryOnly: 2, comparedOnly: 0, failed: 1 }, { member: 1, profile: 'night:gemini-3.8-flash', agreed: 5, primaryOnly: 0, comparedOnly: 1, failed: 0 }] },
    judgeTimeZone: 'Asia/Shanghai',
    // zhin batch 48: today on the instance clock; the usage window is this day and the 6 before it.
    // UI_PREVIEW_JUDGE_TODAY=0: an instance from before batch 48 (no judgeToday) whose latest report is
    // 2 days old, so the usage table shows 「无数据」 for the days after it.
    ...(legacyJudgeToday ? {
      judgeDaily: [judgeDay(6, 12), judgeDay(4, 31, { failed: 2, fallbacks: 3 }), judgeDay(3, 18), judgeDay(2, 26, { fallbacks: 1, unreportedCalls: 2 })],
    } : {
      judgeToday: new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' }),
      judgeDaily: [judgeDay(6, 12), judgeDay(4, 31, { failed: 2, fallbacks: 3 }), judgeDay(3, 18), judgeDay(1, 26, { fallbacks: 1, unreportedCalls: 2 }), judgeDay(0, 9, { failed: 1, fallbacks: 4 })],
    }),
  }) }
// `GET /agent/inference/ambient-judge`: migrated, not yet noticed (the Console banner shows once).
let ambientJudgeNoticedAt
const ambientJudgePolicy = { profile: 'deepseek:deepseek-v4-flash', fallbacks: ['night:gemini-3.8-flash'], compare: 'openai:gpt-5.5-mini', minConfidence: 0.75, mode: 'shadow', timeoutMs: 3000 }
const ambientJudge = () => ({ policy: ambientJudgePolicy, source: 'stored',
  chain: [{ profile: 'deepseek:deepseek-v4-flash', kind: 'decision' }, { profile: 'night:gemini-3.8-flash', kind: 'language' }],
  migration: { id: 'adr-0066-ambient-judge', status: 'migrated', at: now - 3 * HOUR, graphRevision: 2, after: ambientJudgePolicy,
    rows: [
      { field: 'profile', value: 'deepseek:deepseek-v4-flash', from: 'purposes.decisions.ambient.profile' },
      { field: 'fallbacks', value: ['night:gemini-3.8-flash'], from: 'purposes.ambient (language) + purposes.ambient.fallbacks' },
      { field: 'minConfidence', value: 0.75, from: 'max(ai.trigger.ambient.minConfidence, purposes.decisions.ambient.minConfidence)' },
      { field: 'mode', value: 'shadow', from: 'ai.trigger.ambient.mode' },
    ],
    notes: [{ code: 'language-judge-became-fallback', value: 'night:gemini-3.8-flash' }, { code: 'threshold-max', value: 0.75 }],
    ...(ambientJudgeNoticedAt ? { noticedAt: ambientJudgeNoticedAt } : {}) } })
const configSource = 'ai:\n  trigger:\n    ambient:\n      mode: shadow\n      conversations:\n        - icqq:30002\n      maxPerHour: 4\n'
// rss: a plugin form with grouped fields, millisecond fields (shown in seconds) and a list.
const rssConfigSource = 'rss:\n  interval: 30\n  fetchTimeoutMs: 15000\n  retryDelayMs: 2500\n  maxItems: 10\n  proxy: ${RSS_PROXY}\n'
const rssSchema = { type: 'object', object: {
  interval: { type: 'integer', title: '检查间隔（分钟）', description: '多久检查一次订阅源。', default: 30, min: 1, 'x-group': '抓取' },
  fetchTimeoutMs: { type: 'integer', title: '请求超时', description: '单个订阅源的请求超时。', default: 15000, min: 1000, 'x-group': '抓取' },
  retryDelayMs: { type: 'integer', title: '重试间隔', default: 2000, min: 0, 'x-group': '抓取' },
  proxy: { type: 'string', title: '代理地址', description: '访问订阅源使用的 HTTP 代理。', 'x-group': '抓取' },
  maxItems: { type: 'integer', title: '每次最多推送', default: 10, min: 1, max: 50, 'x-group': '推送' },
  template: { type: 'string', title: '推送模板', component: 'textarea', description: '可用 {title}、{link}。', 'x-group': '推送' },
  mention: { type: 'boolean', title: '推送时 @全体成员', default: false, 'x-group': '推送' },
  feeds: { type: 'list', title: '订阅源', inner: { type: 'object', object: { url: { type: 'string', title: '地址', required: true }, name: { type: 'string', title: '名称' } } } },
} }
const target = { endpoint: { adapter: 'icqq', id: 'preview-community' }, kind: 'group', id: '20001' }
const taskProviders = { generation: 1, providers: [{ owner: 'root/reminder', packageName: '@zhin.js/plugin-reminder', title: '群提醒', description: '按时间在会话里发一条提醒。', schema: { type: 'object', properties: { text: { type: 'string', title: '提醒内容' }, at: { type: 'string', title: '时间' } }, required: ['text'] },
  effects: ['到点后在目标会话发送一条消息'], revision: 'r1', receipts: [], tasks: [
    { id: 'task-1', ownership: 'administrator', title: '周会提醒', target, state: 'scheduled', createdAt: now - 86_400_000, nextRunAt: now + 5 * HOUR, timezone: 'Asia/Shanghai', parameters: { text: '10 点周会' }, actions: ['pause', 'cancel', 'update'] },
    { id: 'task-2', ownership: 'administrator', title: '发布检查', target: { ...target, kind: 'private', id: '10001' }, state: 'failed', createdAt: now - 2 * 86_400_000, lastRunAt: now - 3 * HOUR, detail: '目标会话不可达', parameters: { text: '检查发布' }, actions: ['cancel'] },
  ] }] }
const scheduleList = { memory: [{ type: 'memory', id: 'heartbeat', kind: 'user-task', description: '心跳检测', expression: '0 */5 * * * *', running: true, nextExecution: now + 4 * 60_000, plugin: 'heartbeat' },
    // A plugin's own housekeeping (zhinjs/zhin#1250): kind, localized title, last run.
    { type: 'memory', id: 'rss/poll_feeds', kind: 'plugin-internal', title: '轮询 RSS 订阅', titleI18n: { en: 'Poll RSS feeds' }, displayName: '轮询 RSS 订阅', description: 'Poll RSS subscriptions', expression: '*/20 * * * * *', running: true, nextExecution: now + 12_000, plugin: 'root/rss', lastExecutedAt: now - 8_000, lastStatus: 'succeeded' },
    { type: 'memory', id: 'blackjack/cleanup', kind: 'plugin-internal', title: '清理超时的 21 点牌局', displayName: '清理超时的 21 点牌局', description: 'Abort stale blackjack sessions', expression: '*/10 * * * * *', running: true, nextExecution: now + 6_000, plugin: 'root/blackjack', lastExecutedAt: now - 4_000, lastStatus: 'succeeded' },
    { type: 'memory', id: 'bilibili/poll', kind: 'plugin-internal', title: 'B 站动态轮询', displayName: 'B 站动态轮询', expression: '*/30 * * * * *', running: true, nextExecution: now + 20_000, plugin: 'root/bilibili', lastExecutedAt: now - 10_000, lastStatus: 'failed', lastError: 'HTTP 412 风控' }],
  persistent: [{ type: 'persistent', id: 'job-daily', cronExpression: '0 0 9 * * *', prompt: '总结昨天的群聊要点', label: '每日群聊摘要', enabled: true, nextExecution: now + 14 * HOUR, lastStatus: 'ok', lastExecutedAt: now - 10 * HOUR },
    // #1250 b52: a job on another Agent, one whose Agent was removed from `ai.agents`, and a Profile routine.
    { type: 'persistent', id: 'job-research', cronExpression: '0 30 8 * * 1', prompt: '整理本周值得读的论文', label: '每周论文速递', enabled: true, agent: 'researcher', nextExecution: now + 40 * HOUR },
    { type: 'persistent', id: 'job-legacy', cronExpression: '0 0 18 * * *', prompt: '写今日日报', label: '日报', enabled: true, agent: 'old-writer', agentMissing: true, nextExecution: now + 6 * HOUR, lastStatus: 'error' },
    { type: 'persistent', id: 'profile-morning', cronExpression: '0 0 7 * * *', prompt: '早安问候', label: 'Profile 早安', enabled: true, source: 'profile', nextExecution: now + 20 * HOUR }],
  agents: ['zhin', 'researcher', 'writer'],
  capabilities: { persistent: true } }
/**
 * Persistent schedule writes (Console 重构规范 §8 receipts). A label containing `#timeout`, or
 * UI_PREVIEW_SCHEDULE=timeout for 立即执行, applies the write and then answers 504 `instance_timeout`:
 * the receipt must show 结果未知 and only offer 核对当前状态, which then finds the write.
 */
const scheduleTimeout = process.env.UI_PREVIEW_SCHEDULE === 'timeout'
const manualRuns = []
function scheduleWrite(type, input) {
  const jobs = scheduleList.persistent
  const job = jobs.find(item => item.id === input.id)
  if (type === 'schedule:add') {
    const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim() : undefined
    const id = `console-${Date.now().toString(36)}`
    const created = { type: 'persistent', id, label: label ?? id, cronExpression: String(input.cronExpression ?? ''), scheduleKind: input.scheduleKind ?? 'solar', actionKind: input.actionKind ?? 'agent',
      prompt: typeof input.prompt === 'string' ? input.prompt : '', enabled: true, nextExecution: Date.now() + 2 * HOUR,
      ...(typeof input.template === 'string' ? { template: input.template } : {}), ...(typeof input.tool === 'string' ? { tool: input.tool } : {}),
      ...(input.webhook && typeof input.webhook === 'object' ? { webhook: { url: input.webhook.url, method: input.webhook.method } } : {}) }
    jobs.push(created)
    return { data: { job: created, success: true }, timeout: Boolean(label?.includes('#timeout')) }
  }
  if (!job) return { error: `任务不存在: ${input.id}` }
  if (type === 'schedule:update') {
    for (const key of ['cronExpression', 'prompt', 'scheduleKind', 'agent']) if (typeof input[key] === 'string') job[key] = input[key]
    if (typeof input.label === 'string') job.label = input.label.trim()
    return { data: { job, success: true }, timeout: job.label.includes('#timeout') }
  }
  if (type === 'schedule:run') {
    manualRuns.push({ runId: `run-${manualRuns.length + 1}`, jobId: job.id, label: job.label, source: 'manual', queuedAt: Date.now(), status: 'running', attemptCount: 1 })
    return { data: { success: true, id: job.id }, timeout: scheduleTimeout }
  }
  if (type === 'schedule:remove') jobs.splice(jobs.indexOf(job), 1)
  else job.enabled = type === 'schedule:resume'
  return { data: { success: true }, timeout: job.label?.includes('#timeout') }
}
const assistantJobs = { eventsActive: true, jobs: [{ id: 'job-daily', label: '每日群聊摘要', enabled: true, state: { lastStatus: 'ok', nextRunAtMs: now + 14 * HOUR } }, { id: 'job-watch', label: '错误巡检', enabled: true, state: { lastStatus: 'error', lastError: 'timeout', nextRunAtMs: now + HOUR } }] }
const toolApprovals = { available: true, pending: [{ id: 'approval-1', toolName: 'shell.exec', sessionKey: 'icqq:preview-community:group:20001', requesterId: '10001', createdAt: now - 5 * 60_000, expiresAt: now + 25 * 60_000, status: 'pending', args: { command: 'ls' } },
  { id: 'approval-2', toolName: 'file.write', sessionKey: 'personal-session:v1:ab12cd34ef56a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2', requesterId: null, createdAt: now - 2 * 60_000, expiresAt: now + 28 * 60_000, status: 'pending', args: { path: 'notes.md' } }] }
// 客户花费（zhinjs/zhin#1723）：接近上限、到上限、没有上限、已从配置移除、没有价格的模型和未归属会话。
const spendTotals = (cost, calls, input, extra = {}) => ({ cost, tokens: Math.round(input * 1.2), inputTokens: input, outputTokens: Math.round(input * 0.2), cacheReadTokens: Math.round(input * 0.4), images: 0, calls, estimatedCalls: 0, unpricedCalls: 0, ...extra })
const aiSpend = (body = {}) => {
  const today = new Date().toISOString().slice(0, 10)
  const model = (service, name, ...rest) => ({ service, model: name, ...spendTotals(...rest) })
  const customer = (id, name, totals, current, models, configured = true) => ({ id, name, configured, ...totals, current: { tokens: totals.tokens, cost: totals.cost, ...current }, models })
  return {
    enabled: true, currency: 'CNY', timeZone: 'Asia/Shanghai', period: 'month', currentPeriod: { from: `${today.slice(0, 7)}-01`, to: today },
    current: { cost: 143.68, tokens: 9_812_000, maxCost: 300 }, range: { from: body.from ?? `${today.slice(0, 7)}-01`, to: body.to ?? today },
    total: spendTotals(143.68, 2_304, 8_176_000, { estimatedCalls: 6, unpricedCalls: 12 }),
    customers: [
      customer('tea-shop', '茶小满旗舰店', spendTotals(50.02, 902, 3_020_000), { maxCost: 50 }, [model('DeepSeek', 'deepseek-v4-flash', 38.5, 820, 2_600_000), model('Night Router', 'gpt-6-luna', 11.52, 82, 420_000)]),
      customer('gym', '力动健身会员群', spendTotals(41.3, 640, 2_300_000, { estimatedCalls: 6 }), { maxCost: 50 }, [model('DeepSeek', 'deepseek-v4-flash', 41.3, 640, 2_300_000, { estimatedCalls: 6 })]),
      customer('school', '晨星培训', spendTotals(32.06, 510, 1_900_000), { maxTokens: 8_000_000 }, [model('DeepSeek', 'deepseek-v4-flash', 32.06, 510, 1_900_000)]),
      customer('bakery', '麦田烘焙', spendTotals(0.0042, 14, 2_100, { unpricedCalls: 12 }), {}, [model('DeepSeek', 'deepseek-v4-flash', 0.0042, 2, 300), model('Night Router', 'gemini-3.8-flash', 0, 12, 1_800, { unpricedCalls: 12 })]),
      customer('old-cafe', 'old-cafe', spendTotals(12.1, 180, 600_000), {}, [model('DeepSeek', 'deepseek-v4-flash', 12.1, 180, 600_000)], false),
      // UI_PREVIEW_AI_SPEND=many: a long list with a very long name.
      ...(process.env.UI_PREVIEW_AI_SPEND === 'many' ? Array.from({ length: 40 }, (_, index) => customer(`c${index}`, index ? `客户 ${index}` : '名字特别长的客户'.repeat(8), spendTotals(0, 0, 0), { maxCost: 20 }, [])) : []),
    ],
    unassigned: { ...spendTotals(8.1958, 58, 353_900), models: [model('DeepSeek', 'deepseek-v4-flash', 8.1958, 58, 353_900)], sources: [
      { source: 'icqq:group:20001', ...spendTotals(6.2, 40, 270_000) },
      { source: 'icqq:private:10001', ...spendTotals(1.9958, 18, 83_900) },
    ] },
  }
}
const pluginRoot = {
  'ai-spend': body => process.env.UI_PREVIEW_AI_SPEND === 'off' ? { enabled: false } : aiSpend(body),
  decisions: body => ({ persistent: true, items: decisions.filter(row => (!body.platform || row.platform === body.platform) && (!body.sceneId || row.scene_id === body.sceneId)), nextBefore: null }),
  'usage-stats': body => usageStats(body),
  ambient: () => ambientStatus,
  skills: () => ({ enabled: true, tasks: [], totals: { calls: 0 }, recent: [], updatedAt: null }),
  'tool-approvals': () => toolApprovals,
  control: () => ({ available: true, revision: 1, persistent: true, instance: { emergency_stop: false, muted: false, read_only: false, mention_only: true } }),
}
// Object tree fixtures (feature.* ADR 0050 / 0055, chat-roles.list|grant|revoke ADR 0056).
const LEVELS = ['global', 'adapter', 'endpoint', 'conversation']
const features = [
  { plugin: 'welcome', displayName: '群欢迎', levels: LEVELS, hasSchema: true, globalEnabled: true, conversationFields: ['text'] },
  { plugin: 'repeater', displayName: '复读机', levels: LEVELS, hasSchema: false, globalEnabled: true, conversationFields: [] },
  // Nested plugin: locked wherever its parent (repeater) is off above, here below the preview-community account.
  { plugin: 'repeater/echo', displayName: '复读机 · 回声', levels: LEVELS, hasSchema: false, globalEnabled: true, conversationFields: [] },
  { plugin: 'rss', displayName: '订阅推送', levels: ['global', 'adapter', 'endpoint'], hasSchema: true, globalEnabled: false },
]
const conversations = [
  { key: 'icqq/preview-community/group:20001', name: '产品试验群', hasOverrides: true, overrides: [{ plugin: 'welcome', fields: ['text'], updatedAt: Date.now() - 3_600_000 }], lastActiveAt: Date.now() - 60_000 },
  { key: 'icqq/preview-community/private:10001', name: '演示用户', hasOverrides: false, overrides: [], lastActiveAt: Date.now() - 120_000 },
  { key: 'icqq/preview-community/group:a%2Fb', name: '带斜杠的群 a/b', hasOverrides: true, overrides: [{ plugin: 'repeater', enabled: false, fields: [] }] },
  { key: 'sandbox/default/private:private-3f2a9c1e-5b7d-4e2f-9a1b-0c8d7e6f5a4b', name: '调试小号', hasOverrides: false, overrides: [], lastActiveAt: Date.now() - 20 * 60_000 },
]
const chatRoles = [
  { level: 'global', key: '', adapter: 'icqq', userId: '10000', role: 'owner', source: 'grant', grantedBy: 'console:user:u-owner', grantedByName: '部署者小王', grantedAt: Date.now() - 30 * 86_400_000 },
  { level: 'adapter', key: 'icqq', adapter: 'icqq', userId: '10002', role: 'admin', source: 'grant', grantedBy: 'console:owner', grantedAt: Date.now() - 86_400_000 },
  { level: 'adapter', key: 'icqq', adapter: 'icqq', userId: '10006', role: 'owner', source: 'grant', grantedBy: 'console:owner', grantedAt: Date.now() - 2 * 86_400_000 },
  { level: 'endpoint', key: 'icqq/preview-community', adapter: 'icqq', userId: '10003', role: 'trusted', source: 'grant', grantedBy: 'console:owner', grantedAt: Date.now() - 7_200_000 },
  { level: 'conversation', key: 'icqq/preview-community/group:20001', adapter: 'icqq', userId: '10004', role: 'admin', source: 'grant', grantedBy: 'console:owner', grantedAt: Date.now() - 3_600_000 },
]
// Configuration imports waiting for 「导入」/「忽略」 (chat-roles.imports.list|resolve, ADR 0060 §4.2).
// UI_PREVIEW_IMPORTS=legacy: an older Host without the RPCs; =unknown: resolve never answers in time (结果未知).
const importsMode = process.env.UI_PREVIEW_IMPORTS ?? 'items'
const chatRoleImports = {
  personalPending: [{ id: '0a1b2c3d4e5f60718293a4b5', consoleUserId: 'u-alice', adapter: 'icqq', userId: '10007', seenAt: Date.now() - 2 * 3_600_000 }],
  pending: [
    { id: '1b2c3d4e5f60718293a4b5c6', source: 'icqq.endpoints[0].master', level: 'endpoint', key: 'icqq/preview-community',
      adapter: 'icqq', userId: '10008', role: 'owner', seenAt: Date.now() - 3_600_000 },
    { id: '2c3d4e5f60718293a4b5c6d7', source: 'ai.trigger.trusted', level: 'global', key: '', adapter: 'icqq', userId: '10000', role: 'trusted', seenAt: Date.now() - 3_600_000 },
    // An adapter that is not loaded: importing it answers skipped / unknown-adapter (and still leaves the list).
    { id: '3d4e5f60718293a4b5c6d7e8', source: 'discord.endpoints[0].master', level: 'adapter', key: 'discord', adapter: 'discord', userId: '55501', role: 'owner', seenAt: Date.now() - 3_600_000 },
    // A scope key this Console cannot read: shown as 无法识别的条目, ignorable by id.
    { id: '4e5f60718293a4b5c6d7e8f9', source: 'legacy.masters', level: 'endpoint', key: 'icqq', adapter: 'icqq', userId: '10010', role: 'trusted', seenAt: Date.now() - 3_600_000 },
  ],
}
// People behind chat identities (ADR 0060 §7): chat-principals.list, chat-identities.recent|me|bind-code.create.
const chatPeople = [
  { id: 'cp_wangowner7k2m4q3x5z6a7b8c9d', displayName: '小王（部署者）', createdAt: Date.now() - 30 * 86_400_000,
    identities: [{ adapter: 'icqq', userId: '10000', linkMethod: 'code', lastSeenAt: Date.now() - 3 * MINUTE, lastDisplayName: '群主小王' },
      { adapter: 'telegram', userId: '5551234', linkMethod: 'manual', lastSeenAt: Date.now() - 26 * 60 * MINUTE, lastDisplayName: 'wang' }],
    roles: [chatRoles[0]], consoleLink: { consoleUserId: 'u-owner', consoleDisplayName: '部署者小王', linkedVia: 'code', linkedAt: Date.now() - 29 * 86_400_000 }, unverified: true },
  { id: 'cp_demo2colleague3x5z6a7b8c9d', identities: [{ adapter: 'icqq', userId: '10002', linkMethod: 'implicit', lastSeenAt: Date.now() - 4 * MINUTE, lastDisplayName: '测试同学' }],
    roles: [chatRoles[1]] },
  { id: 'cp_trusted4helper5z6a7b8c9d2e', displayName: '运维值班', identities: [{ adapter: 'icqq', userId: '10003', linkMethod: 'implicit', lastSeenAt: Date.now() - 50 * MINUTE }],
    roles: [chatRoles[3]] },
]
/** Chat-people writes; `null`: answered by its own branch below (applied there only without UI_PREVIEW_CHAT_WRITE). */
let ownerGranted = false
const chatWrites = new Map([
  ['chat-principals.rename', body => { const person = chatPeople.find(item => item.id === body.principalId); if (person) person.displayName = body.displayName || undefined; return 'saved' }],
  ['chat-principals.split', body => {
    const person = chatPeople.find(item => item.identities.some(identity => identity.adapter === body.adapter && identity.userId === body.userId))
    if (!person || person.identities.length < 2) return 'unchanged'
    const index = person.identities.findIndex(identity => identity.adapter === body.adapter && identity.userId === body.userId)
    chatPeople.push({ id: `cp_split${Date.now().toString(36)}`, identities: person.identities.splice(index, 1), roles: [] })
    return 'saved'
  }],
  ['chat-principals.merge', body => {
    const into = chatPeople.find(item => item.id === body.into?.principalId), from = chatPeople.find(item => item.id === body.from?.principalId)
    if (!into || !from || into === from) return 'unchanged'
    into.identities.push(...from.identities); into.roles.push(...from.roles)
    chatPeople.splice(chatPeople.indexOf(from), 1)
    return 'saved'
  }],
  ['chat-blocks.add', process.env.UI_PREVIEW_CHAT_WRITE ? body => { chatBlocks.unshift({ level: body.level, key: body.key ?? '', adapter: body.adapter, userId: body.userId, blockedAt: Date.now() }); return 'saved' } : null],
  ['chat-blocks.remove', process.env.UI_PREVIEW_CHAT_WRITE ? body => {
    const index = chatBlocks.findIndex(entry => entry.key === (body.key ?? '') && entry.adapter === body.adapter && entry.userId === body.userId)
    if (index >= 0) chatBlocks.splice(index, 1)
    return 'saved'
  } : null],
  ['chat-roles.grant', process.env.UI_PREVIEW_CHAT_WRITE ? () => { ownerGranted = true; return 'saved' } : null],
  ['chat-identities.bind-code.create', null],
])
// 黑名单 (chat-blocks.*). UI_PREVIEW_BLOCKS=legacy: a Host without the RPCs; =empty: nobody blocked.
const chatBlocks = process.env.UI_PREVIEW_BLOCKS === 'empty' ? [] : [
  { level: 'global', key: '', adapter: 'icqq', userId: '10005', displayName: '新同学', blockedBy: 'user:u-owner', blockedAt: Date.now() - 20 * MINUTE },
  { level: 'conversation', key: 'icqq/preview-community/group:20001', adapter: 'icqq', userId: '10003', blockedBy: 'chat:icqq:10004', blockedAt: Date.now() - 26 * 60 * MINUTE },
  { level: 'adapter', key: 'telegram', adapter: 'telegram', userId: '777', displayName: 'support-user', blockedBy: 'user:u-owner', blockedAt: Date.now() - 3 * 86_400_000 },
]
const recentSpeakers = [
  { adapter: 'icqq', userId: '10001', lastSeenAt: Date.now() - 2 * MINUTE, lastDisplayName: '演示同事', principalId: 'implicit:icqq:10001' },
  { adapter: 'icqq', userId: '10002', lastSeenAt: Date.now() - 4 * MINUTE, lastDisplayName: '测试同学', principalId: 'cp_demo2colleague3x5z6a7b8c9d' },
  { adapter: 'icqq', userId: '10005', lastSeenAt: Date.now() - 14 * MINUTE, lastDisplayName: '新同学', principalId: 'implicit:icqq:10005' },
  { adapter: 'telegram', userId: '777', lastSeenAt: Date.now() - 26 * 60 * MINUTE, lastDisplayName: 'support-user', principalId: 'implicit:telegram:777' },
]
const chain = key => {
  const parts = key ? key.split('/') : []
  return ['', parts[0], parts.slice(0, 2).join('/'), parts.length > 2 ? key : undefined].filter((value, index) => index === 0 || (value && index <= parts.length))
}
// Plugin pages (插件 / 详情 / 市场, ADR 0054 §4): instance plugins, gateway packages and transactions.
const management = (instanceKey, packageName, version, extra = {}) => ({ packageName, instanceKey, installed: true, plugin: true, declared: true, version, revision: 'preview-r1',
  projectRevision: 'preview-p1', status: 'enabled', dependencies: 'passed', validation: { valid: true, errors: [], missingEnv: [] }, generation: 4, published: true,
  readiness: 'ready', restartRequired: false, disabled: false, issues: [], verification: 'not-configured', ...extra })
const instancePlugins = [
  { name: 'welcome', description: '新成员入群时发送欢迎语', status: 'active', instanceKey: 'welcome', packageName: '@zhin.js/plugin-welcome', version: '1.4.0', manageable: true, packageRoot: './node_modules/@zhin.js/plugin-welcome',
    features: [{ name: 'command', icon: 'Terminal', desc: '命令', count: 2, items: [{ name: 'welcome', desc: '查看或修改欢迎语' }, { name: 'welcome-test' }] }, { name: 'middleware', icon: 'Layers', desc: '中间件', count: 1, items: [{ name: 'welcome-join' }] }],
    management: management('welcome', '@zhin.js/plugin-welcome', '1.4.0') },
  { name: 'repeater', description: '复读群里连续出现的消息', status: 'active', instanceKey: 'repeater', packageName: '@zhin.js/plugin-repeater', version: '1.1.4', manageable: true, packageRoot: './node_modules/@zhin.js/plugin-repeater',
    features: [{ name: 'middleware', icon: 'Layers', desc: '中间件', count: 1, items: [{ name: 'repeater' }] }], management: management('repeater', '@zhin.js/plugin-repeater', '1.1.4') },
  { name: 'rss', description: '订阅 RSS 并推送到会话', status: 'inactive', instanceKey: 'rss', packageName: '@zhin.js/plugin-rss', version: '0.9.2', manageable: true, packageRoot: './node_modules/@zhin.js/plugin-rss',
    features: [], management: management('rss', '@zhin.js/plugin-rss', '0.9.2', { status: 'missing-config', published: false, generation: null, readiness: 'unknown', validation: { valid: false, errors: [{ path: '$.feeds', message: '至少需要一个订阅源' }], missingEnv: ['RSS_PROXY'] } }) },
]
const gatewayPackages = { packageManager: 'pnpm@9.0.2', packages: [
  { name: '@zhin.js/plugin-welcome', range: '^1.4.0', dependencyType: 'dependencies', installedVersion: '1.4.0', catalog: 'market' },
  { name: '@zhin.js/plugin-repeater', range: '^1.1.0', dependencyType: 'dependencies', installedVersion: '1.1.4', catalog: 'market' },
  { name: '@zhin.js/plugin-rss', range: '^0.9.0', dependencyType: 'dependencies', installedVersion: '0.9.2', catalog: 'market' },
  { name: '@zhin.js/adapter-qq', range: '^2.0.0', dependencyType: 'dependencies', installedVersion: '2.0.1', catalog: 'adapter' },
  { name: 'zhin.js', range: '^1.1.0', dependencyType: 'dependencies', installedVersion: '1.1.9' },
] }
// gateway.version.check (zhinjs/console#64): UI_PREVIEW_VERSIONS=offline (registry unreachable) | incomplete (deadline hit, list truncated) | unsupported (older Host).
const versionMode = process.env.UI_PREVIEW_VERSIONS ?? 'newer'
const versionRow = (name, range, installed, latest, wanted, flags) => ({
  name, range, installed, latest: versionMode === 'offline' ? null : latest, wanted: versionMode === 'offline' ? null : wanted,
  latestInRange: false, updateAvailable: false, needsMigrate: false, ...(versionMode === 'offline' ? {} : flags),
})
const versionReport = () => ({
  gateway: '1.6.1',
  checkedAt: Date.now() - 42 * 60_000,
  registryReachable: versionMode !== 'offline',
  ...(versionMode === 'incomplete' ? { incomplete: true, truncated: true } : {}),
  packages: [
    versionRow('zhin.js', '^1.1.0', '1.1.9', '2.0.0', '1.7.2', { updateAvailable: true, needsMigrate: true }),
    versionRow('@zhin.js/gateway', null, '1.6.1', '1.7.0', null, { needsMigrate: true }),
    versionRow('@zhin.js/console-client', '^1.4.0', '1.4.2', '1.4.2', '1.4.2', { latestInRange: true }),
    versionRow('@zhin.js/adapter-qq', '^2.0.0', '2.0.1', '2.1.0', '2.1.0', { latestInRange: true, updateAvailable: true }),
    versionRow('@zhin.js/plugin-repeater', '^1.1.0', '1.1.4', '1.2.0', '1.2.0', { latestInRange: true, updateAvailable: true }),
    versionRow('@zhin.js/plugin-welcome', '^1.4.0', '1.4.0', '1.4.0', '1.4.0', { latestInRange: true }),
  ].map(item => versionMode === 'incomplete' && /plugin-(repeater|welcome)$/u.test(item.name)
    ? { ...item, latest: null, wanted: null, latestInRange: false, updateAvailable: false, needsMigrate: false }
    : item),
})
const marketUpdates = [{ name: '@zhin.js/plugin-repeater', current: '1.1.4', latest: '1.2.0' }]
const marketPlugins = [
  ['@zhin.js/plugin-welcome', '群欢迎', '新成员入群时发送欢迎语，可按会话覆盖。', 'feature', 3200],
  ['@zhin.js/plugin-repeater', '复读机', '复读群里连续出现的消息。', 'game', 2100],
  ['@zhin.js/plugin-rss', 'RSS 订阅', '订阅 RSS 并推送到会话。', 'service', 1800],
  ['@zhin.js/adapter-qq', 'QQ 官方机器人', '接入 QQ 官方机器人平台。', 'adapter', 5400],
  ['@zhin.js/plugin-calendar', '日程提醒', '在会话里创建日程并按时提醒。', 'util', 960],
  ['zhin-plugin-weather', '天气', '查询城市天气，第三方插件。', 'util', 420],
].map(([name, displayName, description, category, monthly]) => ({ name, displayName, version: '1.2.0', description, author: name.startsWith('@zhin.js') ? 'zhinjs' : 'community', isOfficial: name.startsWith('@zhin.js'),
  official: name.startsWith('@zhin.js'), category, keywords: ['zhin', category], npm: `https://www.npmjs.com/package/${name}`, date: '2026-10-28T00:00:00Z', downloads: { weekly: Math.round(monthly / 4), monthly } }))
const pluginPermissions = [
  { permission: 'welcome:read', plugin: 'welcome', level: 'read', description: '查看欢迎语统计' },
  { permission: 'welcome:test', plugin: 'welcome', level: 'operate', description: '发送测试欢迎语' },
  { permission: 'welcome:config.write', plugin: 'welcome', level: 'manage', description: '修改欢迎模板' },
]
const previewCommands = [
  { id: 'root/welcome\u0000zhin.command\u0000welcome', owner: 'root/welcome', name: 'welcome', description: '查看或修改欢迎语', permits: ['group(admin)'] },
  { id: 'root/rss\u0000zhin.command\u0000rss add', owner: 'root/rss', name: 'rss add', description: '添加订阅', permits: [] },
  { id: 'root/admin\u0000zhin.command\u0000kick', owner: 'root/admin', name: 'kick', description: '把成员移出群聊', permits: ['group()', 'role(owner@global,admin@adapter)', 'bot:admin', 'platform-permission:kick'] },
]
/** Permit explanation in the Host's shape (`@zhin.js/permission` explainPermitRules), simplified. */
function permitPreview(rule, index, body) {
  const call = /^(adapter|group|private|channel|user|role)\(([^)]*)\)$/u.exec(rule)
  const prefixed = /^(platform|platform-role|platform-permission|bot|bot-role|bot-permission):(.+)$/u.exec(rule)
  const kind = call ? call[1] : prefixed ? prefixed[1] : /^(owner|admin|trusted)(@\w+)?$/u.test(rule) ? 'role' : 'unknown'
  const values = call ? call[2].split(',').map(item => item.trim()).filter(Boolean) : prefixed ? [prefixed[2]] : kind === 'role' ? [rule] : undefined
  if (kind === 'group') return { index, rule, kind, values: values?.length ? values : [''], outcome: body.target ? (body.target.kind === 'group' ? 'match' : 'mismatch') : 'unknown', reason: '会话类型条件' }
  if (kind.startsWith('bot')) return { index, rule, kind, values, outcome: 'unknown', reason: '机器人账号在本会话的平台身份未知（未声明 scene.selfStanding）' }
  if (kind === 'role') return { index, rule, kind, values, outcome: body.sender?.chatRole === undefined ? 'unknown' : 'mismatch', reason: '按当前会话的层级链计算 zhin 角色' }
  return { index, rule, kind, ...(values ? { values } : {}), outcome: 'unknown', reason: '没有提供假设平台身份' }
}
function transactionResult(operation, packages) {
  const authorized = packages.map(spec => { const at = spec.lastIndexOf('@'); const name = at > 0 ? spec.slice(0, at) : spec; return { name, ...(at > 0 ? { version: spec.slice(at + 1) } : {}), spec, source: 'market' } })
  const base = { id: `preview-${Date.now()}`, operation, packages: authorized, instance: { before: 'running', after: 'running' }, startedAt: Date.now() - 4200, finishedAt: Date.now(), logTail: [] }
  // The adapter needs its first configuration (needsConfiguration); the calendar update shows a rollback.
  if (operation === 'install' && authorized.some(item => item.name === '@zhin.js/adapter-qq')) {
    return { ...base, ok: true, status: 'succeeded', needsConfiguration: [{ name: '@zhin.js/adapter-qq', instanceKey: 'qq', missing: ['endpoints'], missingEnv: ['QQ_SECRET'] }] }
  }
  if (operation === 'uninstall' && authorized.some(item => item.name === '@zhin.js/plugin-rss')) {
    return { ...base, ok: false, status: 'rolledBack', failedPhase: 'start-instance', error: '实例在 30 秒内没有就绪', logTail: ['[rss] feeds is required', 'instance exited with code 1'] }
  }
  return { ...base, ok: true, status: 'succeeded' }
}

// Layered values for the 功能 tab: welcome.text overridden on the icqq adapter and in group 20001,
// repeater switched off on the preview-community account (so its conversations are locked), rss off globally.
function featureDetail(body) {
  const feature = features.find(item => item.plugin === body.plugin) ?? features[0]
  const level = body.level
  const key = body.key ?? ''
  const base = { revision: 'preview-1', plugin: feature.plugin, level, key, levels: feature.levels, conversationFields: feature.conversationFields ?? [] }
  // UI_PREVIEW_DB=memory: the project database cannot store conversation overrides (lost on restart).
  const persistence = { persistent: !memoryDatabase }
  if (feature.plugin === 'welcome') {
    const properties = { text: { type: 'string', title: '欢迎语', default: '欢迎新朋友' }, mention: { type: 'boolean', title: '@新成员', default: true } }
    const schema = { type: 'object', properties: level === 'conversation' ? { text: properties.text } : properties }
    const onIcqq = key === 'icqq' || key.startsWith('icqq/')
    const inGroup = key === 'icqq/preview-community/group:20001'
    const text = inGroup ? '欢迎来到产品试验群' : onIcqq ? '欢迎来到 icqq 社区' : '欢迎新朋友'
    const values = level === 'global' ? { text: '欢迎新朋友', mention: true } : level === 'adapter' && onIcqq ? { text } : inGroup ? { text } : {}
    return { ...base, ...persistence, schema, values, effective: { text, mention: true }, sources: { '/text': inGroup ? 'conversation' : onIcqq ? 'adapter' : 'global', '/mention': 'global' }, enabled: true }
  }
  if (feature.plugin === 'repeater/echo') {
    const below = key.startsWith('icqq/preview-community/') || key === 'icqq/preview-community'
    return { ...base, ...persistence, schema: null, values: {}, effective: {}, sources: {}, enabled: !below, ...(below && key !== 'icqq/preview-community' ? { lockedBy: 'endpoint' } : {}) }
  }
  if (feature.plugin === 'repeater') {
    const account = key === 'icqq/preview-community'
    const below = key.startsWith('icqq/preview-community/')
    return { ...base, schema: null, values: account ? { enabled: false } : {}, effective: {}, sources: account ? { '/enabled': 'endpoint' } : {},
      enabled: !(account || below), ...(below ? { lockedBy: 'endpoint' } : {}) }
  }
  const schema = { type: 'object', properties: { interval: { type: 'integer', title: '检查间隔（分钟）', default: 30 } } }
  return { ...base, schema, values: level === 'global' ? { interval: 30 } : {}, effective: { interval: 30 }, sources: { '/interval': 'global' }, enabled: false,
    ...(level === 'global' ? {} : { lockedBy: 'global' }) }
}
const loginTasks = [
  { id: 'preview-login-1', adapter: 'telegram', endpointKey: 'preview-support', type: 'sms', payload: { message: '平台要求输入短信验证码完成登录。', phone: '+86 138****0000' }, createdAt: Date.now() - 60_000, expiresAt: Date.now() + 240_000 },
]
// 「需要你处理」(attention.list). UI_PREVIEW_ATTENTION=empty: nothing to do; =legacy: an older Host
// without attention.list (Unknown RPC), so the Console falls back to its own derivation.
const attentionMode = process.env.UI_PREVIEW_ATTENTION ?? 'items'
const attentionAt = minutes => new Date(Date.now() - minutes * 60_000).toISOString()
const attentionItems = en => [
  { id: 'login.pending:3f1a90c2', revision: 'a1', kind: 'login.pending', severity: 'danger', source: 'login-assist', since: attentionAt(1),
    subject: { adapter: 'telegram', endpointKey: 'preview-support', loginTaskId: 'preview-login-1' },
    title: en ? 'telegram / preview-support is waiting to sign in' : 'telegram / preview-support 等待登录',
    detail: en ? 'Complete the SMS code step to bring it online; the sign-in is cancelled if it times out.' : '需要完成短信验证才能上线，超时后登录会被取消。',
    action: { label: en ? 'Open sign-in' : '去处理登录', path: '/scope/telegram/preview-support?tab=access' } },
  { id: 'plugin.dependencies:9b2c11e0', revision: 'b1', kind: 'plugin.dependencies', severity: 'danger', source: 'plugins', since: attentionAt(42), subject: { plugin: 'rss' },
    title: en ? 'Dependencies of plugin rss are not met' : '插件 rss 的依赖未满足', detail: 'Required service "database" is not provided by any plugin',
    action: { label: en ? 'Open plugin' : '查看插件', path: '/plugins/rss' } },
  { id: 'tool-approval.pending:77aa0b13', revision: 'c1', kind: 'tool-approval.pending', severity: 'warning', source: 'tool-approvals', since: attentionAt(3), subject: { approvalId: 'appr-1' },
    title: en ? 'Tool group_kick is waiting for approval' : '工具 group_kick 等待审批',
    detail: en ? 'Requested in session icqq:preview-community:group:20001; it is denied if nobody decides in time.' : '来自会话 icqq:preview-community:group:20001；超时无人处理会被拒绝。',
    action: { label: en ? 'Review' : '去审批', path: '/ops/schedules?tab=admin' } },
  { id: 'config.literal-secrets:0d0c5e44', revision: 'd1', kind: 'config.literal-secrets', severity: 'warning', source: 'config', since: attentionAt(180),
    title: en ? 'Secrets stored as plain text in the configuration: 2' : '配置文件中有 2 个明文密钥',
    detail: en ? 'http.token, telegram.endpoints[0].token. Run zhin doctor --fix to move them to .env as ${…} references.' : 'http.token、telegram.endpoints[0].token。运行 zhin doctor --fix 把它们移到 .env 并改为 ${…} 引用。',
    action: { label: en ? 'Open configuration' : '打开配置文件', path: '/ops/config' } },
  { id: 'mcp.disconnected:51e2a7d9', revision: 'e1', kind: 'mcp.disconnected', severity: 'warning', source: 'mcp', since: attentionAt(25), subject: { mcpServer: 'web-search' },
    title: en ? 'MCP server web-search failed to connect' : 'MCP 服务 web-search 连接失败', detail: en ? 'Authentication failed: HTTP 401. The Agent cannot use its tools for now.' : '认证失败：HTTP 401。Agent 暂时无法调用它提供的工具。',
    action: { label: en ? 'Open MCP' : '查看 MCP', path: '/introspection?tab=mcp' } },
  { id: 'chat-roles.import-pending', revision: 'g1', kind: 'chat-roles.import-pending', severity: 'warning', source: 'chat-roles', since: attentionAt(60),
    title: en ? '5 people lists or identity links in the configuration wait for confirmation' : '配置中有 5 条人员名单或身份链接等待确认',
    detail: en ? 'Nothing is granted until you "Import" or "Ignore" each one.' : '逐条「导入」或「忽略」前不会授予任何角色或关联。',
    links: [{ consoleUserId: 'u-alice', identities: [{ adapter: 'icqq', userIdTail: '0007' }] }],
    action: { label: en ? 'Review imports' : '去处理', path: '/scope?tab=roles' } },
  { id: 'logs.errors:811c9dc5', revision: 'f1', kind: 'logs.errors', severity: 'info', source: 'logs', since: attentionAt(95),
    title: en ? 'Errors in the logs: 7' : '日志里有 7 条错误', detail: en ? 'Persistent log count; it restarts after logs are cleaned up.' : '持久日志统计；清理日志后重新计数。',
    action: { label: en ? 'Open error logs' : '打开错误日志', path: '/logs?level=error' } },
]
const adapterStatus = { adapterKey: 'icqq', displayName: 'ICQQ', page: '/icqq', docsUrl: 'https://example.invalid/docs/icqq', canAdd: true, canRemove: true, configStore: true,
  fields: [{ key: 'uin', type: 'string', required: true, env: false, secret: false, label: 'QQ 号' }, { key: 'password', type: 'string', required: false, env: true, secret: true, label: '密码' }],
  running: [{ id: 'preview-community', mode: 'qrcode' }], configured: [{ id: 'preview-community', instanceId: 'preview-i1', values: { uin: '10000' } }, { id: 'preview-archive', instanceId: 'preview-i2', values: { uin: '10009' } }], actions: [],
  // Managed account directory (headless rows, zhinjs/zhin#1250): one running account, one stopped.
  // UI_PREVIEW_ADAPTER=migration: the accounts still come from the configuration file (首次迁移).
  runtime: { adapterId: 'adapter:icqq', generation: 1, revision: process.env.UI_PREVIEW_ADAPTER === 'migration' ? null : 3, needsMigration: process.env.UI_PREVIEW_ADAPTER === 'migration',
    canManage: true, canMigrate: process.env.UI_PREVIEW_ADAPTER === 'migration', canUpdate: true, canReplace: true, mutableFields: ['password'], identityFields: ['id', 'uin'],
    endpoints: [
      { instanceId: 'preview-i1', canonicalId: 'adapter:icqq~preview-i1', endpointId: 'preview-community', revision: 2, desiredEnabled: true, epoch: 1, started: true, admitted: true },
      { instanceId: 'preview-i2', canonicalId: 'adapter:icqq~preview-i2', endpointId: 'preview-archive', revision: 1, desiredEnabled: false, epoch: 1, started: false, admitted: false },
    ] } }

// ---- Gateway-owned fixtures (ADR 0049 / 0054): sign-in, access control, instance, terminal. ----
// UI_PREVIEW_INSTANCE=offline: the instance is down; gateway routes keep answering, every
// forwarded route answers 503 instance_unavailable. UI_PREVIEW_SETUP=1: no owner yet, the
// synthetic token is the bootstrap token (setup wizard).
const instanceOffline = process.env.UI_PREVIEW_INSTANCE === 'offline'
// UI_PREVIEW_DB=memory: conversation overrides and chat roles cannot be persisted (MongoDB / Redis / memory).
const memoryDatabase = process.env.UI_PREVIEW_DB === 'memory'
// UI_PREVIEW_ACCESS=scoped: an account that manages roles only on the icqq adapter (no global iam.manage).
const scopedAccess = process.env.UI_PREVIEW_ACCESS === 'scoped'
// UI_PREVIEW_ACCESS=viewer: may view accounts (endpoint.view) but not operate them (read-only login card).
const viewerAccess = process.env.UI_PREVIEW_ACCESS === 'viewer'
const setupMode = process.env.UI_PREVIEW_SETUP === '1'
const ALL_PERMISSIONS = ['status.view', 'endpoint.view', 'endpoint.operate', 'endpoint.manage', 'feature.view', 'feature.configure', 'feature.toggle',
  'plugin.manage', 'plugin.perms.read', 'plugin.perms.operate', 'plugin.perms.manage', 'agent.view', 'agent.configure', 'ops.config.read', 'ops.config.write',
  'ops.env.read', 'ops.env.write', 'ops.database.read', 'ops.database.write', 'ops.database.schema', 'ops.schedule.read', 'ops.schedule.write', 'ops.files.read', 'ops.files.write',
  'ops.restart', 'ops.terminal', 'iam.view', 'iam.manage', 'mcp.access', 'a2a.access', 'self.chat-identity']
const iamRoles = [
  { id: 'r-owner', name: 'owner', description: '所有者：全部权限', builtin: true, permissions: ALL_PERMISSIONS },
  { id: 'r-admin', name: 'admin', description: '管理员：除终端与访问控制管理外的全部权限', builtin: true, permissions: ALL_PERMISSIONS.filter(item => item !== 'ops.terminal' && item !== 'iam.manage' && item !== 'ops.database.schema') },
  { id: 'r-operator', name: 'operator', description: '运营：账号与功能日常操作', builtin: true, permissions: ['status.view', 'endpoint.view', 'endpoint.operate', 'feature.view', 'feature.configure', 'feature.toggle', 'agent.view', 'ops.schedule.read'] },
  { id: 'r-viewer', name: 'viewer', description: '只读：查看（不含原始配置与环境变量）', builtin: true, permissions: ALL_PERMISSIONS.filter(item => /\.(view|read)$/u.test(item) && item !== 'ops.config.read' && item !== 'ops.env.read') },
  { id: 'r-support', name: 'support', description: '客服值班：处理消息与群管理', builtin: false, permissions: ['status.view', 'endpoint.view', 'endpoint.operate', 'rss:subscribe'] },
]
const iamUsers = [
  { id: 'u-owner', username: 'owner', displayName: '演示所有者', disabled: false, createdAt: Date.now() - 30 * 24 * HOUR, passwordChangedAt: Date.now() - 10 * 24 * HOUR,
    bindings: [{ id: 'b1', roleId: 'r-owner', role: 'owner', scope: { kind: 'global' } }] },
  { id: 'u-alice', username: 'alice', displayName: '值班同事 Alice', disabled: false, createdAt: Date.now() - 12 * 24 * HOUR, passwordChangedAt: Date.now() - 12 * 24 * HOUR,
    bindings: [{ id: 'b2', roleId: 'r-support', role: 'support', scope: { kind: 'adapter', key: 'icqq' } }, { id: 'b3', roleId: 'r-viewer', role: 'viewer', scope: { kind: 'global' } }] },
  { id: 'u-bob', username: 'bob', displayName: 'bob', disabled: true, createdAt: Date.now() - 40 * 24 * HOUR, passwordChangedAt: null, bindings: [] },
]
const iamTokens = [
  { id: 'tok-deploy', userId: 'u-owner', name: '部署脚本', permissions: null, expiresAt: Date.now() + 80 * 24 * HOUR, lastUsedAt: Date.now() - 2 * HOUR, createdAt: Date.now() - 10 * 24 * HOUR },
  { id: 'tok-monitor', userId: 'u-alice', name: '监控探针', permissions: ['status.view'], expiresAt: Date.now() - HOUR, lastUsedAt: Date.now() - 3 * 24 * HOUR, createdAt: Date.now() - 95 * 24 * HOUR },
]
const audit = [
  { id: 'a5', at: Date.now() - 5 * 60_000, actor: 'user:u-owner', action: 'rpc:gateway.instance.restart', target: null, outcome: 'ok', ip: '127.0.0.1' },
  { id: 'a4', at: Date.now() - 40 * 60_000, actor: 'user:u-alice', action: 'http:GET /config', target: null, outcome: 'denied', ip: '192.168.1.20' },
  { id: 'a4c', at: Date.now() - 50 * 60_000, actor: 'user:u-owner', action: 'rpc:config:patch', target: null, outcome: 'ok', ip: '127.0.0.1' },
  { id: 'a4b', at: Date.now() - 70 * 60_000, actor: 'user:u-owner', action: 'auth.tokens.create', target: 'api-token:tok-deploy', outcome: 'ok', ip: '127.0.0.1' },
  { id: 'a4a', at: Date.now() - 90 * 60_000, actor: 'user:u-owner', action: 'rpc:iam.users.create', target: 'user:u-alice', outcome: 'ok', ip: '127.0.0.1' },
  // Console RPCs are audited as `rpc:<type>` (zhinjs/zhin gateway-console.ts).
  { id: 'a3', at: Date.now() - 2 * HOUR, actor: 'user:u-owner', action: 'rpc:iam.users.update', target: 'user:u-alice', outcome: 'ok', ip: '127.0.0.1' },
  { id: 'a2', at: Date.now() - 26 * HOUR, actor: 'api-token:tok-deploy', action: 'rpc:gateway.packages.install', target: null, outcome: 'error', detail: { failedPhase: 'start-instance' }, ip: '10.0.0.4' },
  { id: 'a1', at: Date.now() - 30 * 24 * HOUR, actor: 'bootstrap', action: 'auth.setup', target: 'user:u-owner', outcome: 'ok', ip: '127.0.0.1' },
]
const instanceStatus = () => instanceOffline
  ? { instanceId: 'default', state: 'crashed', lastExitCode: 1, lastExitSignal: null, recentRestarts: 11,
    lastFailure: { reason: 'crash-loop', message: '实例一分钟内退出 11 次，已停止自动重启。', at: Date.now() - 90_000, exitCode: 1, signal: null,
      logTail: ['[preview] 加载插件 adapter-icqq', '[preview] Error: Cannot find module \'icqq\'', '    at importPlugin (plugin-runtime.js:120:11)'] } }
  : { instanceId: 'default', state: 'running', pid: 4242, startedAt: Date.now() - 3812_000, generation: 3, protocolVersion: 1, lastExitCode: null, lastExitSignal: null, recentRestarts: 0 }
const instanceLogs = () => ({ lines: [
  { seq: 1, time: Date.now() - 60_000, stream: 'stdout', line: '[gateway] 实例已启动 (pid 4242)' },
  { seq: 2, time: Date.now() - 50_000, stream: 'stdout', line: '[icqq] preview-community 已上线' },
  { seq: 3, time: Date.now() - 30_000, stream: 'stderr', line: '[telegram] preview-support 连接失败：缺少 TELEGRAM_TOKEN' },
  // The logger's own colours and clock time, as a real instance prints them (zhinjs/zhin#1250).
  { seq: 4, time: Date.now() - 20_000, stream: 'stdout', line: '\u001b[90m[13:33:58.147]\u001b[39m \u001b[34m[INFO]\u001b[39m \u001b[90m[root/rss]\u001b[39m 轮询 3 个订阅源，\u001b[1m2\u001b[22m 条新内容' },
  { seq: 5, time: Date.now() - 15_000, stream: 'stdout', line: '\u001b[90m[13:34:02.611]\u001b[39m \u001b[33m[WARN]\u001b[39m \u001b[90m[icqq]\u001b[39m preview-community 心跳延迟 \u001b[33m1.8s\u001b[39m' },
  { seq: 6, time: Date.now() - 10_000, stream: 'stderr', line: '\u001b[90m[13:34:05.002]\u001b[39m \u001b[31m[ERROR]\u001b[39m \u001b[90m[root/code-runner]\u001b[39m API 请求失败: \u001b[31m404 Not Found\u001b[39m' },
  { seq: 7, time: Date.now() - 5_000, stream: 'stdout', line: '[90m[13:34:09.420][39m[32m[INFO][39m[90m[gateway][39m 已写入 .zhin/gateway.sock（转义字节被管道去掉的形式）' },
  ...(instanceOffline ? [{ seq: 8, time: Date.now() - 90_000, stream: 'stderr', line: "Error: Cannot find module 'icqq'" }] : []),
] })
// The built-in viewer role: views and reads, but not the raw configuration or environment variables.
const viewerPermissions = ALL_PERMISSIONS.filter(item => /\.(view|read)$/u.test(item) && item !== 'ops.config.read' && item !== 'ops.env.read')
const meReport = () => setupMode
  ? { kind: 'bootstrap', open: false, permissions: [], bindings: [], setupRequired: true }
  : viewerAccess ? { kind: 'user', user: { id: 'u-viewer', username: 'viewer', displayName: '只读同事' },
    permissions: viewerPermissions,
    bindings: [{ role: 'viewer', scope: { kind: 'global' }, permissions: viewerPermissions }], setupRequired: false,
    onboarding: { version: 1, steps: { database: 'done', owner: 'done', ai: 'skipped', adapters: 'done' } } }
  : scopedAccess ? { kind: 'user', user: { id: 'u-alice', username: 'alice', displayName: '适配器管理员' },
    permissions: ALL_PERMISSIONS.filter(item => item !== 'iam.manage' && item !== 'ops.env.write'),
    bindings: [{ role: 'adapter-admin', scope: { kind: 'adapter', key: 'icqq' }, permissions: ['iam.manage', 'feature.view', 'feature.configure', 'feature.toggle'] }], setupRequired: false,
    onboarding: { version: 1, steps: { database: 'done', owner: 'done', ai: 'skipped', adapters: 'done' } } }
  // The owner also holds the plugin permissions of the root plugin's status pages (群聊插话 / 决策回放 / Token 用量 / 技能助手).
  : { kind: 'user', user: { id: 'u-owner', username: 'owner', displayName: '演示所有者' }, permissions: [...ALL_PERMISSIONS, 'ambient:read', 'decisions:read', 'control:read', 'skills:read'],
    bindings: [{ role: 'owner', scope: { kind: 'global' }, permissions: ALL_PERMISSIONS }], setupRequired: false,
    onboarding: { version: 1, steps: { database: 'done', owner: 'done', ai: 'skipped', adapters: 'pending' } } }
/** Answers gateway-owned requests; returns false for everything the gateway forwards to the instance. */
async function gatewayOwned(url, request, json, readBody) {
  const path = url.pathname
  if (path === '/api/auth/me') { json(envelope(meReport())); return true }
  if (path === '/api/auth/tokens' && request.method === 'GET') { json(envelope({ tokens: iamTokens.filter(item => item.userId === 'u-owner') })); return true }
  if (path === '/api/auth/tokens' && request.method === 'POST') { json(envelope({ token: 'zhin_preview_token_not_real', record: { ...iamTokens[0], id: 'tok-new', name: '新令牌' } }), 201); return true }
  if (path === '/api/auth/setup' && request.method === 'GET') {
    if (!setupMode) { json({ success: false, code: 'conflict', error: '已初始化' }, 409); return true }
    json(envelope({ setupRequired: true, database: { dialect: 'sqlite', source: 'default', summary: { filename: 'data/zhin.db' } },
      onboarding: { version: 1, steps: { database: 'done' } } })); return true
  }
  if (path === '/api/auth/setup/database') {
    json(envelope({ dialect: 'sqlite', source: 'default', summary: { filename: 'data/zhin.db' }, drivers: [
      { dialect: 'sqlite', label: 'SQLite', description: '单文件数据库，适合单机部署。', available: true, fields: [{ name: 'filename', type: 'string', required: true, secret: false, default: 'data/zhin.db' }] },
      { dialect: 'pg', label: 'PostgreSQL', description: '多实例或需要备份策略时使用。', available: false, missingPackage: 'pg', fields: [] },
    ] })); return true
  }
  if (path.startsWith('/api/auth/')) { json({ success: false, code: 'invalid_input', error: '本地预览不执行此操作。' }, 400); return true }
  if (path === '/api/console/terminal/targets') { json(envelope([{ id: 'local', kind: 'local', label: '本机 Shell', available: true }, { id: 'staging', kind: 'ssh', label: 'staging 服务器', available: false, reason: '未配置私钥' }])); return true }
  if (path === '/api/console/request' && request.method === 'POST') {
    const body = await readBody()
    if (!body) return true
    const type = String(body.type)
    const data = body.data && typeof body.data === 'object' ? body.data : body
    if (type === 'iam.users.list') { json(envelope({ users: iamUsers })); return true }
    if (type === 'iam.roles.list') { json(envelope({ roles: iamRoles, pluginPermissions })); return true }
    if (type === 'iam.tokens.list') { json(envelope({ tokens: data.userId ? iamTokens.filter(item => item.userId === data.userId) : iamTokens })); return true }
    if (type === 'iam.audit.list') { json(envelope({ entries: audit, next: null })); return true }
    if (type === 'gateway.instance.status') { json(envelope(instanceStatus())); return true }
    if (type === 'gateway.instance.logs') { json(envelope(instanceLogs())); return true }
    if (type === 'gateway.version.check') {
      if (versionMode === 'unsupported') { json({ ok: false, error: { code: 'unknown_rpc', message: 'RPC "gateway.version.check" 不存在', status: 404 } }, 404); return true }
      json(envelope(versionReport())); return true
    }
    if (type === 'gateway.packages.list' && !instanceOffline) { json(envelope(gatewayPackages)); return true }
    if (type === 'gateway.packages.list') {
      json(envelope({ packageManager: 'pnpm', packages: [
        { name: 'zhin.js', range: '^1.8.0', dependencyType: 'dependencies', installedVersion: '1.8.2' },
        { name: '@zhin.js/adapter-icqq', range: '^1.2.0', dependencyType: 'dependencies', installedVersion: instanceOffline ? null : '1.2.4', catalog: 'adapter' },
        { name: '@zhin.js/gateway', range: '^1.0.0', dependencyType: 'dependencies', installedVersion: '1.0.1' },
      ] })); return true
    }
    if (/^(iam|onboarding)\./u.test(type)) { json({ success: false, code: 'invalid_input', error: '本地预览不执行此操作。请使用真实 Host 验证业务效果。' }, 400); return true }
    // Not gateway-owned: hand the parsed body back to the instance routes.
    request.previewBody = body
    return false
  }
  return false
}

// ---- Plugin pages (UI_PREVIEW_PLUGIN_PAGES=1): tabs of their plugin detail page (ADR 0063 决策 3) ----
const pluginPagesMode = process.env.UI_PREVIEW_PLUGIN_PAGES === '1'
const PREVIEW_PLUGIN_PAGES = [
  { id: 'rss', owner: 'rss', route: '/rss', title: 'RSS 订阅', en: 'RSS feeds', icon: 'Rss', order: 20, chrome: true },
  { id: 'calendar', owner: 'calendar', route: '/calendar', title: '日历', en: 'Calendar', icon: 'Calendar', order: 21 },
  { id: 'lottery', owner: 'lottery', route: '/lottery', title: '彩票', en: 'Lottery', icon: 'Ticket', order: 22, keywords: { 'zh-CN': ['抽奖'], en: ['raffle'] } },
  { id: 'qrcode', owner: 'qrcode', route: '/qrcode', title: '二维码', en: 'QR codes', icon: 'QrCode', order: 23 },
  { id: 'short-url', owner: 'short-url', route: '/short-url', title: '短链', en: 'Short links', icon: 'Link', order: 24 },
  // Adapter pages: the same connection management 会话 → 账号与会话 embeds.
  { id: 'adapter-icqq', owner: 'adapter-icqq', route: '/icqq', title: 'ICQQ', en: 'ICQQ', icon: 'MessageCircle', order: 64, adapter: 'icqq' },
  { id: 'adapter-github', owner: 'adapter-github', route: '/github', title: 'GitHub', en: 'GitHub', icon: 'Github', order: 63, adapter: 'github' },
]
function pluginPageModule(page) {
  const meta = JSON.stringify({ title: page.title, titleI18n: { en: page.en }, icon: page.icon, order: page.order })
  return page.adapter
    ? `export const meta = ${meta};\nexport default { kind: 'zhin.console.adapter-page', adapterKey: ${JSON.stringify(page.adapter)} };\n`
    : page.chrome ? chromePluginPageModule(meta, page)
    : `export const meta = ${meta};\nexport default function PreviewPluginPage() { return ${JSON.stringify(`${page.title}（本地预览插件页）`)} }\n`
}
// A hand-written page that hands its header action and refresh control to the plugin header through
// usePageChrome, reading @zhin.js/ui and React from the Console's shared modules like the
// pagemanager host proxy does (ADR 0063 决策 2、D3).
function chromePluginPageModule(meta, page) {
  return `export const meta = ${meta};
const shared = globalThis.__ZHIN_CONSOLE_SHARED_MODULES__;
const React = shared.get('react'), ui = shared.get('@zhin.js/ui');
export default function PreviewPluginPage() {
  const [updatedAt, setUpdatedAt] = React.useState(() => Date.now());
  const refresh = React.useMemo(() => ({ updatedAt, onRefresh: () => new Promise(resolve => setTimeout(() => { setUpdatedAt(Date.now()); resolve(); }, 300)) }), [updatedAt]);
  const actions = React.useMemo(() => React.createElement(ui.Button, { variant: 'destructive-outline', size: 'sm' }, '移除订阅'), []);
  const hosted = ui.usePageChrome({ actions, refresh });
  return React.createElement('p', null, ${JSON.stringify(`${page.title}（本地预览插件页）`)} + (hosted ? '' : ' (no shell)'));
}
`
}

// ---- AI 与模型 (/api/agent/inference): three services, ~35 models, Agent-bound profiles ----
const INFERENCE_OWNER = 'host-owner:v1:ui-preview'
const INFERENCE_ROOT = '/ui-preview/inference'
const inferenceResource = (id, extra) => ({ id, rootId: INFERENCE_ROOT, ownerId: INFERENCE_OWNER, revision: 1, ...extra })
const INFERENCE_SERVICES = [
  ['night', 'Night Router', ['gemini-3.8-flash', 'gemini-3.8-pro', 'gemini-3.5-flash-lite', 'claude-sonnet-5', 'claude-haiku-5', 'gpt-5.5', 'gpt-5.5-mini', 'llama-5-70b', 'qwen-4-max', 'qwen-4-plus', 'kimi-k3', 'glm-5', 'mistral-large-3', 'grok-5']],
  ['deepseek', 'DeepSeek', ['deepseek-v4', 'deepseek-v4-flash', 'deepseek-r3', 'deepseek-coder-3', 'deepseek-v4-lite', 'deepseek-vl-3']],
  ['openai', 'OpenAI', ['gpt-5.5', 'gpt-5.5-mini', 'gpt-5.5-nano', 'o5', 'o5-mini', 'gpt-image-2', 'gpt-5.5-realtime', 'gpt-5-chat', 'o4-mini', 'gpt-4.2']],
]
function inferenceView() {
  const services = {}, accounts = {}, profiles = {}, statuses = {}
  for (const [id, label, models] of INFERENCE_SERVICES) {
    services[id] = inferenceResource(id, { label, driver: { id: 'openai-compatible', owner: 'root', contractVersion: '1' }, options: {},
      models: Object.fromEntries(models.map(model => [model, { id: model, protocol: 'chat', kinds: model.includes('image') ? ['image'] : ['language', 'decision'] }])) })
    accounts[`${id}-main`] = inferenceResource(`${id}-main`, { serviceId: id, label: `${label} 主账号`, incarnation: 'i1', authentication: { method: 'api-key' } })
    statuses[`${id}-main`] = { status: 'ready', revision: 1 }
    for (const model of models) profiles[`${id}:${model}`] = inferenceResource(`${id}:${model}`, { accountId: `${id}-main`, model, parameters: {} })
  }
  profiles['agent:planner'] = inferenceResource('agent:planner', { accountId: 'deepseek-main', model: 'deepseek-v4-flash', label: '子 Agent · 小编 planner · DeepSeek Flash', parameters: {} })
  profiles['agent:main'] = inferenceResource('agent:main', { accountId: 'night-main', model: 'gemini-3.8-flash', label: '主 Agent · Night Router · gemini-3.8-flash', parameters: {} })
  return {
    rootId: INFERENCE_ROOT, revision: 1, ownerId: INFERENCE_OWNER, hostAdministrator: true, services, accounts, profiles, statuses, deployment: [],
    drivers: [{ id: 'openai-compatible', owner: 'root', contractVersion: '1', label: 'OpenAI 兼容', authentication: ['api-key'], modelContracts: [{ protocol: 'chat', kinds: ['language', 'decision', 'image'] }] }],
    purposes: { defaults: { chat: 'night:gemini-3.8-flash', summary: 'deepseek:deepseek-v4-flash', image: 'openai:gpt-image-2', ...(legacyAmbient ? { ambient: 'night:gemini-3.8-flash' } : {}) },
      ...(legacyAmbient ? {} : { ambient: ambientJudgePolicy }),
      decisions: { skills: { mode: 'active', profile: 'deepseek:deepseek-v4-flash' }, tools: { mode: 'off', profile: 'deepseek:deepseek-v4' },
        ...(legacyAmbient ? { ambient: { mode: 'active', profile: 'deepseek:deepseek-v4-flash' } } : {}) },
      agents: { main: 'agent:main', planner: 'agent:planner' } },
    modelAvailability: { notice: '本轮由备用模型回答', unavailable: [{ accountId: 'deepseek-main', model: 'deepseek-v4-flash', reason: 'quota_exhausted', since: now - 20 * 60_000, until: now + 40 * 60_000 }], recentFallbacks: [] },
    ...(legacyAmbient ? {} : { purposeEffects: {
      ambient: { status: 'effective', chain: [{ profile: 'deepseek:deepseek-v4-flash', kind: 'decision' }, { profile: 'night:gemini-3.8-flash', kind: 'language' }], compare: { profile: 'openai:gpt-5.5-mini', kind: 'language' } },
      'decisions.skills': { status: 'effective' }, 'decisions.tools': { status: 'ignored', reason: 'mode-off' },
    } }),
  }
}
const inferenceTargets = { agentsAvailable: true, agents: [{ name: 'main', nickname: '主 Agent' }, { name: 'planner', nickname: '小编 planner' }],
  adaptersAvailable: true, adapters: [{ capabilityId: 'adapter:icqq', platform: 'icqq' }], endpoints: [], scenesAvailable: false, scenes: [], sceneHasMore: false }

const server = createServer(async (request, response) => {
  const origin = request.headers.origin
  if (origin && origins.has(origin)) {
    response.setHeader('access-control-allow-origin', origin)
    response.setHeader('vary', 'Origin')
    response.setHeader('access-control-allow-headers', 'authorization, content-type')
    response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
    response.setHeader('access-control-expose-headers', 'Retry-After')
  }
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return }
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
  const json = (data, status = 200) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(data)) }
  if (url.pathname === '/pub/health' || url.pathname === '/') {
    json({ success: true, status: 'ok', timestamp: new Date().toISOString(), instance: { state: instanceStatus().state, ready: !instanceOffline }, fixture: 'Local UI preview; synthetic data only' }); return
  }
  // Stand-in captcha helper page (its own origin when opened as http://localhost:<port>).
  if (url.pathname === '/preview-cover.svg') { response.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); response.end(svgCoverBody(url.searchParams.get('from'), url.searchParams.get('to'), url.searchParams.get('mark'))); return }
  if (url.pathname === '/login-assist/tcaptcha.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); response.end(captchaHelperPage()); return }
  // Plugin page modules (UI_PREVIEW_PLUGIN_PAGES=1): imported without the Console token, like a Host's assets.
  if (url.pathname.startsWith('/preview-pages/')) {
    const page = PREVIEW_PLUGIN_PAGES.find(item => `/preview-pages/${item.id}.js` === url.pathname)
    if (!page) { json({ success: false, error: 'Not found' }, 404); return }
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
    response.end(pluginPageModule(page)); return
  }
  // `/auth/me` is public on the gateway: an unknown credential reads as `anonymous`.
  if (url.pathname === '/api/auth/me' && request.headers.authorization !== 'Bearer ui-preview') {
    json(envelope({ kind: 'anonymous', permissions: [], bindings: [], setupRequired: setupMode })); return
  }
  if (request.headers.authorization !== 'Bearer ui-preview' && url.searchParams.get('token') !== 'ui-preview') {
    json({ success: false, error: 'Use the synthetic preview token: ui-preview' }, 401); return
  }
  const readBody = async () => {
    let raw = ''
    for await (const chunk of request) {
      raw += chunk
      if (raw.length > 64_000) { json({ success: false, error: 'Preview request is too large' }, 413); return null }
    }
    try { return JSON.parse(raw) } catch { json({ success: false, error: 'Invalid JSON' }, 400); return null }
  }
  if (await gatewayOwned(url, request, json, readBody)) return
  // Gateway-owned RPC the instance section below answers (plan / install / declare) keep working offline.
  if (instanceOffline && url.pathname.startsWith('/api/') && !/^(gateway|iam|onboarding)\./u.test(String(request.previewBody?.type ?? ''))) {
    response.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'retry-after': '5', 'cache-control': 'no-store' })
    response.end(JSON.stringify({ success: false, code: 'instance_unavailable', requestOutcome: 'not-dispatched', state: 'crashed', error: 'The Zhin instance is not running' }))
    return
  }
  if (url.pathname === '/api/events/history') { json(envelope({ items: messageEvents, hasMore: false, nextAfter: messageEvents.length, runtimeId: 'ui-preview', latestEventId: messageEvents.length, oldestAvailableEventId: 1, gap: false })); return }
  if (url.pathname === '/api/tasks/providers') { json(envelope(taskProviders)); return }
  if (url.pathname === '/api/tasks/use-cases') { json(envelope([])); return }
  if (url.pathname === '/api/assistant/jobs') { json(envelope(assistantJobs)); return }
  if (url.pathname === '/api/events') {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    response.write(': local UI fixture\n\n')
    const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 15_000)
    attachLoginEvents(response, request)
    request.on('close', () => clearInterval(heartbeat)); return
  }
  if (url.pathname === '/entries') {
    json(pluginPagesMode ? { entries: PREVIEW_PLUGIN_PAGES.map(page => ({ id: page.id, owner: page.owner, route: page.route, resolvedModule: `/preview-pages/${page.id}.js`, ...(page.keywords ? { meta: { keywords: page.keywords } } : {}), ...(page.adapter ? { blueprint: { kind: 'zhin.console.adapter-page', adapterKey: page.adapter } } : {}) })) } : []); return
  }
  if (url.pathname.startsWith('/api/agent/inference')) {
    const sub = url.pathname.slice('/api/agent/inference'.length)
    if (sub === '/owners') { json(envelope([{ id: INFERENCE_OWNER, label: 'Host', kind: 'host' }])); return }
    if (sub === '/targets') { json(envelope(inferenceTargets)); return }
    if (sub === '') { json(envelope(inferenceView())); return }
    if (sub.startsWith('/ambient-judge') && unknownAmbient) { json({ success: false, code: 'unavailable', error: 'The instance did not answer in time' }, 503); return }
    if (sub === '/ambient-judge' && !legacyAmbient) { json(envelope(ambientJudge())); return }
    if (sub === '/ambient-judge/migration/noticed' && request.method === 'POST' && !legacyAmbient) { ambientJudgeNoticedAt ??= Date.now(); json(envelope({ noticedAt: ambientJudgeNoticedAt })); return }
    if (sub.startsWith('/ambient-judge')) { json({ success: false, code: 'not-found' }, 404); return }
    json({ success: false, code: 'invalid_input', error: '本地预览不执行此操作。' }, 400); return
  }
  if (url.pathname === '/api/system/status') {
    json(envelope({ uptime: 3812, platform: 'darwin', nodeVersion: 'v24.19.0', memory: { rss: 64_000_000, heapTotal: 32_000_000, heapUsed: 24_000_000, external: 0 }, cpu: { user: 0, system: 0 }, scope: 'full' })); return
  }
  if (url.pathname === '/api/stats') { json(envelope({ plugins: { total: 3, active: 2 }, endpoints: { total: 2, online: 1 }, commands: 12, uptime: 3812, memory: 64_000_000 })); return }
  if (url.pathname === '/api/logs/stats') { json(envelope({ total: 3, byLevel: { trace: 0, debug: 0, info: 2, warn: 1, error: 0, fatal: 0 }, levels: { info: 2, warn: 1, error: 0 }, oldestTimestamp: new Date(logs[2].timestamp).toISOString(), oldest: logs[2].timestamp, newest: logs[0].timestamp })); return }
  if (url.pathname === '/api/logs') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const rows = logs.filter(log => !q || `${log.message} ${log.name}`.toLowerCase().includes(q))
      .map(log => ({ id: log.id, level: log.level, message: log.message, source: log.name, timestamp: new Date(log.timestamp).toISOString() }))
    json({ success: true, data: rows, total: rows.length, page: 1, pageSize: 100, totalPages: 1, sources: [{ source: 'preview', count: rows.length }] }); return
  }
  if (url.pathname === '/api/plugins') {
    if (process.env.UI_PREVIEW_INSTANCE_DOWN) { json({ success: false, code: 'instance_unavailable', requestOutcome: 'not-dispatched', state: 'crashed', error: 'The Zhin instance is not running' }, 503); return }
    json(envelope(instancePlugins.map(({ features: list, ...item }) => ({ ...item, features: list.map(({ items, ...rest }) => rest), config: { hasSchema: true } }))))
    return
  }
  if (url.pathname.startsWith('/api/plugins/')) {
    if (process.env.UI_PREVIEW_INSTANCE_DOWN) { json({ success: false, code: 'instance_unavailable', requestOutcome: 'not-dispatched', state: 'crashed', error: 'The Zhin instance is not running' }, 503); return }
    const key = decodeURIComponent(url.pathname.slice('/api/plugins/'.length))
    const found = instancePlugins.find(item => item.instanceKey === key || item.packageName === key)
    if (found) json(envelope(found)); else json({ success: false, error: 'Plugin not found' }, 404)
    return
  }
  if (url.pathname === '/api/marketplace/updates') { json(envelope(marketUpdates)); return }
  if (url.pathname === '/pub/marketplace/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase(), category = url.searchParams.get('category')
    const items = marketPlugins.filter(item => (!q || `${item.name} ${item.description}`.toLowerCase().includes(q)) && (!category || item.category === category))
    json({ success: true, data: items, total: items.length }); return
  }
  if (url.pathname.startsWith('/pub/marketplace/detail/')) {
    const name = decodeURIComponent(url.pathname.slice('/pub/marketplace/detail/'.length))
    const item = marketPlugins.find(entry => entry.name === name)
    if (!item) { json({ success: false, error: 'Not in the preview index' }, 404); return }
    json(envelope({ name, version: item.version, description: item.description, license: 'MIT', author: item.author, homepage: '', repository: 'git+https://github.com/zhinjs/zhin.git', keywords: item.keywords,
      engines: { node: '>=22.19.0' }, peerDependencies: { 'zhin.js': '^1.1.0' }, downloads: item.downloads, readme: `# ${item.displayName}\n\n${item.description}\n\n本地预览数据。`, versions: ['1.0.0', '1.1.0', '1.2.0'], lastPublish: item.date }))
    return
  }
  if (url.pathname === '/api/commands/permissions') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const commands = previewCommands.filter(item => !q || `${item.name} ${item.owner}`.toLowerCase().includes(q))
    json(envelope({ generation: 4, page: 1, pageSize: 50, total: commands.length, commands })); return
  }
  if (url.pathname === '/api/commands/permissions/explain' && request.method === 'POST') {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw || '{}')
    const command = previewCommands.find(item => item.id === body.commandId) ?? previewCommands[0]
    // ADR 0056: sender is { id, chatRole?, platform? }; the old `roles` field is refused.
    if (body.sender && Object.hasOwn(body.sender, 'roles')) { json({ success: false, code: 'invalid_input', error: 'sender.roles is no longer accepted' }, 400); return }
    json(envelope({ generation: 4, simulation: true, command, ...(body.target ? { target: body.target } : {}), ...(body.sender ? { sender: body.sender } : {}), permissionHost: 'present', adapter: { outcome: 'not_evaluated', reason: '本地预览不评估适配器约束' },
      rules: command.permits.map((rule, index) => permitPreview(rule, index, body)),
      summary: { outcome: command.permits.length ? 'unknown' : 'match', reason: command.permits.length ? '缺少角色依据' : '没有声明 permit 限制' }, unconstrained: [], assumptions: ['本地预览数据'] }))
    return
  }
  // #1250 batch 28: one throw-away connection test per configured server (`agent.configure`).
  if (url.pathname === '/api/introspection/mcp/test' && request.method === 'POST') {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const name = String(JSON.parse(raw || '{}').name ?? '')
    const row = previewMcpRows.find(item => item.name === name)
    if (!row) { json({ success: false, error: `未在 ai.mcpServers 中找到 MCP 服务 ${name}` }, 404); return }
    const cooldown = (previewMcpCooldown.get(name) ?? 0) - Date.now()
    if (cooldown > 0) { response.setHeader('retry-after', String(Math.ceil(cooldown / 1000))); json({ success: false, error: `MCP 服务 ${name} 刚测试过，请稍后再试` }, 429); return }
    previewMcpCooldown.set(name, Date.now() + 5_000)
    json(envelope(row.status === 'failed'
      ? { ok: false, name, failure: { ...row.lastError, at: Date.now() }, durationMs: 214 }
      : { ok: true, name, toolCount: row.status === 'connected' ? row.toolCount : 3, durationMs: 86 }))
    return
  }
  if (url.pathname.startsWith('/api/introspection/')) {
    const kind = url.pathname.split('/').pop()
    const rows = kind === 'commands' ? [
      { pattern: 'welcome [text]', desc: '查看或修改欢迎语', plugin: 'welcome', permissions: ['group(admin)'] },
      { pattern: 'welcome-test', desc: '发送一条测试欢迎语', plugin: 'welcome' },
      { pattern: 'rss add <url>', desc: '添加订阅', plugin: 'rss' },
    ] : kind === 'middlewares' ? [{ name: 'repeater', phase: 'receive', order: 10, owner: 'root/repeater' }, { name: 'welcome-join', phase: 'notice', order: 20, owner: 'root/welcome' }]
      : kind === 'mcp' ? previewMcpRows : []
    json(envelope({ items: rows, total: rows.length, page: 1, pageSize: 25, totalPages: 1 })); return
  }
  if (url.pathname === '/api/assistant/executions') {
    const jobId = url.searchParams.get('jobId')
    json(envelope({ runs: manualRuns.filter(run => !jobId || run.jobId === jobId).toReversed(), nextCursor: null, recordingHealth: { activeWriteFailures: 0, incompleteCompletedRuns: 0 } })); return
  }
  if (url.pathname === '/api/agent/sessions') { json(envelope({ sessions: [], total: 0, items: [] })); return }
  if (url.pathname === '/api/agent/trace-archive/sessions') { json(envelope(traceSessions)); return }
  // Key-only sessions (hashed keys, `schedule:<id>`) read their turns by key alone.
  if (url.pathname === '/api/agent/trace-archive/turns' && !url.searchParams.has('conversation')) {
    const key = url.searchParams.get('sessionKey') ?? ''
    const session = traceSessions.find(row => row.session_key === key)
    json(envelope(session ? Array.from({ length: Math.min(session.turns, 3) }, (_, index) => ({
      turn_id: `preview-${index + 1}`, session_key: key, started_at: session.last_started_at - index * 7 * MINUTE, duration_ms: 2400 + index * 300,
      model_calls: 1, tool_calls: 0, termination: { status: 'completed' }, usage_calls: [{ prompt_tokens: 1800, completion_tokens: 160, total_tokens: 1960 }],
    })) : []))
    return
  }
  if (url.pathname === '/console/api/pages') { json({ pages: [{ route: '/icqq', localName: 'index', owner: 'adapter-icqq', source: 'plugins/adapters/icqq/pages/index/index.tsx' }] }); return }
  if (url.pathname === '/api/console/request' && request.method === 'POST') {
    const body = request.previewBody ?? await readBody()
    if (!body) return
    const type = String(body.type)
    const endpoint = endpoints.find(endpoint => endpoint.name === (body.endpointKey ?? body.endpointId ?? body.data?.endpointKey)) ?? endpoints[0]
    if (await answerLoginRpc(type, body, json, envelope)) return
    if (type === 'endpoint.list') { json(envelope({ endpoints: [...endpoints, ...loginEndpointRows()] })); return }
    if (type === 'attention.list') {
      if (attentionMode === 'legacy') { json({ success: false, error: 'Unknown RPC type: attention.list' }, 400); return }
      json(envelope({ items: attentionMode === 'empty' ? [] : attentionItems(body.data?.locale === 'en'), generatedAt: new Date().toISOString() })); return
    }
    if (type === 'plugin.root.ambient' && unknownAmbient) { json({ success: false, error: 'RPC plugin.root.ambient timed out' }, 503); return }
    if (type.startsWith('plugin.root.') && Object.hasOwn(pluginRoot, type.slice('plugin.root.'.length))) { json(envelope(pluginRoot[type.slice('plugin.root.'.length)](body.data ?? {}))); return }
    if (type === 'schedule:list') { json(envelope(scheduleList)); return }
    if (type === 'schedule:validate') { json(envelope({ valid: true })); return }
    if (['schedule:add', 'schedule:update', 'schedule:run', 'schedule:remove', 'schedule:pause', 'schedule:resume'].includes(type)) {
      const result = scheduleWrite(type, body.data && typeof body.data === 'object' ? { ...body, ...body.data } : body)
      if (result.error) { json({ success: false, error: result.error }, 400); return }
      if (result.timeout) { await new Promise(resolve => setTimeout(resolve, 300)); json({ success: false, code: 'instance_timeout', error: 'The instance did not answer in time' }, 504); return }
      json(envelope(result.data)); return
    }
    if (type === 'schedule:set-agent') {
      const input = body.data && typeof body.data === 'object' ? { ...body, ...body.data } : body
      const job = scheduleList.persistent.find(item => item.id === input.id)
      if (!job) { json({ success: false, error: `任务不存在: ${input.id}` }, 400); return }
      if (job.source === 'profile') { json({ success: false, error: '请在 Profile 文件中该 routine 的 agent 字段修改', data: { code: 'schedule_agent_profile' } }, 400); return }
      if (input.agent != null && !scheduleList.agents.includes(input.agent)) { json({ success: false, error: `Agent 不存在：${input.agent}。可用的 Agent：${scheduleList.agents.join('、')}` }, 400); return }
      if (input.agent && input.agent !== 'zhin') job.agent = input.agent; else delete job.agent
      delete job.agentMissing
      json(envelope({ job, success: true })); return
    }
    if (type === 'config:get-source' && viewerAccess) { json({ success: false, error: '没有 ops.config.read 权限', type }, 403); return }
    if (type === 'config:get-source') { json(envelope({ source: configSource + rssConfigSource, revision: 'preview-1', configKeys: ['ai', 'rss'], configPaths: { ai: ['ai'], rss: ['rss'] } })); return }
    if (type === 'login.list') { json(envelope({ tasks: loginTasks })); return }
    if (type === 'plugin.adapter-icqq.status') { json(envelope(adapterStatus)); return }
    if (type === 'feature.list') { json(envelope({ revision: 'preview-1', features })); return }
    if (type === 'feature.get') { json(envelope(featureDetail(body))); return }
    if (type === 'feature.matrix') {
      json(envelope({ revision: 'preview-1', adapters: ['icqq', 'telegram'], endpoints: { icqq: ['preview-community', 'preview-archive'], telegram: ['preview-support'] },
        conversationOverrides: { icqq: { 'preview-community': 2 } },
        rows: features.map(item => ({ plugin: item.plugin, displayName: item.displayName, global: { enabled: item.globalEnabled, overridden: false },
          adapters: { icqq: { enabled: item.globalEnabled, overridden: item.plugin === 'welcome', ...(item.globalEnabled ? {} : { lockedBy: 'global' }) }, telegram: { enabled: item.globalEnabled, overridden: false, ...(item.globalEnabled ? {} : { lockedBy: 'global' }) } },
          ...(item.plugin === 'rss' ? {} : { conversationOverrides: { icqq: { 'preview-community': 1 } } }) })) }))
      return
    }
    if (type === 'feature.conversations') {
      const query = typeof body.query === 'string' ? body.query.toLowerCase() : ''
      const items = conversations.filter(item => (!body.adapter || item.key.startsWith(`${body.adapter}/`)) && (!body.endpoint || item.key.startsWith(`${body.adapter}/${body.endpoint}/`))
        && (!query || item.key.toLowerCase().includes(query) || item.name.toLowerCase().includes(query)))
      json(envelope({ conversations: items, recentAvailable: true })); return
    }
    if (type === 'chat-roles.list') {
      const keys = chain(body.key ?? '')
      // A scoped caller sees identities only at scopes it manages (icqq and below); global entries are redacted.
      const view = entry => scopedAccess && entry.level === 'global' ? { level: entry.level, key: entry.key, role: entry.role, source: entry.source, redacted: true } : entry
      json(envelope({ roles: chatRoles.filter(entry => keys.includes(entry.key)).map(view) })); return
    }
    // UI_PREVIEW_CHAT_WRITE=timeout: chat-people writes are applied, then answer 504 (结果未知); =lost: they
    // answer 504 without being applied. Without it rename / split / merge are applied and answered.
    if (chatWrites.has(type)) {
      const mode = process.env.UI_PREVIEW_CHAT_WRITE
      const status = mode === 'lost' || !chatWrites.get(type) ? undefined : chatWrites.get(type)(body)
      if (mode) { json({ success: false, code: 'instance_timeout', error: 'The instance did not answer in time' }, 504); return }
      if (status) { json(envelope({ status })); return }
    }
    if (type === 'chat-principals.list') {
      const adapter = typeof body.key === 'string' && body.key ? body.key.split('/')[0] : null
      json(envelope({ principals: chatPeople.map(person => ({ ...person, identities: person.identities.filter(identity => !adapter || identity.adapter === adapter) }))
        .filter(person => person.identities.length) })); return
    }
    if (typeof type === 'string' && type.startsWith('chat-blocks.')) {
      if (process.env.UI_PREVIEW_BLOCKS === 'legacy') { json({ success: false, error: `Unknown RPC type: ${type}` }, 400); return }
      const key = typeof body.key === 'string' ? body.key : ''
      if (scopedAccess && !/^icqq(?:\/|$)/u.test(key)) { json({ success: false, error: '没有 iam.manage 权限', type }, 403); return }
      if (type === 'chat-blocks.list') { json(envelope({ blocks: chatBlocks.filter(entry => !key || entry.key === key || entry.key.startsWith(`${key}/`)) })); return }
      const index = chatBlocks.findIndex(entry => entry.key === key && entry.adapter === body.adapter && entry.userId === body.userId)
      if (type === 'chat-blocks.remove') { if (index >= 0) chatBlocks.splice(index, 1); json(envelope({ status: index >= 0 ? 'saved' : 'unchanged' })); return }
      if (body.userId === '10000') { json({ success: false, code: 'target-owner', error: '对方是机器人主人，不能拉黑；请先撤销其 owner 角色', type }, 409); return }
      const speaker = recentSpeakers.find(entry => entry.adapter === body.adapter && entry.userId === body.userId)
      if (index < 0) chatBlocks.unshift({ level: body.level, key, adapter: body.adapter, userId: body.userId, ...(speaker ? { displayName: speaker.lastDisplayName } : {}), blockedBy: 'user:u-owner', blockedAt: Date.now() })
      json(envelope({ status: index < 0 ? 'saved' : 'unchanged' })); return
    }
    if (type === 'chat-identities.recent') {
      const adapter = typeof body.key === 'string' && body.key ? body.key.split('/')[0] : null
      json(envelope({ identities: recentSpeakers.filter(identity => !adapter || identity.adapter === adapter) })); return
    }
    if (type === 'chat-identities.me') {
      // UI_PREVIEW_CHAT_ME=unlinked: a user without a link, no global owner yet (offers 设为全局 owner after binding).
      if (process.env.UI_PREVIEW_CHAT_ME === 'unlinked') { json(envelope({})); return }
      // UI_PREVIEW_CHAT_ME=suggest: the caller's person holds no role yet and there is no global owner (设为全局 owner).
      if (process.env.UI_PREVIEW_CHAT_ME === 'suggest') { json(envelope({ principal: { ...chatPeople[0], roles: ownerGranted ? [chatRoles[0]] : [] }, suggestGlobalOwner: !ownerGranted })); return }
      json(envelope({ principal: chatPeople[0] })); return
    }
    if (type === 'chat-identities.bind-code.create') { json(envelope({ code: 'K7QH2M9X', expiresAt: Date.now() + 10 * MINUTE })); return }
    if (type === 'chat-roles.imports.list' || type === 'chat-roles.imports.resolve') {
      if (importsMode === 'legacy') { json({ success: false, error: `Unknown RPC type: ${type}` }, 400); return }
      if (scopedAccess || viewerAccess) { json({ success: false, error: '处理配置导入需要全局 iam.manage 权限', type }, 403); return }
      if (type === 'chat-roles.imports.list') {
        json(envelope({ imported: [], importedAt: Date.now() - 86_400_000, pending: chatRoleImports.pending, personalPending: chatRoleImports.personalPending, hasGlobalOwner: true })); return
      }
      if (importsMode === 'unknown') { await new Promise(resolve => setTimeout(resolve, 300)); json({ success: false, code: 'instance_timeout', error: 'The instance did not answer in time' }, 504); return }
      const personal = chatRoleImports.personalPending.find(row => row.id === body.id)
      const role = chatRoleImports.pending.find(row => row.id === body.id)
      if (!/^[0-9a-f]{24}$/u.test(String(body.id ?? ''))) { json({ success: false, error: 'id 必须是导入候选的 id', type }, 400); return }
      if (!personal && !role) { json({ success: false, error: '没有这个待确认的导入候选（可能已被处理）', type }, 404); return }
      chatRoleImports.personalPending = chatRoleImports.personalPending.filter(row => row.id !== body.id)
      chatRoleImports.pending = chatRoleImports.pending.filter(row => row.id !== body.id)
      if (body.decision === 'ignore') { json(envelope({ status: 'ignored' })); return }
      // The global owner icqq/10000 already holds a higher role than trusted: kept.
      if (role?.adapter === 'discord') { json(envelope({ status: 'imported', result: 'skipped', reason: 'unknown-adapter' })); return }
      json(envelope({ status: 'imported', result: role?.userId === '10000' ? 'kept' : 'written' })); return
    }
    if (type === 'chat-roles.grant' || type === 'chat-roles.revoke') {
      if (scopedAccess && body.role === 'owner') { json({ success: false, error: '授予或撤销 owner 需要全局 iam.manage 权限', type }, 403); return }
      if (memoryDatabase) { json({ success: false, code: 'chat-roles-unpersisted', error: '聊天角色需要关系型项目数据库（sqlite / mysql / pg）', type }, 503); return }
      json({ success: false, error: '不能授予或覆盖与你同级或更高的角色', type }, 403); return
    }
    if (type === 'feature.set-override') {
      const text = JSON.stringify(body.patch ?? {})
      if (text.includes('${') || /env:\/\//iu.test(text)) { json({ success: false, code: 'environment-reference', error: '值不能包含环境变量引用（${…} / env://）', type }, 400); return }
      const persistent = !(memoryDatabase && body.level === 'conversation')
      json(envelope({ status: 'saved', revision: 'preview-2', restartRequired: false, warnings: [], persistent,
        message: persistent ? '已保存' : '会话覆盖已保存，立即生效；当前数据库不支持持久化，重启后丢失' })); return
    }
    if (type === 'feature.set-enabled' && body.plugin === 'repeater/echo') {
      json({ success: false, code: 'locked', lockedBy: 'endpoint', error: '已被账号层停用，下级开关已锁定', type }, 409); return
    }
    if (type === 'gateway.packages.plan') {
      const specs = Array.isArray(body.data?.packages) ? body.data.packages : []
      json(envelope({ operation: body.data?.operation ?? 'install', packages: transactionResult('install', specs).packages, all: false, packageManager: gatewayPackages.packageManager, instanceState: 'running', restartsInstance: true }))
      return
    }
    if (type === 'gateway.packages.install' || type === 'gateway.packages.update' || type === 'gateway.packages.uninstall') {
      await new Promise(resolve => setTimeout(resolve, 600))
      json(envelope(transactionResult(type.split('.').pop(), Array.isArray(body.data?.packages) ? body.data.packages : []))); return
    }
    if (type === 'gateway.plugins.declare') {
      json({ success: false, code: 'invalid_input', error: '配置未通过插件 Schema 校验，未声明：$.endpoints required；缺少环境变量 QQ_SECRET', errors: [{ path: '$.endpoints', message: 'required' }], missingEnv: ['QQ_SECRET'] }, 400)
      return
    }
    if (type === 'schema:get' && body.pluginName === 'rss') { json(envelope(rssSchema)); return }
    if (type === 'schema:get') { json(envelope({ type: 'object', object: { endpoints: { type: 'list', title: '机器人账号', required: true, inner: { type: 'object', object: { id: { type: 'string', title: 'AppID', required: true } } } } } })); return }
    if (type === 'agent.engagements.list') { json(envelope({ engagements: [engagement.summary] })); return }
    if (type === 'agent.engagements.get') {
      if (body.engagementId === engagement.summary.engagementId) json(envelope(engagement))
      else json({ success: false, error: 'Engagement 不存在' }, 404)
      return
    }
    if (type === 'agent.venues.list') { json(envelope({ venues })); return }
    if (type === 'endpoint.info' || type === 'endpoint.get') {
      const known = endpoints.find(item => item.name === (body.endpointKey ?? body.endpointId ?? body.data?.endpointKey))
      if (known) json(envelope(known)); else json({ success: false, error: '账号不存在' }, 404)
      return
    }
    if (type === 'endpoint.test') { json(envelope({ reachable: true, connected: true, latencyMs: 24, message: '本地预览连接正常' })); return }
    if (type === 'endpoint.friends') { json(envelope({ friends: [{ user_id: 10001, nickname: '演示用户', remark: '界面测试' }] })); return }
    if (type === 'endpoint.groups') { json(envelope({ groups: [{ group_id: 20001, name: '产品试验群' }, { group_id: 20002, name: '运维值班群' }] })); return }
    if (type === 'endpoint.channels') { json(envelope({ channels: [] })); return }
    if (type === 'endpoint.group_members' || type === 'endpoint.groupMembers') { json(envelope({ members: groupMembers })); return }
    // Synthetic send receipts for screenshots: text with #ok "succeeds", #timeout is a gateway timeout, anything else is refused.
    if (type === 'endpoint.recall_message' || type === 'endpoint.react_message') { json(envelope({ success: true })); return }
    if (type === 'endpoint.send_message') {
      const text = JSON.stringify(body.content ?? '')
      if (text.includes('#ok')) { json(envelope({ messageId: `preview-sent-${++sentCount}` })); return }
      if (text.includes('#timeout')) { json({ success: false, code: 'instance_timeout', error: 'The instance did not answer in time' }, 504); return }
      json({ success: false, code: 'preview_read_only', error: '本地预览不发送消息。请使用真实 Host 验证。' }, 403); return
    }
    if (/endpoint\.(?:requests|inboxRequests|inboxNotices|inboxMessages)/u.test(type)) { json(envelope({ requests: [], notices: [], messages: [], total: 0, hasMore: false })); return }
    if (type === 'inbox.messages') {
      const channel = { id: String(body.channelId ?? '10001'), type: body.channelType ?? 'private', name: body.channelType === 'group' ? '产品试验群' : '演示用户' }
      const rows = endpoint.name === 'preview-community' ? chatHistory[`${channel.type}:${channel.id}`] ?? [] : []
      const now = CHAT_NOW
      json(envelope({ inboxEnabled: true, messages: rows.map((row, index) => ({
        id: index + 1, platformMessageId: `preview-${channel.type}-${channel.id}-${index + 1}`, endpoint: endpoint.endpoint, channel,
        conversation: { endpoint: endpoint.endpoint, kind: channel.type, id: channel.id },
        sender: row.sender, timestamp: now - row.at, direction: row.direction, content: row.content ?? (row.image ? [{ type: 'image', data: { url: row.image } }] : [{ type: 'text', data: { text: row.text } }]),
        ...(row.reactions ? { reactions: row.reactions } : {}),
        ...(row.rendering ? { rendering: row.rendering } : {}),
      })) })); return
    }
    if (type === 'inbox.requests') { json(envelope({ inboxEnabled: true, requests: [] })); return }
    if (type === 'inbox.notices') { json(envelope({ inboxEnabled: true, notices: [] })); return }
    if (type === 'env:list') { json(envelope({ files: [{ name: '.env', exists: true }, { name: '.env.production', exists: false }] })); return }
    if (type === 'env:get') { json(envelope({ content: 'HTTP_TOKEN=preview-not-real\nTELEGRAM_TOKEN=\n' })); return }
    if (type === 'files:tree') { json(envelope({ tree: [{ name: 'zhin.config.yml', path: 'zhin.config.yml', type: 'file' }, { name: 'plugins', path: 'plugins', type: 'directory', children: [{ name: 'hello.ts', path: 'plugins/hello.ts', type: 'file' }] }] })); return }
    if (type === 'files:read') { json(envelope({ content: 'plugins:\n  icqq: {}\n', size: 20 })); return }
    if (type === 'config:get-source') { json(envelope({ content: 'plugins:\n  icqq: {}\n', revision: 'preview-1', path: 'zhin.config.yml' })); return }
    if (type === 'db:select' && body.table === 'unified_inbox_message' && body.where?.endpoint_id === 'preview-community') {
      // Last message per conversation for the list previews and unread counts.
      const now = CHAT_NOW
      const rows = Object.entries(chatHistory).flatMap(([key, items]) => {
        const [kind, id] = key.split(':')
        return items.map(item => ({ channel_id: id, channel_type: kind, channel_name: kind === 'group' ? '产品试验群' : null, sender_name: kind === 'private' ? '演示用户' : item.sender.name,
          content: JSON.stringify(item.content ?? [{ type: 'text', data: { text: item.text } }]), created_at: now - item.at }))
      })
      json(envelope({ rows, total: rows.length, columns: [] })); return
    }
    if (answerDatabaseRpc(type, body, json, envelope, { memory: memoryDatabase })) return
    if (type === 'endpoint.history') { json(envelope({ messages: [], total: 0, hasMore: false })); return }
    if (type === 'config:get') { json(envelope({ configVersion: 2, plugin: { name: 'ui-preview' }, plugins: {} })); return }
    if (type === 'config:allSchemas' || type === 'config:schemas') { json(envelope({ schemas: {} })); return }
    json({ success: false, code: 'preview_read_only', error: '本地预览不执行此操作。请使用真实 Host 验证业务效果。' }, 503); return
  }
  json({ success: false, error: 'This endpoint is not provided by the local UI fixture.' }, 404)
})
server.listen(port, '127.0.0.1', () => console.log(`Read-only UI fixture at http://127.0.0.1:${port}; synthetic token: ui-preview${instanceOffline ? ' (instance offline)' : ''}${setupMode ? ' (setup mode)' : ''}`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.closeAllConnections(); server.close(() => process.exit(0)) })
