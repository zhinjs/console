import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSettingsCatalog,
  buildSettingsTree,
  defaultSettingsEntry,
  filterSettingsCatalog,
  filterSettingsTree,
  resolveSettingsSelection,
  settingsLocationFromParams,
  settingsLocationParams,
  unresolvedSettingsLocation,
} from '../console-ui/src/pages/settings-model.mjs'

const group = (catalog, id) => catalog.find(item => item.id === id)
const catalog = () => buildSettingsCatalog({ configVersion: 2, plugins: { qq: '@zhin.js/adapter-icqq' },
  ai: { providers: { private: { apiKey: 'SYNTHETIC-SECRET' } }, agents: { zhin: { model: 'private-model' } }, futureCapability: true },
  locale: 'en', qq: {}, legacy: { sensitive: 'HIDDEN' } },
['http', 'database', 'locale', 'log_level', 'ai', 'speech', 'plugin', 'qq'],
{ http: ['http'], database: ['database'], locale: ['locale'], log_level: ['log_level'], ai: ['ai'], speech: ['speech'], plugin: ['plugin'], qq: ['qq'] })

test('organizes authoritative Host settings and keeps one AI owner across presets and remaining capabilities', () => {
  const result = catalog()
  // Runtime model management lives only at /agent/models; settings no longer embeds it as a group.
  assert.deepEqual(result.map(item => item.id), ['general', 'presets', 'plugins'])
  assert.deepEqual(group(result, 'general').entries.map(item => item.configKey), ['locale', 'log_level', 'http', 'database'])
  const presets = group(result, 'presets').entries[0]
  const dialogue = group(result, 'plugins').entries.find(item => item.id === 'config:ai')
  const remaining = group(result, 'plugins').entries.find(item => item.id === 'ai:other')
  assert.equal(presets.configKey, 'ai'); assert.deepEqual(presets.fieldNames, ['agents'])
  assert.deepEqual(dialogue.fieldNames, ['enabled', 'agent'])
  assert.ok(remaining.excludedFieldNames.includes('modelCatalog')); assert.ok(remaining.excludedFieldNames.includes('modelPolicy'));
  assert.ok(remaining.excludedFieldNames.includes('providers')); assert.ok(remaining.excludedFieldNames.includes('agents'))
  assert.equal(remaining.fieldNames, undefined, 'future Host fields remain visible in the remaining AI capability')
  assert.ok(group(result, 'plugins').entries.find(item => item.configKey === 'speech').builtin)
  assert.equal(group(result, 'plugins').entries.find(item => item.configKey === 'qq').section, 'extensions')
  assert.equal(group(result, 'plugins').entries.find(item => item.configKey === 'legacy').writable, false)
  assert.equal(JSON.stringify(result).includes('SYNTHETIC-SECRET'), false)
  assert.equal(JSON.stringify(result).includes('private-model'), false)
})

test('classifies every current Host AI field once and keeps future fields reachable without changing configuration', () => {
  // The current Host schema's ai.properties keys. Pinning this inventory makes
  // overlap/omission visible while the catch-all preserves forward compatibility.
  const hostFields = ['workroom', 'agent', 'enabled', 'agents', 'sessions', 'context',
    'imageGeneration', 'multimodal', 'memory', 'knowledge', 'githubMcp', 'mcpServers', 'access', 'trigger', 'usage', 'audit', 'imageStorage']
  const document = { ai: Object.fromEntries([...hostFields, 'futureCapability'].map(key => [key, { unchanged: true }])) }
  const before = structuredClone(document)
  const result = buildSettingsCatalog(document, ['ai'], { ai: ['ai'] })
  const entries = result.flatMap(item => item.entries).filter(entry => entry.configKey === 'ai')
  assert.equal(entries.length, 10, 'role metadata, eight capabilities and future fields')
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length)
  for (const field of [...hostFields, 'futureCapability']) {
    const owners = entries.filter(entry => entry.fieldNames ? entry.fieldNames.includes(field)
      : entry.excludedFieldNames ? !entry.excludedFieldNames.includes(field) : true)
    assert.equal(owners.length, 1, `${field} belongs to exactly one presentation entry`)
    if (field === 'futureCapability') assert.equal(owners[0].id, 'ai:other')
  }
  assert.deepEqual(group(result, 'plugins').entries.map(entry => entry.title), [
    '对话与执行', '会话与上下文', '记忆与知识', '图片与感知', '外部服务', '回复与访问', '用量与审计', '协作', '其他 AI 设置',
  ])
  assert.deepEqual(document, before)
})

test('only declared Host paths authorize editing; missing and aliased paths never become Host settings by name', () => {
  const input = { plugins: { ai: '@custom/ai', http: '@custom/http' }, ai: {}, http: {}, unknown: {} }
  const before = structuredClone(input)
  const result = buildSettingsCatalog(input, ['ai', 'http', 'speech', 'nested'],
    { ai: ['plugins', 'ai'], http: ['http'], nested: ['parent', 'child'] })
  assert.deepEqual(group(result, 'presets').entries, [])
  assert.deepEqual(group(result, 'general').entries, [])
  const entries = group(result, 'plugins').entries
  assert.equal(entries.find(item => item.configKey === 'ai').builtin, false)
  assert.equal(entries.find(item => item.configKey === 'http').builtin, false)
  assert.equal(entries.find(item => item.configKey === 'nested').writable, true)
  assert.equal(entries.find(item => item.configKey === 'speech').writable, false)
  assert.equal(entries.find(item => item.configKey === 'unknown').writable, false)
  assert.deepEqual(input, before, 'catalog construction never changes configuration or inserts defaults')
})

test('keeps schema-declared but unset sections reachable and tolerates empty/no-AI catalogs', () => {
  assert.deepEqual(buildSettingsCatalog({}, []).map(item => item.entries), [[], [], []])
  const result = buildSettingsCatalog({}, ['http', 'speech', 'plugin'], { http: ['http'], speech: ['speech'], plugin: ['plugin'] })
  assert.equal(group(result, 'general').entries[0].configKey, 'http')
  assert.equal(group(result, 'plugins').entries.find(item => item.configKey === 'speech').writable, true)
  assert.equal(group(result, 'presets').entries.length, 0)
})

test('preserves legacy plugin links, rejects removed source selections and opens the scoped preset entry', () => {
  const result = catalog()
  assert.equal(resolveSettingsSelection('plugin:qq', result).entry.configKey, 'qq')
  assert.equal(resolveSettingsSelection('plugin:ai', result).entry.id, 'config:ai')
  assert.deepEqual(resolveSettingsSelection('models', result), { group: 'general' }, 'old model links are redirected by the page, not resolved here')
  assert.equal(resolveSettingsSelection('presets', result).entry.id, 'ai:agents')
  assert.deepEqual(resolveSettingsSelection('general', result), { group: 'general' })
  assert.deepEqual(resolveSettingsSelection('plugins', result), { group: 'plugins' })
  assert.deepEqual(resolveSettingsSelection('plugin:missing', result), { group: 'general' })
  assert.deepEqual(resolveSettingsSelection('yaml', result), { group: 'general' })
  assert.deepEqual(resolveSettingsSelection('declarations', result), { group: 'general' })
  const alias = buildSettingsCatalog({}, ['team/bot'], { 'team/bot': ['team', 'bot'] })
  assert.equal(resolveSettingsSelection('plugin:team/bot', alias).entry.configKey, 'team/bot')
})

test('search matches readable catalog metadata and owner keys without inspecting any saved value', () => {
  const result = catalog()
  assert.equal(filterSettingsCatalog(result, '语音').flatMap(item => item.entries).length, 1)
  assert.equal(filterSettingsCatalog(result, 'QQ').flatMap(item => item.entries)[0].configKey, 'qq')
  assert.equal(filterSettingsCatalog(result, 'SYNTHETIC-SECRET').flatMap(item => item.entries).length, 0)
  assert.equal(filterSettingsCatalog(result, 'private-model').flatMap(item => item.entries).length, 0)
  assert.equal(filterSettingsCatalog(result, '  '), result)
  assert.deepEqual(result, catalog(), 'search does not mutate the source catalog')
})

test('search also matches the localized labels the user actually sees', () => {
  const english = { '语音': 'Speech', '管理语音识别和语音合成。': 'Manage speech recognition and synthesis.' }
  const result = filterSettingsCatalog(catalog(), 'speech', message => english[message] ?? message)
  assert.deepEqual(result.flatMap(item => item.entries).map(entry => entry.configKey), ['speech'])
  assert.equal(filterSettingsCatalog(catalog(), 'SYNTHETIC-SECRET', message => message).flatMap(item => item.entries).length, 0)
})

test('settings locations round-trip through the URL and keep unrelated parameters', () => {
  const read = query => settingsLocationFromParams(new URLSearchParams(query))
  const write = (query, selection, search) => settingsLocationParams(new URLSearchParams(query), selection, search).toString()
  assert.deepEqual(read(''), { selection: 'general', requested: '', query: '' })
  assert.deepEqual(read('plugin=qq'), { selection: 'plugin:qq', requested: 'qq', query: '' })
  assert.deepEqual(read('section=ai%3Asessions&q=x'), { selection: 'ai:sessions', requested: 'ai:sessions', query: 'x' })
  assert.equal(write('', 'general'), '')
  assert.equal(write('', 'plugins'), 'section=plugins')
  assert.equal(write('', 'config:team%2Fbot'), 'plugin=team%2Fbot')
  assert.equal(write('', 'plugin:qq'), 'plugin=qq')
  assert.equal(write('', 'ai:sessions'), 'section=ai%3Asessions')
  assert.equal(write('section=plugins', 'plugins', '语音'), `section=plugins&q=${encodeURIComponent('语音')}`)
  assert.equal(write('plugin=qq&q=old&tab=x', 'general', '  '), 'tab=x')
  assert.equal(write('plugin=qq&useCase=group-welcome', 'config:qq'), 'plugin=qq&useCase=group-welcome', 'a flow context stays with its plugin')
  assert.equal(write('plugin=qq&useCase=group-welcome', 'general'), '', 'and is dropped when the user leaves it')
  const result = catalog()
  for (const entry of result.flatMap(group => group.entries)) {
    assert.equal(resolveSettingsSelection(read(write('', entry.id)).selection, result).entry?.id, entry.id, entry.id)
  }
})

test('a package-name link selects its only instance; unresolved links are reported by kind', () => {
  const config = { plugins: { qq: '@zhin.js/adapter-icqq', a: '@x/dup', b: '@x/dup', bare: '@x/bare' }, qq: {} }
  const result = catalog()
  assert.equal(settingsLocationFromParams(new URLSearchParams('plugin=%40zhin.js%2Fadapter-icqq'), config).selection, 'plugin:qq')
  assert.equal(settingsLocationFromParams(new URLSearchParams('plugin=%40x%2Fdup'), config).selection, 'plugin:@x/dup', 'ambiguous packages are not guessed')
  const unresolved = query => unresolvedSettingsLocation(settingsLocationFromParams(new URLSearchParams(query), config), result, config)
  assert.equal(unresolved(''), null)
  assert.equal(unresolved('plugin=qq'), null)
  assert.equal(unresolved('section=plugins'), null)
  assert.equal(unresolved('section=ai%3Amemory'), null)
  assert.deepEqual(unresolved('plugin=bare'), { kind: 'plugin-without-settings', value: 'bare' })
  assert.deepEqual(unresolved('plugin=nope'), { kind: 'unknown-plugin', value: 'nope' })
  assert.deepEqual(unresolved('section=yaml'), { kind: 'unknown-section', value: 'yaml' })
})

test('directory tree builds 2-level branches and gates developer-only AI and plugin settings by developerMode', () => {
  const fullCatalog = buildSettingsCatalog(
    {
      configVersion: 2,
      plugins: { qq: '@zhin.js/adapter-icqq' },
      ai: { providers: { private: { apiKey: 'SYNTHETIC-SECRET' } }, agents: { zhin: { model: 'private-model' } } },
      locale: 'zh-CN',
      menuKeyword: 'menu',
      menuStyle: 'text',
      log_level: 'info',
      http: { port: 8068 },
      database: {},
      speech: {},
      htmlRenderer: {},
      mcp: {},
      a2a: {},
      qq: {},
      legacy: { untouched: true },
    },
    ['locale', 'menuKeyword', 'menuStyle', 'log_level', 'http', 'database', 'ai', 'speech', 'htmlRenderer', 'mcp', 'a2a', 'qq'],
    {
      locale: ['locale'],
      menuKeyword: ['menuKeyword'],
      menuStyle: ['menuStyle'],
      log_level: ['log_level'],
      http: ['http'],
      database: ['database'],
      ai: ['ai'],
      speech: ['speech'],
      htmlRenderer: ['htmlRenderer'],
      mcp: ['mcp'],
      a2a: ['a2a'],
      qq: ['qq'],
    },
  )

  const normalTree = buildSettingsTree(fullCatalog, { developerMode: false })
  assert.deepEqual(normalTree.map(branch => branch.id), ['general', 'ai', 'connection', 'account'])
  assert.equal(normalTree.find(branch => branch.id === 'general').defaultExpanded, true)
  assert.deepEqual(
    normalTree.find(branch => branch.id === 'general').leaves.map(leaf => leaf.title),
    ['界面与语言', '菜单入口', '菜单样式', '运行日志'],
  )
  assert.deepEqual(
    normalTree.find(branch => branch.id === 'ai').leaves.map(leaf => leaf.id),
    ['ai:responses', 'ai:memory', 'ai:images', 'config:speech', 'config:htmlRenderer'],
  )
  assert.deepEqual(
    normalTree.find(branch => branch.id === 'connection').leaves.map(leaf => leaf.title),
    ['Console 与 HTTP', '数据存储', '环境变量'],
  )
  assert.deepEqual(
    normalTree.find(branch => branch.id === 'account').leaves.map(leaf => leaf.to),
    ['/account', '/access/tokens', '/access/users', '/access/roles', '/access/audit'],
  )
  assert.equal(defaultSettingsEntry(normalTree)?.configKey, 'locale')

  // Developer mode unlocks advanced AI leaves and the collapsed plugins branch.
  const devTree = buildSettingsTree(fullCatalog, { developerMode: true })
  assert.deepEqual(devTree.map(branch => branch.id), ['general', 'ai', 'connection', 'account', 'plugins'])
  assert.equal(devTree.find(branch => branch.id === 'plugins').defaultExpanded, false)
  const devAiIds = devTree.find(branch => branch.id === 'ai').leaves.map(leaf => leaf.id)
  for (const id of ['config:ai', 'ai:sessions', 'ai:services', 'config:mcp', 'config:a2a', 'ai:collaboration', 'ai:usage']) {
    assert.ok(devAiIds.includes(id), `${id} is unlocked in developer mode`)
  }
  assert.deepEqual(
    devTree.find(branch => branch.id === 'plugins').leaves.map(leaf => leaf.entry.configKey),
    ['qq', 'legacy'],
  )

  // Normal mode still reveals the plugins branch when a ?plugin=<name> deep link is active.
  const deepLinkedTree = buildSettingsTree(fullCatalog, { developerMode: false, activePluginKey: 'qq' })
  assert.ok(deepLinkedTree.some(branch => branch.id === 'plugins'))
})

test('directory tree search filters branches and leaves by metadata and localized labels without inspecting saved values', () => {
  const tree = buildSettingsTree(catalog(), { developerMode: true })
  assert.strictEqual(filterSettingsTree(tree, '   '), tree)

  const bySpeech = filterSettingsTree(tree, '语音')
  assert.deepEqual(bySpeech.map(branch => branch.id), ['ai'])
  assert.deepEqual(bySpeech[0].leaves.map(leaf => leaf.id), ['config:speech'])

  const byEnglish = filterSettingsTree(tree, 'speech', message => (message === '语音' ? 'Speech' : message))
  assert.deepEqual(byEnglish.map(branch => branch.id), ['ai'])
  assert.deepEqual(byEnglish[0].leaves.map(leaf => leaf.id), ['config:speech'])

  const byHttp = filterSettingsTree(tree, 'HTTP')
  assert.deepEqual(byHttp.map(branch => branch.id), ['connection'])
  assert.deepEqual(byHttp[0].leaves.map(leaf => leaf.id), ['config:http'])

  const byAccount = filterSettingsTree(tree, '令牌')
  assert.deepEqual(byAccount.map(branch => branch.id), ['account'])
  assert.deepEqual(byAccount[0].leaves.map(leaf => leaf.to), ['/access/tokens'])

  assert.deepEqual(filterSettingsTree(tree, 'SYNTHETIC-SECRET'), [])
  assert.deepEqual(filterSettingsTree(tree, 'private-model'), [])
})
