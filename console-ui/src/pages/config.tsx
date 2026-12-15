import { useI18n } from '../i18n'
import { useState, useEffect, useMemo, useRef, useCallback, type ComponentType } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useConfigSource } from '../hooks/useConfigSource'
import { PluginSettingsSection } from '../components/PluginSettingsSection'
import { ConfigurationLiveStatus } from '../components/PluginConfigForm/ConfigurationLiveStatus'
import { configurationSupportsApply } from '../components/PluginConfigForm/config-live-status.mjs'
import { parse as parseYaml } from 'yaml'
import {
  Settings, AlertCircle, ChevronRight, ArrowLeft, ArrowUpRight, SlidersHorizontal, Bot, Blocks,
  Globe, LayoutGrid, FileText, Shield, Database, Brain, Package, Search, KeyRound
} from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  Input,
  ListItemButton,
  PageHeader,
  PageShell,
  Skeleton,
  Tile,
  type CategoryTone,
} from '@zhin.js/console-ui'
import { StatusState } from '../components/StatusState'
import { readErrorSummary } from '../utils/read-error.mjs'
import {
  buildSettingsCatalog, filterSettingsCatalog, resolveSettingsSelection, settingsLocationFromParams, settingsLocationParams,
  unresolvedSettingsLocation, type SettingsEntry,
} from './settings-model.mjs'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { legacySettingsModelsRedirect } from './inference/models-entry.mjs'
import { WelcomeFlowContext } from './WelcomeFlowContext'
import { useUnsavedChangesGuard } from '../utils/useUnsavedChangesGuard'
import { setOwnerDirty } from '../utils/unsaved-changes-guard.mjs'

/** `config:get-source` needs `ops.config.read` (`CONSOLE_RPC_PERMISSIONS`). */
const CONFIG_READ_PERMISSIONS = ['ops.config.read']

function getSettingsEntryIcon(entry: SettingsEntry, groupId: string) {
  const id = entry.id.toLowerCase()
  const key = entry.configKey.toLowerCase()
  if (key.includes('locale') || key.includes('lang') || key.includes('i18n') || id.includes('locale')) return Globe
  if (key.includes('menu') || id.includes('menu')) return LayoutGrid
  if (key.includes('log') || id.includes('log')) return FileText
  if (key.includes('http') || key.includes('network') || key.includes('access') || id.includes('http') || id.includes('responses')) return Shield
  if (key.includes('database') || key.includes('db') || id.includes('database')) return Database
  if (groupId === 'presets' || id.includes('agent') || key.includes('agent') || key === 'a2a' || key === 'assistant') return Bot
  if (groupId === 'models' || id.startsWith('ai:') || key === 'ai' || key.includes('model')) return Brain
  if (groupId === 'plugins' || key.includes('plugin') || entry.section === 'extensions') return Package
  return SlidersHorizontal
}

function getSettingsEntryTone(entry: SettingsEntry, groupId: string): Exclude<CategoryTone, 'neutral'> {
  const id = entry.id.toLowerCase()
  const key = entry.configKey.toLowerCase()
  if (key.includes('http') || key.includes('network') || key.includes('access') || id.includes('http') || id.includes('responses')) return 2
  if (key.includes('database') || key.includes('db') || id.includes('database')) return 2
  if (groupId === 'presets' || id.includes('agent') || key.includes('agent') || key === 'a2a' || key === 'assistant') return 4
  if (groupId === 'models' || id.startsWith('ai:') || key === 'ai' || key.includes('model')) return 5
  if (groupId === 'plugins' || key.includes('plugin') || entry.section === 'extensions') return 3
  return 1
}

function EditableConfigPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) return <Card className="p-4" role="status">{i18n.t("连接身份已变化，请登录当前 Host 后重新读取配置。")}</Card>
  return <EditableConfigSession key={scope} connectionScope={scope} />
}

function EditableConfigSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const pluginFromUrl = searchParams.get('plugin')?.trim() ?? ''
  const { source, format, configKeys: pluginKeys, loading, loaded, error, readDenied, load, snapshot, applyConfiguration, applyLoading, applyError, applyBlocked } = useConfigSource()
  const [visitedEntries, setVisitedEntries] = useState<Map<string, SettingsEntry>>(() => new Map())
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

  const catalog = useMemo(() => buildSettingsCatalog(parsedConfig, pluginKeys, snapshot?.configPaths), [parsedConfig, pluginKeys, snapshot?.configPaths])
  // The URL is the only record of where the user is, so refresh, shared links and links from
  // other pages (`?plugin=<instance>`) all land on the same place. Writes replace the current
  // history entry: Back leaves the settings page instead of stepping through every category,
  // and the page itself stays mounted so hidden forms keep their drafts.
  const settingsLocation = settingsLocationFromParams(searchParams, parsedConfig)
  const activeSection = settingsLocation.selection
  const isEnvSection = activeSection === 'env'
  const [envVisited, setEnvVisited] = useState(() => isEnvSection)
  const [EnvPage, setEnvPage] = useState<ComponentType | null>(null)
  const showLocation = useCallback((selection: string, query = '') => {
    setFilterText(query)
    writtenQuery.current = query.trim() ? query : ''
    setSearchParams(current => settingsLocationParams(current, selection, query), { replace: true })
  }, [setSearchParams])
  const setActiveSection = (selection: string) => showLocation(selection)
  const setSectionFilter = (query: string) => showLocation(isEnvSection ? 'general' : activeGroup.id, query)
  const selection = isEnvSection ? { group: 'general' as const, entry: undefined } : resolveSettingsSelection(activeSection, catalog)
  const unresolved = loaded && !isEnvSection ? unresolvedSettingsLocation(settingsLocation, catalog, parsedConfig) : null
  const activeEntry = selection.entry
  const activeGroup = catalog.find(group => group.id === selection.group) ?? catalog[0]
  const normalizedFilter = sectionFilter.trim().toLocaleLowerCase()
  const hasAnyCatalogEntries = catalog.some(group => group.entries.length > 0)
  // Search covers every group; results are listed under the group they belong to.
  const searchResults = normalizedFilter
    ? filterSettingsCatalog(catalog, sectionFilter, message => i18n.t(message)).filter(group => group.entries.length) : []
  const searchMatches = useMemo(() => searchResults.flatMap(group => group.entries.map(entry => ({ entry, group }))), [searchResults])
  const listEntries = activeGroup.entries
  const sections = [...new Set(listEntries.map(entry => entry.section ?? 'general'))]
  const ownerKeys = [...new Set(catalog.flatMap(group => group.entries.map(entry => entry.configKey)))]
  const configuredAgents = parsedConfig && typeof parsedConfig === 'object' && !Array.isArray(parsedConfig)
    && (parsedConfig as Record<string, unknown>).ai && typeof (parsedConfig as Record<string, unknown>).ai === 'object'
    ? ((parsedConfig as Record<string, Record<string, unknown>>).ai.agents)
    : undefined
  const hasConfiguredAgents = Boolean(
    configuredAgents && typeof configuredAgents === 'object' && !Array.isArray(configuredAgents) && Object.keys(configuredAgents).length > 0
  )
  const showEmptyAgentsPreset = !isEnvSection && activeEntry?.id === 'ai:agents' && !hasConfiguredAgents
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

  // Query-only navigation keeps the scroll position; bring an opened entry into view when the
  // list that led to it was scrolled past the top of the settings content.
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

  return (
    <PageShell>
      <PageHeader
        title={i18n.t("设置")}
        description={isEnvSection ? i18n.t("环境变量") : normalizedFilter ? i18n.t("搜索结果") : !activeEntry ? i18n.t(activeGroup.description) : undefined}
        actions={
          !isEnvSection && loaded && hasAnyCatalogEntries ? (
            <div className="console-settings-search relative w-full shrink-0 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                aria-label={i18n.t("搜索设置")}
                placeholder={i18n.t("搜索名称或用途…")}
                value={sectionFilter}
                onChange={event => setSectionFilter(event.target.value)}
                className="h-9 pl-9 pr-3.5 text-sm"
              />
            </div>
          ) : undefined
        }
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

      {loaded ? <div className="console-settings-layout">
        <aside className="console-settings-nav">
          <nav className="console-settings-nav-primary" aria-label={i18n.t("设置分类")}>
            {catalog.map(group => {
              const Icon = group.id === 'general' ? SlidersHorizontal : group.id === 'presets' ? Bot : Blocks
              const count = group.entries.length
              return <ListItemButton key={group.id} type="button" className="console-settings-nav-item"
                aria-current={!isEnvSection && activeGroup.id === group.id ? 'page' : undefined}
                onClick={() => showLocation(group.id)}>
                <Icon aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{i18n.t(group.title)}</span>
                {count > 0 ? <span className="console-settings-nav-count">{count}</span> : null}
                {group.entries.some(entry => dirtyOwners.has(entry.configKey)) ? <small className="console-dirty-pill">{i18n.t("未保存")}</small> : null}
              </ListItemButton>
            })}
          </nav>
          <ListItemButton
            key="env"
            type="button"
            className="console-settings-nav-item console-settings-env-entry"
            aria-current={isEnvSection ? 'page' : undefined}
            onClick={() => showLocation('env')}
          >
            <KeyRound aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{i18n.t("环境变量")}</span>
          </ListItemButton>
        </aside>

        <div className="console-settings-content" ref={contentRef}>
          {unresolved ? <Alert role="status">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="space-y-2">
              <p>{unresolved.kind === 'plugin-without-settings'
                ? i18n.t("插件「{0}」没有可在此编辑的配置项，已显示{1}。", [unresolved.value, i18n.t(activeGroup.title)])
                : unresolved.kind === 'unknown-plugin'
                  ? i18n.t("当前 Host 没有名为「{0}」的插件配置，已显示{1}。", [unresolved.value, i18n.t(activeGroup.title)])
                  : i18n.t("链接中的设置位置「{0}」不存在，已显示{1}。", [unresolved.value, i18n.t(activeGroup.title)])}</p>
              {unresolved.kind !== 'unknown-section' ? <Button asChild variant="secondary" size="sm">
                <Link to={`/plugins/${encodeURIComponent(unresolved.value)}`}>{i18n.t("查看插件详情")}</Link>
              </Button> : null}
            </AlertDescription>
          </Alert> : null}
          {!isEnvSection && !activeEntry ? <ConfigurationLiveStatus result={snapshot} revision={snapshot?.revision}
            onRefresh={() => void load().catch(() => {})}
            onApply={configurationSupportsApply(snapshot) ? () => void applyConfiguration() : undefined}
            disabled={loading || applyBlocked} applying={applyLoading} actionError={applyError} /> : null}
          {!isEnvSection && !activeEntry ? <section aria-labelledby="settings-category-title" className="console-settings-category">
            <h2 id="settings-category-title" className="sr-only">{normalizedFilter ? i18n.t("搜索结果") : i18n.t(activeGroup.title)}</h2>
            {normalizedFilter ? (
              <>
                <p className="text-xs text-muted-foreground tabular-nums" role="status">
                  {i18n.t("在所有分类中找到 {0} 项。", [searchMatches.length])}
                </p>
                {searchResults.map(group => <section className="console-settings-section" key={group.id}
                  aria-label={i18n.t("{0}中的搜索结果", [i18n.t(group.title)])}>
                  <h3>{i18n.t(group.title)}</h3>
                  <div className="console-settings-list">
                    {group.entries.map((entry) => {
                      const EntryIcon = getSettingsEntryIcon(entry, group.id)
                      const tone = getSettingsEntryTone(entry, group.id)
                      return <ListItemButton key={entry.id} type="button"
                        className="console-settings-entry" onClick={() => setActiveSection(entry.id)}>
                        <div className="console-settings-entry-head">
                          <Tile tone={tone} size="md"><EntryIcon className="h-[18px] w-[18px]" /></Tile>
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center rounded-full border border-foreground/[0.08] bg-foreground/[0.03] px-2 py-0.5 text-[11px] font-medium text-muted-foreground dark:border-white/[0.08] dark:bg-white/[0.04]">
                              {i18n.t(group.title)}
                            </span>
                            <ChevronRight className="console-settings-entry-arrow" aria-hidden="true" />
                          </div>
                        </div>
                        <span className="console-settings-entry-copy"><strong>{i18n.t(entry.title)}</strong><span>{i18n.t(entry.description)}</span>
                          <small>{entry.section === 'general' ? i18n.t(group.title) : i18n.t("{0} · {1}", [i18n.t(group.title), i18n.t(entry.sectionTitle)])}</small>
                          {!entry.writable ? <small>{i18n.t("只读")}</small> : null}
                          {dirtyOwners.has(entry.configKey) ? <small className="console-dirty-pill">{i18n.t("未保存")}</small> : null}</span>
                      </ListItemButton>
                    })}
                  </div>
                </section>)}
              </>
            ) : (
              <>
                {activeGroup.id === 'plugins' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/35 px-4 py-3 text-xs text-muted-foreground">
                    <span>{i18n.t("已安装插件与状态，范围开关在功能矩阵设置。")}</span>
                    <Button asChild variant="outline" size="sm" className="h-7 shrink-0 text-xs">
                      <Link to="/plugins">{i18n.t("打开{0}", [i18n.t("插件")])}<ArrowUpRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Link>
                    </Button>
                  </div>
                ) : null}
                {sections.map(section => <section className="console-settings-section" key={section}>
                  {section !== 'general' ? <h3>{i18n.t(section === 'builtin' ? '内置能力' : section === 'extensions' ? '已安装与自定义' : '未识别配置')}</h3> : null}
                  <div className="console-settings-list">
                    {listEntries.filter(entry => (entry.section ?? 'general') === section).map((entry) => {
                      const EntryIcon = getSettingsEntryIcon(entry, activeGroup.id)
                      const tone = getSettingsEntryTone(entry, activeGroup.id)
                      return <ListItemButton key={entry.id} type="button"
                        className="console-settings-entry" onClick={() => setActiveSection(entry.id)}>
                        <div className="console-settings-entry-head">
                          <Tile tone={tone} size="md"><EntryIcon className="h-[18px] w-[18px]" /></Tile>
                          <ChevronRight className="console-settings-entry-arrow" aria-hidden="true" />
                        </div>
                        <span className="console-settings-entry-copy"><strong>{i18n.t(entry.title)}</strong><span>{i18n.t(entry.description)}</span>
                          {!entry.writable ? <small>{i18n.t("只读")}</small> : null}
                          {dirtyOwners.has(entry.configKey) ? <small className="console-dirty-pill">{i18n.t("未保存")}</small> : null}</span>
                      </ListItemButton>
                    })}
                  </div>
                </section>)}
              </>
            )}
            {(normalizedFilter ? !searchMatches.length : !listEntries.length) ? <div className="console-settings-empty" role="status">
              <Settings aria-hidden="true" /><h3>{i18n.t(normalizedFilter ? '没有匹配的设置' : '当前没有可配置项目')}</h3>
              {normalizedFilter ? <p>{i18n.t("换一个名称或用途重新搜索。")}</p> : null}
              {normalizedFilter ? <Button variant="secondary" onClick={() => setSectionFilter('')}>{i18n.t("清除搜索")}</Button> : null}
            </div> : null}
          </section> : null}

          {showEmptyAgentsPreset ? <section aria-labelledby="settings-category-title" className="console-settings-category">
            <h2 id="settings-category-title" className="sr-only">{i18n.t(activeGroup.title)}</h2>
            <div className="console-settings-empty" role="status">
              <Bot aria-hidden="true" />
              <h3>{i18n.t("当前没有可配置项目")}</h3>
              <p>{i18n.t("配置字段定义不可用，请在文件管理中查看配置。")}</p>
              <Button asChild variant="outline" size="sm"><Link to="/ops/files">{i18n.t("打开文件管理")}</Link></Button>
            </div>
          </section> : null}

          {!isEnvSection && activeEntry && (activeGroup.id === 'general' || activeGroup.id === 'plugins') ? <div className="console-settings-detail-heading">
            <Button type="button" variant="ghost" size="sm" onClick={() => setActiveSection(activeGroup.id)}>
              <ArrowLeft aria-hidden="true" />{i18n.t("返回 {0}", [i18n.t(activeGroup.title)])}
            </Button>
          </div> : null}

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
            return <section key={key} hidden={!visible} className="console-settings-form console-settings-detail" aria-label={entry ? i18n.t(entry.title) : key}>
              {entry && !entry.writable ? <Card className="console-settings-empty">
                <Settings aria-hidden="true" /><h3>{i18n.t(entry.title)}</h3>
                <p>{i18n.t("此项暂不支持表单编辑。")}</p>
                <Button asChild variant="secondary"><Link to="/ops/files">{i18n.t("打开文件管理")}</Link></Button>
              </Card> : entry ? <PluginSettingsSection pluginName={key} sourceRevision={snapshot?.revision}
                displayTitle={i18n.t(entry.title)}
                fieldNames={entry.fieldNames} excludedFieldNames={entry.excludedFieldNames ?? []}
                onDirtyChange={dirty => reportDirty(key, dirty)}
                onSuccess={() => { if (isInboxCacheScopeActive(connectionScope)) void load().catch(() => {}) }} /> : null}
            </section>
          })}

        </div>
      </div> : null}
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
