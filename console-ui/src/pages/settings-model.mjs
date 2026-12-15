import { configSectionKeys } from './config-navigation.mjs'

const GENERAL = {
  locale: ['界面与语言', '设置机器人使用的语言。'],
  menuKeyword: ['菜单入口', '设置用户打开机器人菜单的关键词。'],
  menuStyle: ['菜单样式', '设置机器人菜单的展示方式。'],
  log_level: ['运行日志', '调整运行日志的详细程度。'],
  http: ['连接与访问', '管理 Console 和 HTTP 服务的连接与访问设置。'],
  database: ['数据存储', '管理机器人使用的数据库连接。'],
}
const BUILTIN = {
  ai: ['对话与执行', '调整 AI 启用状态、工具执行和排队方式。'],
  assistant: ['助手任务', '设置助手任务和主动服务。'],
  speech: ['语音', '管理语音识别和语音合成。'],
  htmlRenderer: ['图片渲染', '设置 HTML 内容转为图片的方式。'],
  mcp: ['MCP 服务', '配置 Host 提供的 MCP 服务。'],
  a2a: ['Agent 互联', '配置 Host 提供的 Agent 互联服务。'],
}
// Presentation groups over the existing ai owner; these do not add configuration
// keys or change runtime defaults. Unknown future Host fields stay in the fallback.
const AI_CAPABILITIES = [
  { id: 'config:ai', title: '对话与执行', description: '调整 AI 启用状态、工具执行和排队方式。', fieldNames: ['enabled', 'agent'] },
  { id: 'ai:sessions', title: '会话与上下文', description: '管理会话保存、历史内容和上下文使用。', fieldNames: ['sessions', 'context'] },
  { id: 'ai:memory', title: '记忆与知识', description: '管理机器人记忆和知识检索。', fieldNames: ['memory', 'knowledge'] },
  { id: 'ai:images', title: '图片与感知', description: '设置多模态识别、图片生成和图片存储。', fieldNames: ['multimodal', 'imageGeneration', 'imageStorage'] },
  { id: 'ai:services', title: '外部服务', description: '管理 Agent 使用的 MCP 和 GitHub 服务。', fieldNames: ['mcpServers', 'githubMcp'] },
  { id: 'ai:responses', title: '回复与访问', description: '设置机器人何时回复，以及谁可以使用 AI。', fieldNames: ['trigger', 'access'] },
  { id: 'ai:usage', title: '用量与审计', description: '管理 AI 用量限制和审计记录。', fieldNames: ['usage', 'audit'] },
  { id: 'ai:collaboration', title: '协作', description: '设置 Workroom 协作能力。', fieldNames: ['workroom'] },
]
const NAMED_AI_FIELDS = ['providers', 'modelCatalog', 'modelPolicy', 'decisions', 'agents', ...AI_CAPABILITIES.flatMap(entry => entry.fieldNames)]
const SECTIONS = {
  general: ['基础运行', 'general'],
  builtin: ['内置能力', 'builtin'],
  extensions: ['已安装与自定义', 'extensions'],
  unavailable: ['未识别配置', 'unavailable'],
}
const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function configPath(configPaths, key) {
  const path = configPaths && Object.hasOwn(configPaths, key) ? configPaths[key] : undefined
  return Array.isArray(path) && path.length && path.every(part => typeof part === 'string' && part.length && !FORBIDDEN_PATH_KEYS.has(part))
    ? path : undefined
}

function configEntry(key, group, section, definition, writable) {
  return {
    id: `config:${encodeURIComponent(key)}`,
    configKey: key,
    group,
    section: SECTIONS[section][1],
    sectionTitle: SECTIONS[section][0],
    title: definition[0],
    description: definition[1],
    writable,
    builtin: section === 'general' || section === 'builtin',
  }
}

/** Presentation only: configPaths remain the Host's authority for all writes. */
export function buildSettingsCatalog(config, configKeys, configPaths) {
  const groups = [
    { id: 'general', title: '通用设置', description: '管理机器人的基础运行设置。', entries: [] },
    { id: 'presets', title: 'Agent 预设', description: '组合模型、角色和能力，设置不同助手的工作方式。', entries: [] },
    { id: 'plugins', title: '插件配置', description: '按能力查看插件，需要调整时再打开具体设置。', entries: [] },
  ]
  const byGroup = Object.fromEntries(groups.map(group => [group.id, group]))
  const declared = new Set(configKeys)
  const instances = config.plugins && typeof config.plugins === 'object' && !Array.isArray(config.plugins)
    ? new Set(Object.keys(config.plugins)) : new Set()
  const keys = configSectionKeys(config, configKeys)

  for (const key of keys) {
    const path = configPath(configPaths, key)
    const writable = declared.has(key) && path !== undefined
    // Reserved Host names only describe Host settings when the Host supplies their
    // root path. An aliased/nested plugin keeps its own owner and config identity.
    const hostOwned = declared.has(key) && !instances.has(key) && path?.length === 1 && path[0] === key
    if (hostOwned && Object.hasOwn(GENERAL, key)) {
      byGroup.general.entries.push(configEntry(key, 'general', 'general', GENERAL[key], writable))
    } else if (hostOwned && Object.hasOwn(BUILTIN, key)) {
      const entry = configEntry(key, 'plugins', 'builtin', BUILTIN[key], writable)
      if (key === 'ai') {
        // Model management (Services, Accounts, Profiles, purposes) has its own page, /agent/models;
        // old `?section=models` links redirect there (see inference/models-entry.mjs).
        byGroup.presets.entries.push({ ...entry, id: 'ai:agents', group: 'presets', title: 'Agent 预设',
          description: '为已有 Agent 配置名称与可用服务。', fieldNames: ['agents'] })
        byGroup.plugins.entries.push(...AI_CAPABILITIES.map(capability => ({ ...entry, ...capability,
          fieldNames: [...capability.fieldNames] })), { ...entry, id: 'ai:other', title: '其他 AI 设置',
          description: '查看当前 Host 提供的其他 AI 配置字段。', excludedFieldNames: [...NAMED_AI_FIELDS] })
      } else byGroup.plugins.entries.push(entry)
    } else {
      const section = declared.has(key) ? 'extensions' : 'unavailable'
      byGroup.plugins.entries.push(configEntry(key, 'plugins', section,
        key === 'plugin' ? ['项目插件', '管理当前项目根插件的业务设置。']
          : [key, section === 'unavailable' ? '已保存的配置项；Host 尚未提供可编辑路径。' : '查看此插件实例的配置。'], writable))
    }
  }

  const generalOrder = Object.keys(GENERAL)
  byGroup.general.entries.sort((a, b) => generalOrder.indexOf(a.configKey) - generalOrder.indexOf(b.configKey))
  const sectionOrder = ['builtin', 'extensions', 'unavailable']
  byGroup.plugins.entries.sort((a, b) => sectionOrder.indexOf(a.section) - sectionOrder.indexOf(b.section)
    || (a.configKey < b.configKey ? -1 : a.configKey > b.configKey ? 1 : 0))
  return groups
}

/**
 * Search labels and stable identities of every group; never inspect saved configuration values.
 * `translate` lets the visible (localized) labels match as well as the authored ones.
 */
export function filterSettingsCatalog(catalog, query, translate) {
  const search = query.trim().toLocaleLowerCase()
  if (!search) return catalog
  const labels = value => translate ? [value, translate(value)] : [value]
  return catalog.map(group => ({ ...group, entries: group.entries.filter(entry =>
    [group.title, entry.title, entry.description, entry.sectionTitle].flatMap(labels).concat(entry.configKey)
      .some(value => value.toLocaleLowerCase().includes(search))) }))
}

/** Preserve existing config links while making group landing pages explicit. */
export function resolveSettingsSelection(selection, catalog) {
  const entryId = selection?.startsWith('plugin:') ? `config:${encodeURIComponent(selection.slice(7))}` : selection
  for (const group of catalog) {
    const entry = group.entries.find(candidate => candidate.id === entryId)
    if (entry) return { group: group.id, entry }
    if (group.id === selection) return { group: group.id,
      ...(group.id === 'presets' && group.entries.length === 1 ? { entry: group.entries[0] } : {}) }
  }
  return { group: 'general' }
}

const LOCATION_KEYS = ['plugin', 'section', 'q']

/**
 * Read the settings location from the URL. `?plugin=<configKey>` is the link other pages build
 * (marketplace, plugin list and detail); `?section=` holds a group or presentation entry id and
 * `?q=` the cross-group search. A package name declared by exactly one instance selects that instance.
 */
export function settingsLocationFromParams(params, config) {
  const plugin = params.get('plugin')?.trim() ?? ''
  const section = params.get('section')?.trim() ?? ''
  const query = params.get('q') ?? ''
  if (plugin) {
    const declarations = config?.plugins && typeof config.plugins === 'object' && !Array.isArray(config.plugins) ? config.plugins : {}
    const instances = Object.hasOwn(declarations, plugin) || Object.hasOwn(config ?? {}, plugin) ? []
      : Object.keys(declarations).filter(key => declarations[key] === plugin)
    return { selection: `plugin:${instances.length === 1 ? instances[0] : plugin}`, requested: plugin, query }
  }
  return { selection: section || 'general', requested: section, query }
}

/** The URL for a settings location; unrelated parameters survive, and a flow context only while its plugin stays selected. */
export function settingsLocationParams(current, selection, query = '') {
  const next = new URLSearchParams()
  const plugin = selection.startsWith('plugin:') ? selection.slice(7)
    : selection.startsWith('config:') ? decodeURIComponent(selection.slice(7)) : ''
  if (plugin) next.set('plugin', plugin)
  else if (selection && selection !== 'general') next.set('section', selection)
  if (query.trim()) next.set('q', query)
  for (const [key, value] of current) {
    if (LOCATION_KEYS.includes(key) || (key === 'useCase' && plugin !== current.get('plugin'))) continue
    next.append(key, value)
  }
  return next
}

/** A requested location that resolves to nothing, so the page can say so instead of silently showing general settings. */
export function unresolvedSettingsLocation(location, catalog, config) {
  if (!location.requested) return null
  const { selection } = location
  const resolved = resolveSettingsSelection(selection, catalog)
  if (resolved.entry || resolved.group === selection) return null
  if (selection.startsWith('plugin:')) {
    const key = selection.slice(7)
    const declarations = config?.plugins && typeof config.plugins === 'object' && !Array.isArray(config.plugins) ? config.plugins : {}
    return { kind: Object.hasOwn(declarations, key) ? 'plugin-without-settings' : 'unknown-plugin', value: location.requested }
  }
  return { kind: 'unknown-section', value: location.requested }
}

const TREE_GENERAL_KEYS = ['locale', 'menuKeyword', 'menuStyle', 'log_level']
const TREE_AI_NORMAL_IDS = ['ai:responses', 'ai:memory', 'ai:images', 'config:speech', 'config:htmlRenderer']
const TREE_AI_DEVELOPER_IDS = [
  'config:ai',
  'ai:sessions',
  'ai:services',
  'config:mcp',
  'config:a2a',
  'ai:collaboration',
  'ai:usage',
  'ai:agents',
  'config:assistant',
  'ai:other',
]
const TREE_CONNECTION_KEYS = ['http', 'database']
const TREE_TITLE_OVERRIDES = {
  'config:http': 'Console 与 HTTP',
  'ai:services': '外部服务 MCP',
  'ai:collaboration': '协作 Workroom',
}
const ACCOUNT_QUICK_LINKS = [
  { kind: 'link', id: 'link:account', title: '个人账号与密码', description: '修改登录密码、个人资料与会话。', to: '/account' },
  { kind: 'link', id: 'link:access-tokens', title: 'API 令牌', description: '管理自动化与外部调用的访问令牌。', to: '/access/tokens' },
  { kind: 'link', id: 'link:access-users', title: '用户与权限', description: '管理 Console 用户账号与访问权限。', to: '/access/users' },
  { kind: 'link', id: 'link:access-roles', title: 'Console 角色', description: '管理角色与权限范围。', to: '/access/roles' },
  { kind: 'link', id: 'link:access-audit', title: '审计日志', description: '查看 Console 操作与安全审计记录。', to: '/access/audit' },
]

function entryLeaf(entry, developerOnly = false) {
  return {
    kind: 'entry',
    id: entry.id,
    title: Object.hasOwn(TREE_TITLE_OVERRIDES, entry.id) ? TREE_TITLE_OVERRIDES[entry.id] : entry.title,
    description: entry.description,
    entry,
    ...(developerOnly ? { developerOnly: true } : {}),
  }
}

/**
 * Build the 2-level searchable configuration directory tree from the authoritative catalog.
 * Normal mode keeps the tree focused on everyday settings; developer mode unlocks advanced AI
 * internals and plugin/low-level configuration branches. Active deep links remain visible.
 */
export function buildSettingsTree(catalog, options = {}) {
  const { developerMode = false, activeEntryId = '', activePluginKey = '', includeEnv = true } = options
  const allEntries = catalog.flatMap(group => group.entries)
  const byId = new Map(allEntries.map(entry => [entry.id, entry]))
  const byHostKey = new Map(
    allEntries
      .filter(entry => entry.builtin && entry.id === `config:${encodeURIComponent(entry.configKey)}`)
      .map(entry => [entry.configKey, entry]),
  )

  const branches = []

  const generalLeaves = TREE_GENERAL_KEYS
    .map(key => byHostKey.get(key))
    .filter(Boolean)
    .map(entry => entryLeaf(entry))
  if (generalLeaves.length) {
    branches.push({ id: 'general', title: '常规', defaultExpanded: true, leaves: generalLeaves })
  }

  const aiNormalLeaves = TREE_AI_NORMAL_IDS
    .map(id => byId.get(id))
    .filter(Boolean)
    .map(entry => entryLeaf(entry, false))
  const aiDeveloperLeaves = TREE_AI_DEVELOPER_IDS
    .map(id => byId.get(id))
    .filter(Boolean)
    .filter(entry => developerMode || entry.id === activeEntryId || (activePluginKey && entry.configKey === activePluginKey))
    .map(entry => entryLeaf(entry, true))
  const aiLeaves = [...aiNormalLeaves, ...aiDeveloperLeaves]
  if (aiLeaves.length) {
    branches.push({ id: 'ai', title: 'AI 行为与能力', defaultExpanded: true, leaves: aiLeaves })
  }

  const connectionLeaves = TREE_CONNECTION_KEYS
    .map(key => byHostKey.get(key))
    .filter(Boolean)
    .map(entry => entryLeaf(entry))
  if (includeEnv) {
    connectionLeaves.push({
      kind: 'env',
      id: 'env',
      title: '环境变量',
      description: '管理机器人运行时引用的环境变量。',
    })
  }
  if (connectionLeaves.length) {
    branches.push({ id: 'connection', title: '连接与存储', defaultExpanded: true, leaves: connectionLeaves })
  }

  branches.push({
    id: 'account',
    title: '账号与安全',
    defaultExpanded: false,
    leaves: ACCOUNT_QUICK_LINKS.map(link => ({ ...link })),
  })

  const pluginEntries = allEntries.filter(entry => entry.section === 'extensions' || entry.section === 'unavailable')
  const hasActivePluginDeepLink = Boolean(
    pluginEntries.some(entry => entry.id === activeEntryId || (activePluginKey && entry.configKey === activePluginKey)),
  )
  if (pluginEntries.length && (developerMode || hasActivePluginDeepLink)) {
    branches.push({
      id: 'plugins',
      title: '插件与底层配置',
      defaultExpanded: false,
      developerOnly: true,
      leaves: pluginEntries.map(entry => entryLeaf(entry, true)),
    })
  }

  return branches
}

/**
 * Filter directory tree branches and leaves in real time by metadata and localized labels.
 * Never inspects saved configuration values.
 */
export function filterSettingsTree(branches, query, translate) {
  const search = query.trim().toLocaleLowerCase()
  if (!search) return branches
  const labels = value => (translate ? [value, translate(value)] : [value])
  return branches
    .map(branch => {
      const branchLabels = labels(branch.title)
      const leaves = branch.leaves.filter(leaf => {
        const candidates = [
          ...branchLabels,
          ...labels(leaf.title),
          ...labels(leaf.description),
        ]
        if (leaf.kind === 'entry') {
          candidates.push(
            ...labels(leaf.entry.title),
            ...labels(leaf.entry.description),
            ...labels(leaf.entry.sectionTitle),
            leaf.entry.configKey,
          )
        }
        return candidates.some(value => value.toLocaleLowerCase().includes(search))
      })
      return { ...branch, leaves }
    })
    .filter(branch => branch.leaves.length > 0)
}

/** Pick the first editable/viewable entry leaf in the directory tree for instant right-pane display. */
export function defaultSettingsEntry(branches) {
  for (const branch of branches) {
    for (const leaf of branch.leaves) {
      if (leaf.kind === 'entry') return leaf.entry
    }
  }
  return undefined
}
