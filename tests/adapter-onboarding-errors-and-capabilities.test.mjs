import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readEndpointError, ENDPOINT_ERROR_CATEGORY_LABELS } from '../console-ui/src/components/endpoint-error-model.mjs'
import { resolveEndpointCapabilities } from '../console-ui/src/utils/endpoint-capabilities.mjs'

const src = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

test('readEndpointError classifies lastError and startFailure and hides errors when online', () => {
  assert.equal(readEndpointError(null), null)
  assert.equal(readEndpointError({ status: 'online', connected: true, lastError: { category: 'auth', message: 'stale', at: 1 } }), null)
  assert.equal(readEndpointError({ status: 'offline', connected: false }), null)

  const authErr = readEndpointError({
    status: 'offline',
    connected: false,
    lastError: { category: 'auth', message: 'Invalid bot token', at: 1700000000000 },
  })
  assert.deepEqual(authErr, {
    category: 'auth',
    categoryLabel: ENDPOINT_ERROR_CATEGORY_LABELS.auth,
    message: 'Invalid bot token',
    at: 1700000000000,
    source: 'lastError',
  })

  const netErr = readEndpointError({
    status: 'offline',
    connected: false,
    startFailure: { code: 'ECONNREFUSED', at: 1700000000500 },
  })
  assert.deepEqual(netErr, {
    category: 'network',
    categoryLabel: ENDPOINT_ERROR_CATEGORY_LABELS.network,
    message: 'ECONNREFUSED',
    at: 1700000000500,
    source: 'startFailure',
  })

  const cfgErr = readEndpointError({
    status: 'offline',
    connected: false,
    lastError: { category: 'config', message: 'Missing appId', at: 1700000001000 },
    startFailure: { code: 'IGNORED_CODE', at: 1700000000000 },
  })
  assert.equal(cfgErr?.source, 'lastError')
  assert.equal(cfgErr?.categoryLabel, '配置')
  assert.equal(cfgErr?.message, 'Missing appId')
})

test('resolveEndpointCapabilities unlocks Slack, Discord, Lark, and OneBot11 via managementCapabilities and hides deleteFriend', () => {
  const slack = resolveEndpointCapabilities('slack', ['listFriends', 'listGroups', 'listChannels', 'listGroupMembers'])
  assert.equal(slack.fromServer, true)
  assert.equal(slack.listFriends, true)
  assert.equal(slack.listGroups, true)
  assert.equal(slack.listChannels, true)
  assert.equal(slack.listGroupMembers, true)
  assert.equal(slack.deleteFriend, false, 'Slack must not expose destructive deleteFriend')
  assert.equal(slack.kickGroupMember, false)
  assert.equal(slack.muteGroupMember, false)
  assert.equal(slack.setGroupAdmin, false)

  const discord = resolveEndpointCapabilities('discord', ['listGroups', 'listChannels', 'listGroupMembers', 'kickGroupMember'])
  assert.equal(discord.listFriends, false)
  assert.equal(discord.listGroups, true)
  assert.equal(discord.listChannels, true)
  assert.equal(discord.listGroupMembers, true)
  assert.equal(discord.kickGroupMember, true)
  assert.equal(discord.deleteFriend, false, 'Discord must not expose destructive deleteFriend')

  const lark = resolveEndpointCapabilities('lark', ['listGroups', 'listGroupMembers'])
  assert.equal(lark.listGroups, true)
  assert.equal(lark.listGroupMembers, true)
  assert.equal(lark.deleteFriend, false)

  const onebot = resolveEndpointCapabilities('onebot11', ['listFriends', 'listGroups', 'listGroupMembers', 'kickGroupMember', 'muteGroupMember', 'setGroupAdmin', 'deleteFriend'])
  assert.equal(onebot.listFriends, true)
  assert.equal(onebot.listGroups, true)
  assert.equal(onebot.listGroupMembers, true)
  assert.equal(onebot.kickGroupMember, true)
  assert.equal(onebot.muteGroupMember, true)
  assert.equal(onebot.setGroupAdmin, true)
  assert.equal(onebot.deleteFriend, true)
})

test('resolveEndpointCapabilities preserves backwards-compatible fallback when managementCapabilities is absent', () => {
  const legacyIcqq = resolveEndpointCapabilities('icqq', undefined)
  assert.equal(legacyIcqq.fromServer, false)
  assert.equal(legacyIcqq.listFriends, true)
  assert.equal(legacyIcqq.listGroups, true)
  assert.equal(legacyIcqq.listGroupMembers, true)
  assert.equal(legacyIcqq.deleteFriend, true)

  const legacyNapcat = resolveEndpointCapabilities('napcat', undefined)
  assert.equal(legacyNapcat.listFriends, true)
  assert.equal(legacyNapcat.listGroups, true)
  assert.equal(legacyNapcat.listGroupMembers, false)

  for (const adapter of ['slack', 'discord', 'telegram', 'sandbox', 'lark']) {
    const legacy = resolveEndpointCapabilities(adapter, undefined)
    assert.equal(legacy.deleteFriend, false, `${adapter} never exposes deleteFriend without capability`)
    assert.equal(legacy.listChannels, true)
  }
})

test('EndpointErrorNotice, lifecycle controls, adapter shortcut, DB-vs-YAML tip, capability gating, and direct session creation are wired', async () => {
  const [card, overview, access, endpointPage, adapterPage, configForm, chatIndex, sidebar] = await Promise.all([
    src('components/BotAccountCard.tsx'),
    src('pages/scope/overview-panels.tsx'),
    src('pages/scope/endpoint-access.tsx'),
    src('pages/scope/endpoint-page.tsx'),
    src('pages/scope/adapter-page.tsx'),
    src('components/PluginConfigForm/index.tsx'),
    src('pages/endpoint-detail/index.tsx'),
    src('pages/endpoint-detail/ConversationSidebar.tsx'),
  ])

  // 1. Error surfacing
  assert.match(card, /readEndpointError\(endpoint\)/)
  assert.match(card, /endpointError\.message/)
  assert.match(overview, /<EndpointErrorNotice/)
  assert.match(access, /<EndpointErrorNotice/)

  // 2. Lifecycle controls, adapter settings shortcut, DB-vs-YAML guidance
  assert.match(endpointPage, /ManagedAccountsProvider/)
  assert.match(endpointPage, /i18n\.t\('启动'\)/)
  assert.match(endpointPage, /i18n\.t\('重启'\)/)
  assert.match(endpointPage, /i18n\.t\('停止'\)/)
  assert.match(endpointPage, /i18n\.t\('编辑账号'\)/)
  assert.match(adapterPage, /\{canReadSettings \? \(\s*<PluginSettingsSection/)
  assert.match(adapterPage, /excludeFields=\{\['endpoints'\]\}/)
  assert.match(adapterPage, /adapterContext="scope-tab"/)
  assert.doesNotMatch(adapterPage, /\/ops\/config\?plugin=/)
  assert.match(configForm, /Object\.hasOwn\(fields, 'endpoints'\)/)
  assert.match(configForm, /账号请在对应适配器工作台增删和启停（实时生效），此处仅修改插件全局默认参数。/)
  assert.match(configForm, /账号请在本页上方的连接管理里实时增删和启停，此处仅调整插件全局默认参数。/)

  // 3. Capability-driven chat panel & actions
  assert.doesNotMatch(chatIndex, /仅 ICQQ 群聊/)
  assert.match(chatIndex, /capabilities\.deleteFriend/)
  assert.match(chatIndex, /capabilities\.muteGroupMember/)
  assert.match(chatIndex, /capabilities\.setGroupAdmin/)
  assert.match(chatIndex, /capabilities\.kickGroupMember/)

  // 4. Direct session creation & offline quick-start
  assert.match(sidebar, /i18n\.t\('按 ID 发起会话'\)/)
  assert.match(chatIndex, /availability\.reason === 'offline'/)
  assert.match(chatIndex, /i18n\.t\('启动账号'\)/)
  assert.match(chatIndex, /i18n\.t\('前往接入'\)/)
})
