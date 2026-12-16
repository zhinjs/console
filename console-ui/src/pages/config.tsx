import './settings-tree.css'
import { useI18n } from '../i18n'
import { useState, useEffect, useMemo, useRef, useCallback, type ComponentType } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useConfigSource } from '../hooks/useConfigSource'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { PluginSettingsSection } from '../components/PluginSettingsSection'
import { ConfigurationLiveStatus } from '../components/PluginConfigForm/ConfigurationLiveStatus'
import { configurationSupportsApply } from '../components/PluginConfigForm/config-live-status.mjs'
import { parse as parseYaml } from 'yaml'
import {
  Settings, AlertCircle, ChevronRight, ArrowUpRight, SlidersHorizontal, Bot,
  Globe, LayoutGrid, FileText, Shield, Database, Brain, Package, Search, KeyRound,
  UserCog, Users, Activity, Mic, Image as ImageIcon, ChevronDown,
} from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  Input,
  PageHeader,
  PageShell,
  Skeleton,
} from '@zhin.js/console-ui'
import { StatusState } from '../components/StatusState'
import { readErrorSummary } from '../utils/read-error.mjs'
import {
  buildSettingsCatalog,
  buildSettingsTree,
  defaultSettingsEntry,
  filterSettingsTree,
  resolveSettingsSelection,
  settingsLocationFromParams,
  settingsLocationParams,
  unresolvedSettingsLocation,
  type SettingsEntry,
  type SettingsTreeBranchId,
  type SettingsTreeLeaf,
} from './settings-model.mjs'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { legacySettingsModelsRedirect } from './inference/models-entry.mjs'
import { WelcomeFlowContext } from './WelcomeFlowContext'
import { useUnsavedChangesGuard } from '../utils/useUnsavedChangesGuard'
import { setOwnerDirty } from '../utils/unsaved-changes-guard.mjs'

/** `config:get-source` needs `ops.config.read` (`CONSOLE_RPC_PERMISSIONS`). */
const CONFIG_READ_PERMISSIONS = ['ops.config.read']

function getLeafIcon(leaf: SettingsTreeLeaf) {
  if (leaf.kind === 'env') return KeyRound
  if (leaf.kind === 'link') {
    if (leaf.id === 'link:account') return UserCog
    if (leaf.id === 'link:access-tokens') return KeyRound
    if (leaf.id === 'link:access-users') return Users
    if (leaf.id === 'link:access-roles') return Shield
    return Activity
  }
  const id = leaf.entry.id.toLowerCase()
  const key = leaf.entry.configKey.toLowerCase()
  if (key.includes('locale') || key.includes('lang') || id.includes('locale')) return Globe
  if (key.includes('menu') || id.includes('menu')) return LayoutGrid
  if (key.includes('log') || id.includes('log')) return FileText
  if (key.includes('http') || key.includes('network') || id.includes('http') || id.includes('responses')) return Shield
  if (key.includes('database') || key.includes('db') || id.includes('database')) return Database
  if (key === 'speech') return Mic
  if (key === 'htmlrenderer' || id === 'ai:images') return ImageIcon
  if (id.includes('agent') || key === 'a2a' || key === 'assistant') return Bot
  if (id.startsWith('ai:') || key === 'ai' || key === 'mcp') return Brain
  if (leaf.entry.section === 'extensions' || leaf.entry.section === 'unavailable') return Package
  return SlidersHorizontal
}

function EditableConfigPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) {
    return <Card className="p-4" role="status">{i18n.t("连接身份已变化，请登录当前 Host 后重新读取配置。")}</Card>
  }
  return <EditableConfigSession key={scope} connectionScope={scope} />
}

function EditableConfigSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const [searchParams, setSearchParams] = useSearchParams()
  const pluginFromUrl = searchParams.get('plugin')?.trim() ?? ''
  const {
    source, format, configKeys: pluginKeys, loading, loaded, error, readDenied, load, snapshot,
    applyConfiguration, applyLoading, applyError, applyBlocked,
  } = useConfigSource()
  const [visitedEntries, setVisitedEntries] = useState<Map<string, SettingsEntry>>(() => new Map())
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false)
  const [expandedBranches, setExpandedBranches] = useState<Record<string, boolean>>({
    general: true,
    ai: true,
    connection: true,
    account: false,
    plugins: false,
  })
  const contentRef = useRef<HTMLDivElement>(null)
  // The search box owns its text (router updates run as transitions, which would fight a
  // controlled input); the URL mirrors it so refresh and shared links restore the search.
  const urlQuery = searchParams.get('q') ?? ''
  const [sectionFilter, setFilterText] = useState(urlQuery)
  const writtenQuery = useRef(urlQuery)
  // Hidden forms stay mounted, so switching sections keeps their drafts; leaving the page does not.
  const [dirtyOwners, setDirtyOwners] = useState<ReadonlySet<string>>(() => new Set())
  const reportDirty = useCallback((key: string, dirty: boolean) => setDirtyOwners(previous => setOwnerDirty(previous, key, dirty)), [])
  const leaveConfirmation = useUnsavedChangesGuard(dirtyOwners.size > 0)

  const parsedConfig = useMemo(() => {
    try {
      return (format === 'json' ? JSON.parse(source) : parseYaml(source)) || {}
    } catch {
      return {}
    }
  }, [source, format])

  const catalog = useMemo(
    () => buildSettingsCatalog(parsedConfig, pluginKeys, snapshot?.configPaths),
    [parsedConfig, pluginKeys, snapshot?.configPaths],
  )
  const settingsLocation = settingsLocationFromParams(searchParams, parsedConfig)
  const activeSection = settingsLocation.selection
  const isEnvSection = activeSection === 'env'
  const [envVisited, setEnvVisited] = useState(() => isEnvSection)
  const [EnvPage, setEnvPage] = useState<ComponentType | null>(null)

  const rawSelection = isEnvSection
    ? { group: 'general' as const, entry: undefined }
    : resolveSettingsSelection(activeSection, catalog)

  const tree = useMemo(
    () => buildSettingsTree(catalog, {
      developerMode,
      activeEntryId: rawSelection.entry?.id ?? '',
      activePluginKey: pluginFromUrl,
    }),
    [catalog, developerMode, rawSelection.entry?.id, pluginFromUrl],
  )

  const activeEntry = useMemo(() => {
    if (isEnvSection) return undefined
    if (rawSelection.entry) return rawSelection.entry
    if (activeSection === 'plugins') {
      const pluginsBranch = tree.find(branch => branch.id === 'plugins')
      const firstPlugin = pluginsBranch?.leaves.find(leaf => leaf.kind === 'entry')
      if (firstPlugin?.kind === 'entry') return firstPlugin.entry
    }
    return defaultSettingsEntry(tree)
  }, [isEnvSection, rawSelection.entry, activeSection, tree])

  const activeLeafId = isEnvSection ? 'env' : activeEntry?.id ?? ''
  const activeBranchId = useMemo<SettingsTreeBranchId | undefined>(() => {
    for (const branch of tree) {
      if (branch.leaves.some(leaf => leaf.id === activeLeafId)) return branch.id
    }
    return undefined
  }, [tree, activeLeafId])

  const activeLeafTitle = useMemo(() => {
    for (const branch of tree) {
      const leaf = branch.leaves.find(item => item.id === activeLeafId)
      if (leaf) return leaf.title
    }
    return activeEntry?.title ?? '设置'
  }, [tree, activeLeafId, activeEntry?.title])

  const unresolved = loaded && !isEnvSection ? unresolvedSettingsLocation(settingsLocation, catalog, parsedConfig) : null

  const showLocation = useCallback((selection: string, query?: string) => {
    const nextQuery = query === undefined ? writtenQuery.current : query
    if (query !== undefined) {
      setFilterText(query)
      writtenQuery.current = query.trim() ? query : ''
    }
    setSearchParams(current => settingsLocationParams(current, selection, nextQuery), { replace: true })
  }, [setSearchParams])

  const selectLeaf = useCallback((selection: string) => {
    setMobileTreeOpen(false)
    showLocation(selection)
  }, [showLocation])

  const handleSearchChange = useCallback((query: string) => {
    setFilterText(query)
    writtenQuery.current = query.trim() ? query : ''
    const currentSelection = isEnvSection ? 'env' : activeEntry?.id ?? activeSection
    setSearchParams(current => settingsLocationParams(current, currentSelection, query), { replace: true })
  }, [isEnvSection, activeEntry?.id, activeSection, setSearchParams])

  const toggleBranch = useCallback((branchId: string) => {
    setExpandedBranches(previous => ({ ...previous, [branchId]: !(previous[branchId] ?? false) }))
  }, [])

  const normalizedFilter = sectionFilter.trim().toLocaleLowerCase()
  const filteredTree = useMemo(
    () => (normalizedFilter ? filterSettingsTree(tree, sectionFilter, message => i18n.t(message)) : tree),
    [tree, sectionFilter, normalizedFilter, i18n],
  )

  const ownerKeys = useMemo(
    () => [...new Set(catalog.flatMap(group => group.entries.map(entry => entry.configKey)))],
    [catalog],
  )
  const configuredAgents = parsedConfig && typeof parsedConfig === 'object' && !Array.isArray(parsedConfig)
    && (parsedConfig as Record<string, unknown>).ai && typeof (parsedConfig as Record<string, unknown>).ai === 'object'
    ? ((parsedConfig as Record<string, Record<string, unknown>>).ai.agents)
    : undefined
  const hasConfiguredAgents = Boolean(
    configuredAgents && typeof configuredAgents === 'object' && !Array.isArray(configuredAgents) && Object.keys(configuredAgents).length > 0,
  )
  const showEmptyAgentsPreset = !isEnvSection && activeEntry?.id === 'ai:agents' && !hasConfiguredAgents

  useEffect(() => {
    if (!activeBranchId) return
    setExpandedBranches(previous => (previous[activeBranchId] ? previous : { ...previous, [activeBranchId]: true }))
  }, [activeBranchId])

  useEffect(() => {
    if (!isEnvSection) return
    setEnvVisited(true)
    if (EnvPage) return
    let active = true
    void import('./env').then((mod) => {
      if (active) setEnvPage(() => mod.default)
    }).catch(() => {})
    return () => { active = false }
  }, [isEnvSection, EnvPage])

  useEffect(() => {
    if (loaded && activeEntry && !(activeEntry.id === 'ai:agents' && !hasConfiguredAgents)) {
      setVisitedEntries(previous => previous.get(activeEntry.configKey)?.id === activeEntry.id
        ? previous : new Map(previous).set(activeEntry.configKey, activeEntry))
    }
  }, [loaded, activeEntry, hasConfiguredAgents])

  // Another link to this page (for example the command center's plain /config) replaces the search.
  useEffect(() => {
    if (urlQuery === writtenQuery.current) return
    writtenQuery.current = urlQuery
    setFilterText(urlQuery)
  }, [urlQuery])

  // Query-only navigation keeps the scroll position; bring an opened entry into view when scrolled past top.
  const activeEntryId = activeEntry?.id
  useEffect(() => {
    const content = contentRef.current
    if (!loaded || !activeEntryId || !content) return
    if (content.getBoundingClientRect().top < 0) content.scrollIntoView({ block: 'start' })
  }, [loaded, activeEntryId])

  if (loading && !source) {
    return (
      <PageShell>
        <PageHeader title={i18n.t("设置")} description={i18n.t("加载配置中...")} />
        <StatusState kind="loading" onRetry={() => void load().catch(() => {})} placeholder={<div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>} />
      </PageShell>
    )
  }

  // 无权限 is the standard panel (Console 重构规范 §空态与错误态): which permission is missing, no 重试读取.
  if (readDenied && !loaded) {
    return (
      <PageShell>
        <PageHeader title={i18n.t("设置")} />
        <StatusState kind="forbidden" permissions={CONFIG_READ_PERMISSIONS} />
      </PageShell>
    )
  }

  const fallbackLabel = i18n.t(activeLeafTitle)

  return (
    <PageShell>
      <PageHeader
        title={i18n.t("设置")}
        description={i18n.t("按目录快速查找并即时编辑系统配置。")}
      />

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="space-y-2">
            <p>{readErrorSummary(error, i18n.t("配置"), i18n.locale)}</p>
            <details><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><pre className="mt-2 whitespace-pre-wrap break-words text-xs">{error}</pre></details>
            <Button variant="secondary" size="sm" onClick={() => void load().catch(() => {})}>{i18n.t("重试读取")}</Button>
          </AlertDescription>
        </Alert>
      )}

      {searchParams.get('useCase') === 'group-welcome' && pluginFromUrl && activeEntry?.configKey === pluginFromUrl && loaded
        ? <WelcomeFlowContext instanceKey={pluginFromUrl} kind="config" /> : null}

      {loaded ? (
        <div className="console-settings-tree-layout">
          <button
            type="button"
            className="console-settings-tree-mobile-bar"
            aria-expanded={mobileTreeOpen}
            aria-controls="settings-directory-tree"
            onClick={() => setMobileTreeOpen(open => !open)}
          >
            <span className="console-settings-tree-mobile-copy">
              <span className="console-settings-tree-mobile-label">{i18n.t("配置目录树")}</span>
              <span className="console-settings-tree-mobile-value">{i18n.t(activeLeafTitle)}</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${mobileTreeOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          <aside
            id="settings-directory-tree"
            className={`console-settings-tree-sidebar${mobileTreeOpen ? '' : ' is-mobile-collapsed'}`}
          >
            <div className="console-settings-tree-search">
              <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                aria-label={i18n.t("搜索设置")}
                placeholder={i18n.t("搜索设置项…")}
                value={sectionFilter}
                onChange={event => handleSearchChange(event.target.value)}
                className="h-9 pl-9 pr-3 text-sm"
              />
            </div>

            <nav className="console-settings-tree-body" aria-label={i18n.t("配置目录树")}>
              {filteredTree.length ? filteredTree.map(branch => {
                const isExpanded = normalizedFilter ? true : (expandedBranches[branch.id] ?? branch.defaultExpanded)
                const branchDirty = branch.leaves.some(leaf => leaf.kind === 'entry' && dirtyOwners.has(leaf.entry.configKey))
                return (
                  <div key={branch.id} className="console-settings-tree-branch">
                    <button
                      type="button"
                      className="console-settings-tree-branch-btn"
                      aria-expanded={isExpanded}
                      onClick={() => toggleBranch(branch.id)}
                    >
                      <ChevronRight
                        className={`console-settings-tree-chevron${isExpanded ? ' is-expanded' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">{i18n.t(branch.title)}</span>
                      {branchDirty && !isExpanded ? (
                        <span className="console-settings-tree-dirty-dot" aria-label={i18n.t("未保存")} />
                      ) : null}
                    </button>

                    {isExpanded ? (
                      <div className="console-settings-tree-leaves" role="group" aria-label={i18n.t(branch.title)}>
                        {branch.leaves.map(leaf => {
                          const LeafIcon = getLeafIcon(leaf)
                          if (leaf.kind === 'link') {
                            return (
                              <Link
                                key={leaf.id}
                                to={leaf.to}
                                className="console-settings-tree-leaf"
                                onClick={() => setMobileTreeOpen(false)}
                              >
                                <LeafIcon aria-hidden="true" />
                                <span className="console-settings-tree-leaf-title">{i18n.t(leaf.title)}</span>
                                <ArrowUpRight className="ml-auto h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
                              </Link>
                            )
                          }
                          const isCurrent = leaf.id === activeLeafId
                          const isDirty = leaf.kind === 'entry' && dirtyOwners.has(leaf.entry.configKey)
                          const isReadonly = leaf.kind === 'entry' && !leaf.entry.writable
                          return (
                            <button
                              key={leaf.id}
                              type="button"
                              className="console-settings-tree-leaf"
                              aria-current={isCurrent ? 'page' : undefined}
                              onClick={() => selectLeaf(leaf.id)}
                            >
                              <LeafIcon aria-hidden="true" />
                              <span className="console-settings-tree-leaf-title">{i18n.t(leaf.title)}</span>
                              {isDirty ? (
                                <small className="console-settings-tree-dirty">{i18n.t("未保存")}</small>
                              ) : isReadonly ? (
                                <small className="console-settings-tree-readonly">{i18n.t("只读")}</small>
                              ) : null}
                            </button>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                )
              }) : (
                <div className="console-settings-tree-empty" role="status">
                  <p>{i18n.t("没有匹配的设置")}</p>
                  <Button type="button" variant="secondary" size="sm" onClick={() => handleSearchChange('')}>
                    {i18n.t("清除搜索")}
                  </Button>
                </div>
              )}
            </nav>

            {!developerMode ? (
              <div className="console-settings-tree-footer">
                <p>{i18n.t("插件与账号配置请前往插件中心或对应账号页")}</p>
                <div className="console-settings-tree-footer-links">
                  <Link to="/plugins" className="console-settings-tree-footer-link">
                    {i18n.t("插件中心")}
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <Link to="/account" className="console-settings-tree-footer-link">
                    {i18n.t("个人账号")}
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ) : null}
          </aside>

          <div className="console-settings-tree-pane" ref={contentRef}>
            {unresolved ? (
              <Alert role="status">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription className="space-y-2">
                  <p>{unresolved.kind === 'plugin-without-settings'
                    ? i18n.t("插件「{0}」没有可在此编辑的配置项，已显示{1}。", [unresolved.value, fallbackLabel])
                    : unresolved.kind === 'unknown-plugin'
                      ? i18n.t("当前 Host 没有名为「{0}」的插件配置，已显示{1}。", [unresolved.value, fallbackLabel])
                      : i18n.t("链接中的设置位置「{0}」不存在，已显示{1}。", [unresolved.value, fallbackLabel])}</p>
                  {unresolved.kind !== 'unknown-section' ? (
                    <Button asChild variant="secondary" size="sm">
                      <Link to={`/plugins/${encodeURIComponent(unresolved.value)}`}>{i18n.t("查看插件详情")}</Link>
                    </Button>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            {!isEnvSection && (showEmptyAgentsPreset || !activeEntry?.writable) ? (
              <ConfigurationLiveStatus
                result={snapshot}
                revision={snapshot?.revision}
                onRefresh={() => void load().catch(() => {})}
                onApply={configurationSupportsApply(snapshot) ? () => void applyConfiguration() : undefined}
                disabled={loading || applyBlocked}
                applying={applyLoading}
                actionError={applyError}
              />
            ) : null}

            {showEmptyAgentsPreset ? (
              <section className="console-settings-category">
                <div className="console-settings-empty" role="status">
                  <Bot aria-hidden="true" />
                  <h3>{i18n.t("当前没有可配置项目")}</h3>
                  <p>{i18n.t("配置字段定义不可用，请在文件管理中查看配置。")}</p>
                  <Button asChild variant="outline" size="sm"><Link to="/ops/files">{i18n.t("打开文件管理")}</Link></Button>
                </div>
              </section>
            ) : null}

            {!isEnvSection && !activeEntry ? (
              <div className="console-settings-empty" role="status">
                <Settings aria-hidden="true" />
                <h3>{i18n.t("当前没有可配置项目")}</h3>
              </div>
            ) : null}

            {envVisited ? (
              <section
                hidden={!isEnvSection}
                aria-label={i18n.t("环境变量")}
                className="min-w-0 w-full [&_header.console-page-header]:hidden"
              >
                {EnvPage ? <EnvPage /> : <Skeleton className="h-48 w-full" />}
              </section>
            ) : null}

            {ownerKeys.map(key => {
              // A configuration owner has exactly one form and CAS-bound draft. In
              // particular, switching AI views never creates independent ai drafts.
              const entry = !isEnvSection && activeEntry?.configKey === key && !showEmptyAgentsPreset ? activeEntry : visitedEntries.get(key)
              const visible = !isEnvSection && activeEntry?.configKey === key && !showEmptyAgentsPreset
              return (
                <section key={key} hidden={!visible} className="console-settings-form console-settings-detail" aria-label={entry ? i18n.t(entry.title) : key}>
                  {entry && !entry.writable ? (
                    <Card className="console-settings-empty">
                      <Settings aria-hidden="true" />
                      <h3>{i18n.t(entry.title)}</h3>
                      <p>{i18n.t("此项暂不支持表单编辑。")}</p>
                      <Button asChild variant="secondary"><Link to="/ops/files">{i18n.t("打开文件管理")}</Link></Button>
                    </Card>
                  ) : entry ? (
                    <PluginSettingsSection
                      pluginName={key}
                      sourceRevision={snapshot?.revision}
                      displayTitle={i18n.t(activeEntry?.id === entry.id ? activeLeafTitle : entry.title)}
                      fieldNames={entry.fieldNames}
                      excludedFieldNames={entry.excludedFieldNames ?? []}
                      onDirtyChange={dirty => reportDirty(key, dirty)}
                      onSuccess={() => { if (isInboxCacheScopeActive(connectionScope)) void load().catch(() => {}) }}
                    />
                  ) : null}
                </section>
              )
            })}
          </div>
        </div>
      ) : null}
      {leaveConfirmation}
    </PageShell>
  )
}

export default function ConfigPage() {
  // Model management lives only in the AI section; old `?section=models` links land on it.
  const [searchParams] = useSearchParams()
  const models = legacySettingsModelsRedirect(searchParams)
  if (models) return <Navigate to={models} replace />
  return <EditableConfigPage />
}
