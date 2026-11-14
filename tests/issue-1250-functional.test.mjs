/**
 * zhinjs/zhin#1250 — functional findings from a real deployment. Every Host field read here is
 * optional: each case is checked with the newer Host shape and with the older one.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as capability from '../console-ui/src/pages/endpoint-detail/endpoint-capability.mjs'
import { conversationListNotice } from '../console-ui/src/pages/endpoint-detail/conversation-list-notice.mjs'
import * as chatModel from '../console-ui/src/pages/endpoint-detail/chat-workspace-model.mjs'
import { hasUnsavedTextDrafts } from '../console-ui/src/pages/endpoint-detail/composer-draft-model.mjs'
import { enrichRpcError } from '../console-ui/src/utils/rpc-reply-capture.mjs'
import { lastFailureText, readLastFailure } from '../console-ui/src/utils/last-failure.mjs'
import * as attention from '../console-ui/src/pages/attention/attention-model.mjs'
import { grantorLabel, needsGrantorLookup, readChatRoles } from '../console-ui/src/scope/chat-roles-model.mjs'
import { primaryResourceGroup, readResourceGroups, rssBelowHeap } from '../console-ui/src/pages/dashboard-resources.mjs'
import { isEndpointNotFoundError, missingEndpointNotice } from '../console-ui/src/pages/scope/scope-overview-model.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const require = createRequire(import.meta.url)
const source = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

async function loadConversationLabels() {
  const output = ts.transpileModule(await source('pages/endpoint-detail/conversation-labels.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mocks = {
    '../../i18n/locale.mjs': { translate: (_locale, message, values = []) => message.replace(/\{(\d+)\}/g, (_, i) => String(values[i])) },
    '../../contracts/zhin-console': { ENDPOINT_RPC: { CHANNELS: 'endpoint.channels' } },
    './endpoint-capability.mjs': capability,
  }
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => Object.hasOwn(mocks, name) ? mocks[name] : require(name), module, module.exports)
  return module.exports
}

// ---------------------------------------------------------------- 1. console-sandbox-unsupported-as-error

test('1: an adapter without a channel directory is "not offered", not a failed read — new and old Host alike', async () => {
  // Newer Host: an empty list with status: 'unsupported'.
  assert.equal(capability.isUnsupportedEndpointReply({ channels: [], count: 0, status: 'unsupported', capability: 'listChannels', message: '当前适配器（sandbox）不支持频道列表' }), true)
  assert.equal(capability.isUnsupportedEndpointReply({ channels: [], count: 0 }), false)
  // Older Host: the error text says 不支持 explicitly.
  assert.equal(capability.isUnsupportedEndpointError(new Error('当前适配器（sandbox）不支持频道列表')), true)
  assert.equal(capability.isUnsupportedEndpointError(new Error('当前适配器暂不支持删除好友')), true)
  assert.equal(capability.isUnsupportedEndpointError(Object.assign(new Error('x'), { details: { serverCode: 'unsupported' } })), true)
  // Everything else stays an error.
  for (const message of ['endpoint not found', 'REST request failed', '没有 endpoint.view 权限', '不支持的字段：foo']) {
    assert.equal(capability.isUnsupportedEndpointError(new Error(message)), false, message)
  }

  assert.deepEqual(await capability.settleEndpointRead(async () => ({ channels: [], count: 0, status: 'unsupported' })), { status: 'unsupported' })
  assert.deepEqual(await capability.settleEndpointRead(async () => { throw new Error('当前适配器（sandbox）不支持频道列表') }), { status: 'unsupported' })
  const failed = await capability.settleEndpointRead(async () => { throw new Error('timeout') })
  assert.equal(failed.status, 'error')
  assert.deepEqual(await capability.settleEndpointRead(async () => ({ channels: [1] })), { status: 'ok', value: { channels: [1] } })

  // The catalog loader turns the newer reply into the same unsupported error, so both Hosts take one path.
  const labels = await loadConversationLabels()
  await assert.rejects(labels.fetchEndpointChannelCatalog(async () => ({ channels: [], count: 0, status: 'unsupported', message: '当前适配器（sandbox）不支持频道列表' }), 'sandbox', 'bot'),
    error => capability.isUnsupportedEndpointError(error))
  assert.deepEqual(await labels.fetchEndpointChannelCatalog(async () => ({ channels: [{ id: 'c1', name: '大厅' }] }), 'qq', 'bot'), [{ id: 'c1', name: '大厅' }])

  // The group is hidden (unless the history still has entries there), and no notice is raised for it.
  assert.equal(capability.showConversationSection({ supportedByDefault: true, unsupported: true, entries: 0 }), false)
  assert.equal(capability.showConversationSection({ supportedByDefault: true, unsupported: true, entries: 2 }), true)
  assert.equal(capability.showConversationSection({ supportedByDefault: true }), true)
  assert.equal(conversationListNotice({ total: 0, connected: true, errors: [] }).tone, 'neutral')

  const manager = await source('pages/endpoint-detail/useChannelManager.tsx')
  assert.match(manager, /settleEndpointRead\(\(\) => fetchEndpointChannelCatalog/)
  assert.match(manager, /else if \(c\.status === 'unsupported'\) unsupported\.add\('channel'\)/)
  assert.match(manager, /unsupported: unsupportedSections\.has\('channel'\)/)
})

// ---------------------------------------------------------------- 2. console-outbound-failed-no-reason

test('2: non-numeric conversation ids stay as they are (no more conversation=private:0)', async () => {
  const labels = await loadConversationLabels()
  const merged = labels.mergeInboxSessions([], [], [], [
    { id: 'sandbox-user', name: '我', channelType: 'private' },
    { id: 'room-a', name: '房间 A', channelType: 'group' },
  ])
  assert.deepEqual(merged.friends.map(f => f.user_id), ['sandbox-user'])
  assert.deepEqual(merged.groups.map(g => g.group_id), ['room-a'])
  assert.equal(labels.normalizeFriendRecord({ user_id: 10001, nickname: 'a' }).user_id, '10001')
  assert.equal(labels.normalizeFriendRecord({ userId: 'o_abc' }).user_id, 'o_abc')
  assert.equal(labels.normalizeFriendRecord({}).user_id, '', 'a missing id is empty (dropped), never 0')
  assert.equal(labels.normalizeGroupRecord({ group_id: 0 }).group_id, '')
  assert.equal(labels.conversationIdOf(12345678901234567890n), '12345678901234567890')
  assert.doesNotMatch(await source('pages/endpoint-detail/conversation-labels.ts'), /Number\(item\.id\) \|\| 0/)
})

test('2: send failures read the Host reason code; the old generic English text is localized, never shown raw', async () => {
  const withReason = (reason, extra = {}) => Object.assign(new Error('x'), { details: { dataReason: reason, ...extra } })
  assert.equal(chatModel.sendFailureReason(withReason('no_live_client')), 'no_live_client')
  assert.equal(chatModel.sendFailureReason(withReason('no-client')), 'no_live_client', 'hyphenated codes are accepted')
  assert.equal(chatModel.sendFailureReason(withReason('endpoint-offline')), 'endpoint_offline')
  assert.equal(chatModel.sendFailureReason(withReason('target-not-found')), 'target_not_found')
  assert.equal(chatModel.sendFailureReason(withReason('policy-denied')), 'policy_rejected')
  assert.equal(chatModel.sendFailureReason(Object.assign(new Error('x'), { details: { dataCode: 'endpoint_inactive' } })), 'endpoint_offline')
  assert.equal(chatModel.sendFailureReason(new Error('Outbound delivery failed.')), null, 'no reason is guessed from the English text')

  assert.match(chatModel.deliveryFailureText(withReason('no_live_client')), /没有在线的客户端/)
  assert.match(chatModel.deliveryFailureText(withReason('endpoint_offline'), 'en'), /not connected or not signed in/)
  assert.equal(chatModel.deliveryFailureText(withReason('failed', { dataCode: 'endpoint_send_failed' })), '平台没有发出这条消息（错误代码 endpoint_send_failed）。')
  for (const generic of ['Outbound delivery failed.', 'Outbound delivery failed (endpoint_send_failed).']) {
    assert.equal(chatModel.deliveryFailureText(new Error(generic)), '平台没有发出这条消息，Host 没有说明原因。打开消息诊断或运行日志查看详情。')
    assert.doesNotMatch(chatModel.deliveryFailureText(new Error(generic), 'en'), /Outbound delivery failed/)
  }
  assert.equal(chatModel.deliveryFailureText(new Error('没有 endpoint.operate 权限')), '没有 endpoint.operate 权限', 'a specific Host message is kept')
  assert.equal(chatModel.deliveryAfterError(withReason('delivery_unknown')), 'unknown', 'possibly delivered is never "not sent"')
  assert.equal(chatModel.deliveryAfterError(withReason('no_live_client')), 'failed')
  for (const key of Object.values(chatModel.SEND_FAILURE_COPY)) assert.ok(Object.hasOwn(englishMessages, key), key)

  // The failed reply's data (ConsoleSendFailure) survives the SDK error.
  const capture = {
    taken: true, status: 200, retryAfter: null,
    reply: { json: async () => ({ success: false, error: '发送失败', data: { code: 'sandbox_delivery_unavailable', reason: 'no_live_client', status: 'failed', retryable: true } }) },
  }
  const error = await enrichRpcError(Object.assign(new Error('发送失败'), { code: 'SERVER_ERROR' }), capture)
  assert.equal(error.details.dataReason, 'no_live_client')
  assert.equal(error.details.dataCode, 'sandbox_delivery_unavailable')
  assert.equal(error.details.dataStatus, 'failed')
  assert.equal(error.details.dataRetryable, true)
  assert.equal(chatModel.sendFailureReason(error), 'no_live_client')
})

test('2: text left in the box by a failed send does not make the page ask before leaving', () => {
  const key = '["private","u1","","",""]'
  const failed = [{ delivery: 'failed', draftKey: key, draftText: '你好' }]
  assert.equal(hasUnsavedTextDrafts({ [key]: '你好' }, failed), false)
  assert.equal(hasUnsavedTextDrafts({ [key]: '你好！' }, failed), true, 'edited text is a draft again')
  assert.equal(hasUnsavedTextDrafts({ [key]: '你好' }, [{ ...failed[0], delivery: 'unknown' }]), true)
  assert.equal(hasUnsavedTextDrafts({ other: '你好' }, failed), true, 'only the conversation it was sent to')
  assert.equal(hasUnsavedTextDrafts({}, failed), false)
})

// ---------------------------------------------------------------- 3. console-offline-no-reason

test('3: the last failure reason is shown when the Host reports it, and nothing is invented otherwise', () => {
  assert.deepEqual(readLastFailure({ connected: false, lastError: { category: 'auth', message: 'invalid token', at: 5 } }), { category: 'auth', message: 'invalid token', at: 5 })
  assert.deepEqual(readLastFailure({ connected: false, failure: { category: 'timeout', message: 'connect ETIMEDOUT' } }), { category: 'timeout', message: 'connect ETIMEDOUT', at: null })
  assert.equal(readLastFailure({ connected: false, error: 'spawn npx ENOENT' }).message, 'spawn npx ENOENT', 'older MCP rows: the error string')
  assert.equal(readLastFailure({ connected: false }), null)
  assert.equal(lastFailureText(readLastFailure({ lastError: { category: 'auth', message: 'invalid token' } })), '凭据被拒绝：invalid token')
  assert.equal(lastFailureText(readLastFailure({ lastError: { category: 'auth', message: 'invalid token' } }), 'en'), 'Credentials refused: invalid token')
  assert.equal(lastFailureText(readLastFailure({ lastError: { category: 'weird', message: 'boom' } })), 'boom')
  assert.equal(lastFailureText(null), '')
})

test('3: without attention.list each offline account and MCP service links to itself, with its reason', () => {
  const items = attention.deriveFallbackAttention({
    stats: { endpoints: { total: 3, online: 1 } }, errorLogs: 0, warningLogs: 0,
    mcpServices: 2, connectedMcp: 1,
    offlineEndpoints: [
      { adapter: 'qq', name: 'bot', connected: false, lastError: { category: 'auth', message: 'invalid token' } },
      { adapter: 'icqq', name: '10001', connected: false },
    ],
    disconnectedMcpServices: [{ name: 'files', connected: false, lastError: { category: 'timeout', message: 'connect ETIMEDOUT' } }],
  })
  const qq = items.find(item => item.id === 'fallback.endpoint.offline:qq/bot')
  assert.equal(qq.action.path, '/scope/qq/bot?tab=access')
  assert.match(qq.detail, /凭据被拒绝：invalid token/)
  const icqq = items.find(item => item.id === 'fallback.endpoint.offline:icqq/10001')
  assert.equal(icqq.action.path, '/scope/icqq/10001?tab=access')
  assert.equal(icqq.detail, '检查凭据、网络和适配器日志。', 'no reason reported: the generic hint')
  const mcp = items.find(item => item.kind === 'mcp.disconnected')
  assert.equal(mcp.action.path, '/introspection?tab=mcp&filter=files')
  assert.match(mcp.detail, /连接超时：connect ETIMEDOUT/)
  assert.ok(items.every(item => item.action.path !== '/scope'), 'no item points at the bare /scope list')
  // Without the lists (unreadable): one summary item, as before.
  const summary = attention.deriveFallbackAttention({ stats: { endpoints: { total: 2, online: 1 } }, errorLogs: 0, warningLogs: 0 })
  assert.equal(summary.find(item => item.kind === 'endpoints.offline').action.path, '/scope')
  // Every normalized item still passes the Host-item rules (internal paths only).
  for (const item of items) assert.ok(attention.normalizeAttentionItem(item))
})

test('3: account pages and the MCP list read the optional reason', async () => {
  assert.match(await source('pages/scope/endpoint-access.tsx'), /lastFailureText\(readLastFailure\(endpoint\), i18n\.locale\)/)
  assert.match(await source('pages/scope/overview-panels.tsx'), /最近失败原因：\{0\}。在「接入」页签完成登录或测试连接。/)
  assert.match(await source('pages/introspection/CapabilityExplorer.tsx'), /lastFailureText\(readLastFailure\(entry\.item\), i18n\.locale\) \|\| i18n\.t\("连接不可用"\)/)
  assert.match(await source('pages/attention/use-attention.ts'), /requestConsole<\{ endpoints\?: unknown \}>\(\{ type: ENDPOINT_RPC\.LIST \}\)/)
})

// ---------------------------------------------------------------- 5. console-role-grantor-hash

test('5: the grantor is named — Host display name, then the Console user list, else a short id — with the id on hover', () => {
  const [entry] = readChatRoles({ roles: [{ level: 'global', key: '', adapter: 'qq', userId: '1', role: 'admin', source: 'grant', grantedBy: 'user:ab06c1d2e3f4a5b6', grantedByDisplayName: ' 小明 ' }] })
  assert.equal(entry.grantedByDisplayName, '小明')
  assert.deepEqual(grantorLabel(entry), { text: '小明', title: 'user:ab06c1d2e3f4a5b6' })
  const older = { grantedBy: 'user:ab06c1d2e3f4a5b6' }
  const users = new Map([['ab06c1d2e3f4a5b6', { username: 'xiaoming', displayName: '小明' }]])
  assert.deepEqual(grantorLabel(older, users), { text: '小明', title: 'user:ab06c1d2e3f4a5b6' })
  assert.deepEqual(grantorLabel(older, new Map([['ab06c1d2e3f4a5b6', { username: 'xiaoming' }]])), { text: 'xiaoming', title: 'user:ab06c1d2e3f4a5b6' })
  assert.deepEqual(grantorLabel(older), { text: 'user:ab06c1d2…', title: 'user:ab06c1d2e3f4a5b6' })
  assert.deepEqual(grantorLabel(older, new Map()), { text: 'user:ab06c1d2…', title: 'user:ab06c1d2e3f4a5b6' }, 'unknown user: short id')
  assert.deepEqual(grantorLabel({ grantedBy: 'bootstrap' }), { text: 'bootstrap', title: 'bootstrap' })
  assert.equal(grantorLabel({}), null)
  assert.equal(needsGrantorLookup([entry]), false)
  assert.equal(needsGrantorLookup([older]), true)
  assert.equal(needsGrantorLookup([{ grantedBy: 'api-token:t1' }]), false)
})

test('5: the users list is read only when needed and only with iam.view', async () => {
  const panel = await source('scope/ChatRolesPanel.tsx')
  assert.match(panel, /const wanted = needsGrantorLookup\(entries\) && hasConsolePermission\(IAM_VIEW, access\)/)
  assert.match(panel, /<span className="console-chat-role-sub" title=\{grantor\?\.title\}>/)
  assert.doesNotMatch(panel, /i18n\.t\('由 \{0\} 授予', \[row\.grantedBy\]\)/)
})

// ---------------------------------------------------------------- 6. console-memory-panel

test('6: resources are labelled by process; two processes are never mixed', () => {
  const flat = { uptime: 10, memory: { rss: 50, heapTotal: 80, heapUsed: 40, external: 1 }, cpu: { user: 1, system: 1 }, platform: 'linux', nodeVersion: '24' }
  const groups = readResourceGroups(flat)
  assert.deepEqual(groups.map(group => group.source), ['instance'], 'a flat reply comes from the instance (the gateway forwards /api/system/status)')
  assert.equal(primaryResourceGroup(groups).uptime, 10)
  assert.equal(readResourceGroups({ ...flat, process: 'gateway' })[0].source, 'gateway')
  const both = readResourceGroups({
    gateway: { uptime: 100, memory: { rss: 60, heapTotal: 30, heapUsed: 20, external: 1 } },
    instance: { uptime: 50, memory: { rss: 200, heapTotal: 120, heapUsed: 90, external: 2 }, cpu: { user: 5, system: 5 } },
  })
  assert.deepEqual(both.map(group => [group.source, group.memory.rss]), [['instance', 200], ['gateway', 60]])
  assert.equal(primaryResourceGroup(both).source, 'instance')
  assert.deepEqual(readResourceGroups(null), [])
  assert.equal(rssBelowHeap({ rss: 50, heapTotal: 80 }), true)
  assert.equal(rssBelowHeap({ rss: 90, heapTotal: 80 }), false)
})

test('6: the dashboard renders one labelled fact list per process', async () => {
  const dashboard = await source('pages/dashboard.tsx')
  assert.match(dashboard, /resourceGroups\.length > 1 \? resourceGroups\.map\(group =>/)
  assert.match(dashboard, /i18n\.t\(RESOURCE_SOURCE_LABELS\[group\.source\]\)/)
  assert.match(dashboard, /setSystemStatus\(\(primaryResourceGroup\(groups\) \?\? statusBody\.data\) as SystemStatus\)/)
})

// ---------------------------------------------------------------- 7. console-configured-endpoint-no-enable

test('7: an account only in the configuration is explained instead of 「读取失败：endpoint not found」', async () => {
  assert.equal(isEndpointNotFoundError(new Error('endpoint not found')), true)
  assert.equal(isEndpointNotFoundError(Object.assign(new Error('x'), { details: { serverCode: 'endpoint_not_found' } })), true)
  assert.equal(isEndpointNotFoundError(new Error('timeout')), false)
  const configured = missingEndpointNotice({ configured: { qq: ['bot', 'bot2'] }, adapter: 'qq', endpoint: 'bot2' })
  assert.equal(configured.kind, 'configured-only')
  assert.equal(configured.title, '此账号只存在于配置文件，尚未导入')
  assert.equal(missingEndpointNotice({ configured: null, adapter: 'qq', endpoint: 'bot2' }).kind, 'missing')
  assert.equal(missingEndpointNotice({ configured: { qq: ['bot'] }, adapter: 'qq', endpoint: 'bot2' }).kind, 'missing')
  for (const notice of [configured, missingEndpointNotice({ adapter: 'qq', endpoint: 'x' })]) {
    assert.ok(Object.hasOwn(englishMessages, notice.title)); assert.ok(Object.hasOwn(englishMessages, notice.description))
  }
  const overview = await source('pages/scope/overview-panels.tsx')
  assert.match(overview, /loaded && error && !info && isEndpointNotFoundError\(error\) \? \(\n\s*<MissingEndpointNotice/)
  assert.match(overview, /当前 Host 不能直接从配置导入：在下方连接管理里添加并启动。/)
})

// ---------------------------------------------------------------- 8. console-attention-host-outdated

test('8: a running Host without attention.list is not called older; the note says what is missing', async () => {
  const unmapped = Object.assign(new Error('RPC type is not mapped'), { details: { serverCode: 'unmapped' } })
  const load = await attention.loadAttention({
    request: async () => { throw unmapped },
    loadFallback: async () => ({ stats: { endpoints: { total: 1, online: 1 } }, errorLogs: 0, warningLogs: 0 }),
    readInstanceHealth: async () => ({ state: 'running', ready: true }),
    now: () => 0,
  })
  assert.equal(load.mode, 'fallback')
  const zh = attention.attentionFallbackNote('zh-CN')
  assert.match(zh, /Host 没有提供「需要你处理」汇总（attention\.list）/)
  assert.doesNotMatch(zh, /版本较旧|升级/)
  assert.doesNotMatch(attention.attentionFallbackNote('en'), /older|upgrade/i)
  assert.equal(Object.keys(englishMessages).some(key => key.startsWith('当前 Host 版本较旧，还不能汇总')), false)
})
