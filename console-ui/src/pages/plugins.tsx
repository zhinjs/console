import { useI18n } from '../i18n'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Package,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Store,
} from 'lucide-react'
import { apiFetch } from '../utils/auth'
import { Badge } from '../components/ui/badge'
import { Alert, AlertDescription } from '../components/ui/alert'
import { Skeleton } from '../components/ui/skeleton'
import { Button } from '../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import { Input } from '../components/ui/input'
import { SlideOverDrawer } from '../components/ui/drawer'
import { PageHeader } from '../components/PageHeader'
import { PageShell } from '../components/PageShell'
import { PluginConfigForm } from '../components/PluginConfigForm'
import { useConsoleRead } from '../hooks/use-console-read'
import { useConfigSource } from '../hooks/useConfigSource'
import { validatePluginList } from './plugin-list-model.mjs'
import { managementLabel, type PluginManagementState } from './plugin-management-model.mjs'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { getPluginRoutesForOwner } from '../utils/plugin-pages'
import MarketplacePage from './marketplace'
import './plugins.css'

interface Plugin {
  name: string
  status: 'active' | 'inactive'
  description: string
  instanceKey?: string
  packageName?: string
  management?: PluginManagementState
  managementError?: string
}

type PluginsTab = 'installed' | 'marketplace'
type InstalledStatusFilter = 'all' | 'running' | 'stopped'

function pluginIdentity(plugin: Plugin): string {
  return plugin.instanceKey ?? plugin.name
}

function isPluginRunning(plugin: Plugin): boolean {
  if (plugin.management) {
    return plugin.management.status === 'enabled' && !plugin.management.disabled
  }
  return plugin.status === 'active'
}

function managementBadgeVariant(plugin: Plugin): 'success' | 'warning' | 'secondary' {
  const status = plugin.management?.status
  if (status === 'enabled') return 'success'
  if (status === 'missing-config' || status === 'degraded') return 'warning'
  return 'secondary'
}

function statusDotClass(plugin: Plugin): string {
  const status = plugin.management?.status
  if (status === 'missing-config' || status === 'degraded') {
    return 'console-plugin-dot is-warning'
  }
  if (isPluginRunning(plugin)) {
    return 'console-plugin-dot is-running'
  }
  return 'console-plugin-dot'
}

export default function PluginsPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) {
    return (
      <PageShell className="console-plugins-page min-w-0 w-full">
        <PageHeader title={i18n.t('插件中心')} />
        <Alert>
          <AlertDescription>{i18n.t('请连接 Host 后读取功能。')}</AlertDescription>
        </Alert>
      </PageShell>
    )
  }
  return <PluginsPageSession key={scope} connectionScope={scope} />
}

function PluginsPageSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const { data: plugins, loaded, loading, error, refresh } = useConsoleRead<Plugin[]>(async () => {
    const current = () => {
      if (!isInboxCacheScopeActive(connectionScope)) {
        throw new Error(i18n.t('连接身份已变化，请重新读取。'))
      }
    }
    current()
    const res = await apiFetch('/api/plugins')
    current()
    if (!res.ok) {
      throw new Error(
        res.status === 403
          ? i18n.t('当前身份无权读取插件列表')
          : i18n.t('插件读取失败（HTTP {0}）', [res.status])
      )
    }
    const body = await res.json()
    current()
    return validatePluginList(body, i18n.locale) as Plugin[]
  }, [])

  const configSource = useConfigSource()

  const refreshCurrent = useCallback(async () => {
    if (isInboxCacheScopeActive(connectionScope)) {
      await refresh().catch(() => {})
    }
  }, [connectionScope, refresh])

  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const activeTab: PluginsTab =
    rawTab === 'marketplace' ? 'marketplace' : 'installed'

  const setActiveTab = (nextTab: PluginsTab) => {
    setSelectedKey(null)
    const next = new URLSearchParams(searchParams)
    if (nextTab === 'installed') {
      next.delete('tab')
    } else {
      next.set('tab', nextTab)
    }
    setSearchParams(next, { replace: true })
  }

  const search = searchParams.get('q') ?? ''
  const setSearch = (value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('q', value)
    else next.delete('q')
    setSearchParams(next, { replace: true })
  }

  const [statusFilter, setStatusFilter] = useState<InstalledStatusFilter>('all')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const detailUrl = (name: string) =>
    `/plugins/${encodeURIComponent(name)}${search ? `?q=${encodeURIComponent(search)}` : ''}`

  const statusCounts = useMemo(() => {
    let running = 0
    let stopped = 0
    for (const plugin of plugins) {
      if (isPluginRunning(plugin)) running += 1
      else stopped += 1
    }
    return {
      all: plugins.length,
      running,
      stopped,
    }
  }, [plugins])

  const filteredPlugins = useMemo(() => {
    const query = search.trim().toLowerCase()
    return plugins.filter((plugin) => {
      if (statusFilter === 'running' && !isPluginRunning(plugin)) return false
      if (statusFilter === 'stopped' && isPluginRunning(plugin)) return false
      if (!query) return true
      return (
        plugin.name.toLowerCase().includes(query) ||
        (plugin.instanceKey?.toLowerCase().includes(query) ?? false) ||
        (plugin.description?.toLowerCase().includes(query) ?? false)
      )
    })
  }, [plugins, search, statusFilter])

  const selectedPlugin = useMemo(() => {
    if (!selectedKey) return null
    return plugins.find((plugin) => pluginIdentity(plugin) === selectedKey) ?? null
  }, [plugins, selectedKey])

  const activeConfigScope =
    configSource.scope === connectionScope && isInboxCacheScopeActive(connectionScope)

  const matchedConfigKey = useMemo(() => {
    if (!selectedPlugin || !activeConfigScope) return null
    const candidates = [selectedPlugin.instanceKey, selectedPlugin.name].filter(
      (value): value is string => Boolean(value)
    )
    return candidates.find((key) => configSource.configKeys.includes(key)) ?? null
  }, [selectedPlugin, activeConfigScope, configSource.configKeys])

  useEffect(() => {
    const interval = setInterval(() => void refreshCurrent(), 10000)
    return () => clearInterval(interval)
  }, [refreshCurrent])

  if (!isInboxCacheScopeActive(connectionScope)) return null

  const mainTabs: ReadonlyArray<{
    id: PluginsTab
    label: string
    icon: typeof Package
    count?: number
  }> = [
    {
      id: 'installed',
      label: i18n.t('已安装插件'),
      icon: Package,
      count: loaded ? plugins.length : undefined,
    },
    {
      id: 'marketplace',
      label: i18n.t('功能商店'),
      icon: Store,
    },
  ]

  const statusFilterItems: ReadonlyArray<{
    id: InstalledStatusFilter
    label: string
    count: number
  }> = [
    { id: 'all', label: i18n.t('全部'), count: statusCounts.all },
    { id: 'running', label: i18n.t('运行中'), count: statusCounts.running },
    { id: 'stopped', label: i18n.t('已停用'), count: statusCounts.stopped },
  ]

  const hasFilters = Boolean(search.trim()) || statusFilter !== 'all'

  return (
    <PageShell className="console-plugins-page mx-auto min-w-0 w-full max-w-[1260px]">
      <PageHeader
        title={i18n.t('插件中心')}
        actions={
          activeTab === 'installed' ? (
            <Button
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void refreshCurrent()}
              className="console-glass-pill h-9 rounded-full px-3.5 text-xs font-medium text-foreground/85 hover:text-foreground"
            >
              <RefreshCw
                className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {i18n.t('刷新')}
            </Button>
          ) : undefined
        }
      />

      <div
        role="tablist"
        aria-label={i18n.t('插件中心视图')}
        className="console-plugins-tabs console-glass-pill"
      >
        {mainTabs.map((tab) => {
          const Icon = tab.icon
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`plugins-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`plugins-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={selected ? 'console-plugins-tab is-active' : 'console-plugins-tab'}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.count !== undefined ? (
                <span className="console-plugins-tab-count">{tab.count}</span>
              ) : null}
            </button>
          )
        })}
      </div>

      {activeTab === 'installed' ? (
        <div
          role="tabpanel"
          id="plugins-panel-installed"
          aria-labelledby="plugins-tab-installed"
          className="console-plugins-panel"
        >
          {loading && !loaded ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Skeleton className="h-9 w-56 rounded-full" />
                <Skeleton className="h-9 w-72 rounded-full" />
              </div>
              <div className="console-glass-card rounded-2xl p-2.5 space-y-2">
                {[...Array(6)].map((_, i) => (
                  <Skeleton key={i} className="h-16 rounded-xl" />
                ))}
              </div>
            </div>
          ) : error && !loaded ? (
            <div className="flex min-h-[36vh] flex-col items-center justify-center gap-3">
              <Alert variant="destructive" className="max-w-md">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  {i18n.t('加载失败: ')}
                  {error}
                </AlertDescription>
              </Alert>
              <Button variant="outline" size="sm" onClick={() => void refreshCurrent()}>
                {i18n.t('重试')}
              </Button>
            </div>
          ) : (
            <>
              {error ? (
                <Alert variant="warning">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="flex items-center justify-between gap-3">
                    <span>
                      {error}
                      {i18n.t('。以下是上次读取的列表。')}
                    </span>
                    <Button variant="outline" size="sm" onClick={() => void refreshCurrent()}>
                      {i18n.t('重试')}
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : null}

              {plugins.length > 0 || hasFilters ? (
                <div className="console-plugin-catalog-toolbar">
                  <div className="console-plugin-toolbar-left">
                    <div
                      role="group"
                      aria-label={i18n.t('按运行状态筛选插件')}
                      className="console-plugin-status-pills console-glass-pill"
                    >
                      {statusFilterItems.map((item) => {
                        const active = statusFilter === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setStatusFilter(item.id)}
                            className={
                              active
                                ? 'console-plugin-status-pill is-active'
                                : 'console-plugin-status-pill'
                            }
                          >
                            <span>{item.label}</span>
                            <span className="console-plugin-pill-count">{item.count}</span>
                          </button>
                        )
                      })}
                    </div>
                    <span className="console-plugin-subcount">
                      {plugins.length} {i18n.t(" 个子插件")}
                    </span>
                  </div>

                  <div className="console-plugin-catalog-search">
                    <Search aria-hidden="true" />
                    <Input
                      type="search"
                      aria-label={i18n.t('搜索插件…')}
                      placeholder={i18n.t('搜索插件…')}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                </div>
              ) : null}

              {filteredPlugins.length > 0 ? (
                <ul className="console-plugin-catalog-list console-glass-card">
                  {filteredPlugins.map((plugin, index) => {
                    const id = pluginIdentity(plugin)
                    const configurable =
                      activeConfigScope &&
                      (configSource.configKeys.includes(id) ||
                        configSource.configKeys.includes(plugin.name))
                    const pluginPages = getPluginRoutesForOwner(id, {
                      packageName: plugin.packageName ?? plugin.management?.packageName,
                    })
                    return (
                      <li key={`${id}-${index}`} className="console-plugin-catalog-item">
                        <Link
                          to={detailUrl(id)}
                          className="console-plugin-catalog-row"
                        >
                          <span className="console-plugin-catalog-icon" aria-hidden="true">
                            <Package />
                            <span className={statusDotClass(plugin)} />
                          </span>

                          <span className="console-plugin-catalog-identity">
                            <span className="console-plugin-catalog-title-row">
                              <strong>{plugin.name}</strong>
                              {configurable ? (
                                <span className="console-plugin-config-hint">
                                  <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                                  {i18n.t('可配置')}
                                </span>
                              ) : null}
                            </span>
                            <span className="console-plugin-catalog-desc">
                              {plugin.description || i18n.t('暂无描述')}
                            </span>
                          </span>

                          <span className="console-plugin-catalog-state">
                            <Badge variant={managementBadgeVariant(plugin)}>
                              {managementLabel(plugin.management, i18n.locale)}
                            </Badge>
                            {plugin.management && !plugin.management.published ? (
                              <small>{i18n.t('待核对应用')}</small>
                            ) : null}
                            {plugin.managementError ? (
                              <small className="text-destructive">
                                {i18n.t('状态读取失败：{0}', [plugin.managementError])}
                              </small>
                            ) : null}
                          </span>
                        </Link>

                        <div className="console-plugin-catalog-actions flex items-center gap-2 pr-3">
                          {pluginPages.length === 1 ? (
                            <Button
                              variant="outline"
                              size="sm"
                              asChild
                              className="h-8 rounded-lg border-primary/25 bg-primary/[0.06] px-2.5 text-xs font-medium text-primary hover:bg-primary/[0.12] dark:border-cyan-400/30 dark:bg-cyan-400/10 dark:text-cyan-300"
                            >
                              <Link
                                to={pluginPages[0].path}
                                aria-label={i18n.t('打开 {0} 页面', [plugin.name])}
                              >
                                <span>{i18n.t('打开页面')}</span>
                                <ArrowUpRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
                            </Button>
                          ) : pluginPages.length > 1 ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 rounded-lg border-primary/25 bg-primary/[0.06] px-2.5 text-xs font-medium text-primary hover:bg-primary/[0.12] dark:border-cyan-400/30 dark:bg-cyan-400/10 dark:text-cyan-300"
                                  aria-label={i18n.t('打开 {0} 页面', [plugin.name])}
                                >
                                  <span>{i18n.t('打开页面')}</span>
                                  <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {pluginPages.map((page) => (
                                  <DropdownMenuItem key={page.path} asChild>
                                    <Link to={page.path} className="cursor-pointer">
                                      <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                      <span>{page.title}</span>
                                    </Link>
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-lg px-2.5 text-xs font-medium"
                            aria-label={
                              configurable
                                ? i18n.t('快速配置 {0}', [plugin.name])
                                : i18n.t('预览 {0}', [plugin.name])
                            }
                            onClick={() => setSelectedKey(id)}
                          >
                            <SlidersHorizontal className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                            <span>{configurable ? i18n.t('快速配置') : i18n.t('预览')}</span>
                          </Button>
                          <Link
                            to={`/plugins/${encodeURIComponent(id)}`}
                            aria-label={i18n.t('查看 {0} 详情', [plugin.name])}
                            className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Link>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              ) : null}

              {plugins.length > 0 && filteredPlugins.length === 0 ? (
                <div className="console-plugin-catalog-empty console-glass-card" role="status">
                  <h2>{i18n.t('没有匹配的插件')}</h2>
                  <p>{i18n.t('试试其他名称，或清除筛选。')}</p>
                  {hasFilters ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearch('')
                        setStatusFilter('all')
                      }}
                      className="console-glass-pill rounded-full"
                    >
                      {i18n.t('清除筛选')}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {plugins.length === 0 ? (
                <div className="console-plugin-catalog-empty console-glass-card" role="status">
                  <Package aria-hidden="true" />
                  <h2>{i18n.t('暂无子插件')}</h2>
                  <p>{i18n.t('可以前往功能商店浏览并安装需要的插件。')}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab('marketplace')}
                    className="console-glass-pill rounded-full"
                  >
                    {i18n.t('前往功能商店')}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {activeTab === 'marketplace' ? (
        <div
          role="tabpanel"
          id="plugins-panel-marketplace"
          aria-labelledby="plugins-tab-marketplace"
          className="console-plugins-panel"
        >
          <div className="console-plugins-embedded min-w-0 w-full">
            <MarketplacePage />
          </div>
        </div>
      ) : null}

      <SlideOverDrawer
        open={selectedPlugin !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setSelectedKey(null)
        }}
        title={selectedPlugin?.name ?? ''}
        description={selectedPlugin?.description || i18n.t('暂无描述')}
        widthClassName="max-w-xl"
        footer={
          selectedPlugin ? (
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" onClick={() => setSelectedKey(null)}>
                {i18n.t('关闭')}
              </Button>
              <Button variant="default" size="sm" asChild>
                <Link to={detailUrl(pluginIdentity(selectedPlugin))}>
                  {i18n.t('打开完整详情页')}
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          ) : undefined
        }
      >
        {selectedPlugin ? (
          <div className="space-y-5">
            <section className="rounded-2xl border border-border/70 bg-muted/25 p-4 space-y-3 backdrop-blur-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant={managementBadgeVariant(selectedPlugin)}>
                    {managementLabel(selectedPlugin.management, i18n.locale)}
                  </Badge>
                  {selectedPlugin.management ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className={statusDotClass(selectedPlugin)} aria-hidden="true" />
                      {isPluginRunning(selectedPlugin) ? i18n.t('运行中') : i18n.t('已停用')}
                    </span>
                  ) : null}
                </div>
                {selectedPlugin.instanceKey ? (
                  <span className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {selectedPlugin.instanceKey}
                  </span>
                ) : null}
              </div>

              {selectedPlugin.management && !selectedPlugin.management.published ? (
                <p className="text-xs text-muted-foreground">
                  {i18n.t('当前配置变更尚未应用到运行代，可在完整详情页核对并应用。')}
                </p>
              ) : null}

              {selectedPlugin.managementError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>
                    {i18n.t('状态读取失败：{0}', [selectedPlugin.managementError])}
                  </AlertDescription>
                </Alert>
              ) : null}
            </section>

            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {i18n.t('插件配置')}
                </h3>
              </div>

              {matchedConfigKey ? (
                <PluginConfigForm
                  key={`${connectionScope}:${matchedConfigKey}`}
                  pluginName={matchedConfigKey}
                  sourceRevision={activeConfigScope ? configSource.revision || undefined : undefined}
                  onSuccess={() => {
                    void refreshCurrent()
                    void configSource.load().catch(() => {})
                  }}
                />
              ) : configSource.loading && !configSource.loaded ? (
                <div className="space-y-2 rounded-xl border border-border p-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-card/50 p-4 text-xs leading-5 text-muted-foreground">
                  {i18n.t('当前插件未在配置文件中声明独立配置块。如需启停、依赖检查或运行验证，请打开完整详情页。')}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </SlideOverDrawer>
    </PageShell>
  )
}
