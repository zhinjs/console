import { useI18n } from '../i18n'
import { useState, useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useConfigSource } from '../hooks/useConfigSource'
import { PluginConfigForm } from '../components/PluginConfigForm'
import { parse as parseYaml } from 'yaml'
import {
  Settings, AlertCircle, ChevronRight, ArrowLeft, ArrowUpRight, SlidersHorizontal, Brain, Bot, Blocks,
  Globe, LayoutGrid, FileText, Shield, Database, Package, Search, KeyRound
} from 'lucide-react'
import { Card, CardContent } from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Alert, AlertDescription } from '../components/ui/alert'
import { Input } from '../components/ui/input'
import { Skeleton } from '../components/ui/skeleton'
import { PageHeader } from '../components/PageHeader'
import { readErrorSummary } from '../utils/read-error.mjs'
import { isDemoMode } from '../utils/demo-mode'
import { buildSettingsCatalog, resolveSettingsSelection, type SettingsEntry } from './settings-model.mjs'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { WelcomeFlowContext } from './WelcomeFlowContext'
import EnvManagePage from './env'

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

function EditableConfigPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) return <Card className="p-4" role="status">{i18n.t("连接身份已变化，请登录当前 Host 后重新读取配置。")}</Card>
  return <EditableConfigSession key={scope} connectionScope={scope} />
}

function EditableConfigSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const [searchParams] = useSearchParams()
  const pluginFromUrl = searchParams.get('plugin')?.trim() ?? ''
  const sectionFromUrl = searchParams.get('section')?.trim() ?? ''
  const { source, format, configKeys: pluginKeys, loading, loaded, error, load, snapshot } = useConfigSource()
  const resolveInitialSection = (plugin: string, section: string) => {
    if (plugin) return `plugin:${plugin}`
    if (section) return section
    return 'general'
  }
  const [activeSection, setActiveSection] = useState<string>(() =>
    resolveInitialSection(pluginFromUrl, sectionFromUrl),
  )
  const [visitedEntries, setVisitedEntries] = useState<Map<string, SettingsEntry>>(() => new Map())
  const [envVisited, setEnvVisited] = useState(() => activeSection === 'env')
  const [sectionFilter, setSectionFilter] = useState('')
  const isEnvSection = activeSection === 'env'
  const parsedConfig = useMemo(() => {
    try {
      return (format === 'json' ? JSON.parse(source) : parseYaml(source)) || {}
    } catch {
      return {}
    }
  }, [source, format])

  const catalog = useMemo(() => buildSettingsCatalog(parsedConfig, pluginKeys, snapshot?.configPaths), [parsedConfig, pluginKeys, snapshot?.configPaths])
  const selection = isEnvSection ? { group: 'general' as const, entry: undefined } : resolveSettingsSelection(activeSection, catalog)
  const activeEntry = selection.entry
  const activeGroup = catalog.find(group => group.id === selection.group) ?? catalog[0]
  const normalizedFilter = sectionFilter.trim().toLocaleLowerCase()
  const isSearching = normalizedFilter.length > 0
  const hasAnyCatalogEntries = catalog.some(group => group.entries.length > 0)
  const searchMatches = useMemo(() => {
    if (!normalizedFilter) return []
    return catalog.flatMap(group =>
      group.entries
        .filter(entry =>
          [group.title, entry.title, entry.description, entry.configKey].some(value =>
            i18n.t(value).toLocaleLowerCase().includes(normalizedFilter),
          ),
        )
        .map(entry => ({ entry, group })),
    )
  }, [catalog, normalizedFilter, i18n])
  const listEntries = activeGroup.entries
  const sections = [...new Set(listEntries.map(entry => entry.section ?? 'general'))]
  const ownerKeys = [...new Set(catalog.flatMap(group => group.entries.filter(entry => !entry.editor).map(entry => entry.configKey)))]
  const configuredAgents = parsedConfig && typeof parsedConfig === 'object' && !Array.isArray(parsedConfig)
    && (parsedConfig as Record<string, unknown>).ai && typeof (parsedConfig as Record<string, unknown>).ai === 'object'
    ? ((parsedConfig as Record<string, Record<string, unknown>>).ai.agents)
    : undefined
  const hasConfiguredAgents = Boolean(
    configuredAgents && typeof configuredAgents === 'object' && !Array.isArray(configuredAgents) && Object.keys(configuredAgents).length > 0
  )
  const showEmptyAgentsPreset = activeEntry?.id === 'ai:agents' && !hasConfiguredAgents
  useEffect(() => {
    if (isEnvSection) setEnvVisited(true)
  }, [isEnvSection])

  useEffect(() => {
    if (loaded && activeEntry && !activeEntry.editor && !(activeEntry.id === 'ai:agents' && !hasConfiguredAgents)) {
      setVisitedEntries(previous => previous.get(activeEntry.configKey)?.id === activeEntry.id
        ? previous : new Map(previous).set(activeEntry.configKey, activeEntry))
    }
  }, [loaded, activeEntry, hasConfiguredAgents])

  const previousUrlTarget = useRef(`${pluginFromUrl}|${sectionFromUrl}`)
  useEffect(() => {
    const nextUrlTarget = `${pluginFromUrl}|${sectionFromUrl}`
    if (previousUrlTarget.current === nextUrlTarget) return
    previousUrlTarget.current = nextUrlTarget
    setActiveSection(resolveInitialSection(pluginFromUrl, sectionFromUrl))
  }, [pluginFromUrl, sectionFromUrl])

  if (loading && !source) {
    return (
      <div className="space-y-4">
        <PageHeader title={i18n.t("设置")} description={i18n.t("加载配置中...")} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1260px] space-y-6">
      <PageHeader
        title={i18n.t("设置")}
        description={isEnvSection ? i18n.t("管理项目 .env 环境变量文件。") : !activeEntry ? i18n.t(activeGroup.description) : undefined}
        actions={
          !isEnvSection && !activeEntry && loaded && hasAnyCatalogEntries ? (
            <div className="console-settings-search relative w-full shrink-0 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                aria-label={i18n.t("搜索设置")}
                placeholder={i18n.t("搜索名称或用途…")}
                value={sectionFilter}
                onChange={event => setSectionFilter(event.target.value)}
                className="h-9 rounded-full border-white/85 bg-white/75 pl-9 pr-3.5 text-sm shadow-[0_4px_14px_rgba(15,23,42,0.05)] backdrop-blur-md transition-colors focus-visible:bg-white/95 dark:border-white/10 dark:bg-white/[0.06] dark:focus-visible:bg-white/10"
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
            <Button variant="outline" size="sm" onClick={() => void load().catch(() => {})}>{i18n.t("重试读取")}</Button>
          </AlertDescription>
        </Alert>
      )}

      {searchParams.get('useCase') === 'group-welcome' && pluginFromUrl && activeEntry?.configKey === pluginFromUrl && loaded
        ? <WelcomeFlowContext instanceKey={pluginFromUrl} kind="config" /> : null}

      {loaded ? <div className="console-settings-layout">
        <nav className="console-settings-nav" aria-label={i18n.t("设置分类")}>
          <div className="console-settings-nav-primary">
            {catalog.map(group => {
              const Icon = group.id === 'general' ? SlidersHorizontal : group.id === 'models' ? Brain : group.id === 'presets' ? Bot : Blocks
              const count = group.entries.length
              return <button key={group.id} type="button" className="console-settings-nav-item"
                aria-current={!isEnvSection && activeGroup.id === group.id ? 'page' : undefined}
                onClick={() => { setActiveSection(group.id); setSectionFilter('') }}>
                <Icon aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{i18n.t(group.title)}</span>
                {count > 0 ? <span className="console-settings-nav-count">{count}</span> : null}
              </button>
            })}
            <button
              key="env"
              type="button"
              className="console-settings-nav-item"
              aria-current={isEnvSection ? 'page' : undefined}
              onClick={() => { setActiveSection('env'); setSectionFilter('') }}
            >
              <KeyRound aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{i18n.t("环境变量")}</span>
            </button>
          </div>
        </nav>

        <div className="console-settings-content">
          {!isEnvSection && !activeEntry ? <section aria-labelledby="settings-category-title" className="console-settings-category">
            <h2 id="settings-category-title" className="sr-only">{i18n.t(activeGroup.title)}</h2>
            {isSearching ? (
              <>
                <p className="text-xs text-muted-foreground tabular-nums" role="status">
                  {i18n.t('全部分类中找到 {0} 项匹配', [searchMatches.length])}
                </p>
                {searchMatches.length > 0 ? (
                  <div className="console-settings-list">
                    {searchMatches.map(({ entry, group }, idx) => {
                      const EntryIcon = getSettingsEntryIcon(entry, group.id)
                      const tone = ['sky', 'indigo', 'violet', 'emerald', 'amber', 'cyan'][idx % 6]
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className="console-settings-entry"
                          onClick={() => setActiveSection(entry.id)}
                        >
                          <div className="console-settings-entry-head">
                            <span className={`console-settings-entry-icon is-${tone}`} aria-hidden="true">
                              <EntryIcon />
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center rounded-full border border-foreground/[0.08] bg-foreground/[0.03] px-2 py-0.5 text-[11px] font-medium text-muted-foreground dark:border-white/[0.08] dark:bg-white/[0.04]">
                                {i18n.t(group.title)}
                              </span>
                              <ChevronRight className="console-settings-entry-arrow" aria-hidden="true" />
                            </div>
                          </div>
                          <span className="console-settings-entry-copy">
                            <strong>{i18n.t(entry.title)}</strong>
                            <span>{i18n.t(entry.description)}</span>
                            {!entry.writable ? <small>{i18n.t("只读")}</small> : null}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="console-glass-card console-settings-empty" role="status">
                    <SlidersHorizontal aria-hidden="true" />
                    <h3>{i18n.t('没有匹配的设置')}</h3>
                    <p>{i18n.t('换一个名称或用途重新搜索。')}</p>
                    <Button variant="outline" size="sm" onClick={() => setSectionFilter('')}>
                      {i18n.t("清除搜索")}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <>
                {activeGroup.id === 'models' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/35 px-4 py-3 text-xs text-muted-foreground">
                    <span>{i18n.t("模型用途分配与个人会话模型已收口至 AI 中心，此处仅用于维护底层配置文件。")}</span>
                    <Button asChild variant="outline" size="sm" className="h-7 shrink-0 text-xs">
                      <Link to="/ai?tab=models">{i18n.t("打开 AI 中心")}<ArrowUpRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Link>
                    </Button>
                  </div>
                ) : activeGroup.id === 'plugins' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/35 px-4 py-3 text-xs text-muted-foreground">
                    <span>{i18n.t("插件安装、启停与状态检查请在插件中心操作，此处仅用于编辑各插件的配置项。")}</span>
                    <Button asChild variant="outline" size="sm" className="h-7 shrink-0 text-xs">
                      <Link to="/plugins">{i18n.t("打开插件中心")}<ArrowUpRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Link>
                    </Button>
                  </div>
                ) : null}
                {sections.map(section => <section className="console-settings-section" key={section}>
                  {section !== 'general' ? <h3>{i18n.t(section === 'builtin' ? '内置能力' : section === 'extensions' ? '已安装与自定义' : '未识别配置')}</h3> : null}
                  <div className="console-settings-list">
                    {listEntries.filter(entry => (entry.section ?? 'general') === section).map((entry, idx) => {
                      const EntryIcon = getSettingsEntryIcon(entry, activeGroup.id)
                      const tone = ['sky', 'indigo', 'violet', 'emerald', 'amber', 'cyan'][idx % 6]
                      return <button key={entry.id} type="button"
                        className="console-settings-entry" onClick={() => setActiveSection(entry.id)}>
                        <div className="console-settings-entry-head">
                          <span className={`console-settings-entry-icon is-${tone}`} aria-hidden="true"><EntryIcon /></span>
                          <ChevronRight className="console-settings-entry-arrow" aria-hidden="true" />
                        </div>
                        <span className="console-settings-entry-copy"><strong>{i18n.t(entry.title)}</strong><span>{i18n.t(entry.description)}</span>
                          {!entry.writable ? <small>{i18n.t("只读")}</small> : null}</span>
                      </button>
                    })}
                  </div>
                </section>)}
                {!listEntries.length ? <div className="console-glass-card console-settings-empty" role="status">
                  {activeGroup.id === 'presets' ? <Bot aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}
                  <h3>{i18n.t('当前分类暂无可配置项')}</h3>
                  <p>{i18n.t('当 Host 启用对应能力或安装相关插件后，配置项会自动显示在这里。')}</p>
                </div> : null}
              </>
            )}
          </section> : null}

          {showEmptyAgentsPreset ? <section aria-labelledby="settings-category-title" className="console-settings-category">
            <header className="console-settings-category-heading">
              <div><h2 id="settings-category-title">{i18n.t(activeGroup.title)}</h2><p>{i18n.t(activeGroup.description)}</p></div>
            </header>
            <div className="console-glass-card console-settings-empty" role="status">
              <Bot aria-hidden="true" />
              <h3>{i18n.t("当前分类暂无可配置项")}</h3>
              <p>{i18n.t("当前 Host 尚未定义可配置的 Agent 预设。可在项目配置或 agents 目录中添加后，再回到这里调整模型与权限。")}</p>
              <Button asChild variant="outline" size="sm"><Link to="/files">{i18n.t("打开文件管理")}</Link></Button>
            </div>
          </section> : null}

          {activeEntry && (activeGroup.id === 'general' || activeGroup.id === 'plugins' || activeEntry.editor === 'runtime-model-policy') ? <div className="console-settings-detail-heading">
            <Button type="button" variant="ghost" size="sm" onClick={() => { setActiveSection(activeGroup.id); setSectionFilter('') }}>
              <ArrowLeft aria-hidden="true" />{i18n.t("返回 {0}", [i18n.t(activeGroup.title)])}
            </Button>
          </div> : null}

          {envVisited ? (
            <section
              hidden={!isEnvSection}
              aria-label={i18n.t("环境变量")}
              className="min-w-0 w-full [&_header.console-page-header_h1]:text-lg [&_header.console-page-header_h1]:font-semibold"
            >
              <EnvManagePage />
            </section>
          ) : null}

          {!isEnvSection && activeEntry?.editor === 'runtime-model-policy' ? (
            <Card className="console-settings-empty" role="region" aria-label={i18n.t("运行时模型策略")}>
              <Brain aria-hidden="true" />
              <h3>{i18n.t("运行时模型策略已迁至 AI 中心")}</h3>
              <p>{i18n.t("请前往 AI 中心的「模型与用途」页面统一管理用途分配、备用模型与个人会话模型。")}</p>
              <Button asChild size="sm">
                <Link to="/ai?tab=models&view=policy">
                  {i18n.t("前往 AI 中心")}
                  <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </Card>
          ) : null}

          {ownerKeys.map(key => {
            // A configuration owner has exactly one form and CAS-bound draft. In
            // particular, switching AI views never creates independent ai drafts.
            const entry = !isEnvSection && activeEntry?.configKey === key && !activeEntry.editor && !showEmptyAgentsPreset ? activeEntry : visitedEntries.get(key)
            const visible = !isEnvSection && activeEntry?.configKey === key && !activeEntry.editor && !showEmptyAgentsPreset
            return <section key={key} hidden={!visible} className="console-settings-form console-settings-detail" aria-label={entry ? i18n.t(entry.title) : key}>
              {entry && !entry.writable ? <Card className="console-settings-empty">
                <Settings aria-hidden="true" /><h3>{i18n.t(entry.title)}</h3>
                <p>{i18n.t("此项暂不支持表单编辑。")}</p>
                <Button asChild variant="outline"><Link to="/files">{i18n.t("打开文件管理")}</Link></Button>
              </Card> : entry ? <PluginConfigForm pluginName={key} sourceRevision={snapshot?.revision}
                displayTitle={i18n.t(entry.title)}
                fieldNames={entry.fieldNames} excludedFieldNames={entry.excludedFieldNames ?? []}
                onSuccess={() => { if (isInboxCacheScopeActive(connectionScope)) void load().catch(() => {}) }} /> : null}
            </section>
          })}

        </div>
      </div> : null}
    </div>
  )
}

function DemoConfigPage() {
  const i18n = useI18n()
  return (
    <div className="space-y-4">
      <PageHeader title={i18n.t("设置")} />
      <Card>
        <CardContent className="flex min-h-56 flex-col items-center justify-center gap-3 text-center">
          <Settings className="h-8 w-8 text-muted-foreground" />
          <div>
            <h2 className="font-semibold">{i18n.t("演示模式")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{i18n.t("连接自己的 Host 后管理设置。")}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default function ConfigPage() {
  return isDemoMode() ? <DemoConfigPage /> : <EditableConfigPage />
}
