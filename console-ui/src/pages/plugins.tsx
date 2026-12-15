import { startVisiblePolling } from '../hooks/visible-polling.mjs'
import { useI18n } from '../i18n'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertCircle, ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Blocks, ChevronDown, ChevronRight, Clock, Package, Plug, Puzzle, RefreshCw, Search, SlidersHorizontal, Sparkles, Store, ToggleLeft,
} from 'lucide-react'
import { apiFetch } from '../utils/auth'
import { useConsoleAccess } from '../hooks/use-console-access'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { CONSOLE_PATHS, featureGlobalHref } from '../console-routes.mjs'
import {
  Alert, AlertDescription, Badge, Banner, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, InlineCode, Input, PageHeader, PageShell, Popover, PopoverContent, PopoverTrigger, Segmented, SelectField, Skeleton,
} from '@zhin.js/console-ui'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { PluginSettingsSection } from '../components/PluginSettingsSection'
import { SlideOverDrawer } from '../components/SlideOverDrawer'
import { StatusState } from '../components/StatusState'
import { UnderlineTabs } from '../components/UnderlineTabs'
import { useConfigSource } from '../hooks/useConfigSource'
import { useConsoleRead } from '../hooks/use-console-read'
import {
  applyInventorySort, INVENTORY_SORT_KEYS, groupInventory, inventoryCounts, matchesHealthFilter, pluginInventory, pluginsFirstReadPending, pluginIconType, pluginSource, pluginType, sortInventory, validatePluginList,
  type HealthFilter, type InventoryGroupBy, type InventoryPlugin, type InventoryRow, type InventorySortKey, type PluginHealth, type PluginSource, type PluginType,
} from './plugin-list-model.mjs'
import { managementLabel } from './plugin-management-model.mjs'
import { GATEWAY_RPC, readPackageList } from './ops/gateway-model.mjs'
import { gatewayRequest } from './ops/use-gateway'
import { app } from '../utils/console-client'
import { getPluginRoutesForOwner, type PluginPageLink } from '../utils/plugin-pages'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import './plugins.css'

const HEALTH_LABELS: Record<PluginHealth, string> = {
  healthy: '运行正常',
  pending: '需要处理',
  inactive: '未加载',
  undeclared: '已安装，待配置',
  unreported: '实例未报告',
}
const HEALTH_TONES: Record<PluginHealth, 'enabled' | 'warning' | 'disabled'> = {
  // 已安装，待配置 is not a fault: a neutral badge, not a column of warning color (console#125).
  healthy: 'enabled', pending: 'warning', inactive: 'disabled', undeclared: 'disabled', unreported: 'disabled',
}
const FILTERS: { key: HealthFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'healthy', label: '运行中' },
  { key: 'pending', label: '需处理' },
  { key: 'inactive', label: '未启用' },
]

const TYPE_LABELS: Record<PluginType, string> = { adapter: '适配器', ai: 'AI', feature: '功能插件' }
// One icon per plugin type (console#125); a row whose type cannot be told gets none.
const TYPE_ICONS: Record<PluginType, typeof Plug> = { adapter: Plug, ai: Sparkles, feature: Puzzle }
const SOURCE_LABELS: Record<PluginSource, string> = { official: '官方', npm: 'npm', local: '本地' }
const GROUPS: { key: InventoryGroupBy; label: string }[] = [
  { key: 'none', label: '不分组' },
  { key: 'type', label: '按类型' },
  { key: 'source', label: '按来源' },
]
const SORT_KEYS = INVENTORY_SORT_KEYS
const SORT_LABELS: Record<InventorySortKey, string> = { name: '名称', type: '类型', source: '来源', version: '版本', status: '状态' }

type PackagesState = { status: 'loading' | 'skipped' } | { status: 'ready'; value: ReturnType<typeof readPackageList> } | { status: 'failed'; error: unknown }

const EmbeddedMarketplacePage = lazy(() => import('./marketplace'))
const readRoutes = () => app.getRoutes()

function rowIdentity(row: InventoryRow): string {
  return row.kind === 'plugin' ? row.instanceKey : row.packageName
}

function isRowRunning(row: InventoryRow): boolean {
  const management = row.plugin?.management
  if (management) return management.status === 'enabled' && !management.disabled
  return row.plugin?.status === 'active'
}

export default function PluginsPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) return <PageShell className="console-plugins-page">
    <PageHeader title={i18n.t("插件")} />
    <StatusState kind="disconnected" description={i18n.t("请连接 Host 后读取功能。")} />
  </PageShell>
  return <PluginsPageSession key={scope} connectionScope={scope} />
}

function PluginsPageSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const access = useConsoleAccess()
  const canViewPackages = hasConsolePermission('feature.view', access)
  const canReadConfig = hasConsolePermission('ops.config.read', access)
  const routes = useSyncExternalStore(app.subscribe, readRoutes, readRoutes)

  const { data: plugins, loaded, loading, error, refresh } = useConsoleRead<InventoryPlugin[]>(async () => {
    const current = () => {
      if (!isInboxCacheScopeActive(connectionScope)) throw new Error(i18n.t("连接身份已变化，请重新读取。"))
    }
    current()
    const res = await apiFetch('/api/plugins')
    current()
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { code?: string; error?: string } | null
      throw Object.assign(new Error(res.status === 403 ? i18n.t("当前身份无权读取插件列表") : body?.error || i18n.t("插件读取失败（HTTP {0}）", [res.status])),
        { status: res.status, ...(body?.code ? { details: { serverCode: body.code } } : {}) })
    }
    const body = await res.json()
    current()
    return validatePluginList(body, i18n.locale) as InventoryPlugin[]
  }, [])

  // The gateway knows installed packages even while the instance is down (ADR 0054).
  const [packages, setPackages] = useState<PackagesState>(canViewPackages ? { status: 'loading' } : { status: 'skipped' })
  const loadPackages = useCallback(async () => {
    if (!canViewPackages) {
      if (isInboxCacheScopeActive(connectionScope)) setPackages({ status: 'skipped' })
      return
    }
    try {
      const value = readPackageList(await gatewayRequest(GATEWAY_RPC.PACKAGES_LIST, {}, i18n.t))
      if (isInboxCacheScopeActive(connectionScope)) setPackages({ status: 'ready', value })
    } catch (caught) {
      if (isInboxCacheScopeActive(connectionScope)) setPackages(previous => previous.status === 'ready' ? previous : { status: 'failed', error: caught })
    }
  }, [canViewPackages, connectionScope, i18n])

  const configSource = useConfigSource({ autoLoad: canReadConfig })

  const refreshCurrent = useCallback(async () => {
    if (!isInboxCacheScopeActive(connectionScope)) return
    await Promise.all([refresh().catch(() => {}), loadPackages()])
  }, [connectionScope, refresh, loadPackages])

  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const tabsObserver = useRef<ResizeObserver | null>(null)
  const tabsRef = useCallback((node: HTMLDivElement | null) => {
    tabsObserver.current?.disconnect()
    tabsObserver.current = null
    if (!node) return
    const syncOffset = () => node.parentElement?.style.setProperty('--zc-sticky-offset', `${node.offsetHeight}px`)
    syncOffset()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncOffset)
    observer.observe(node)
    tabsObserver.current = observer
  }, [])

  const updateParams = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams)
    change(next)
    setSearchParams(next, { replace: true })
  }

  const activeTab: 'installed' | 'marketplace' = searchParams.get('tab') === 'marketplace' ? 'marketplace' : 'installed'
  const setActiveTab = (nextTab: 'installed' | 'marketplace') => {
    setSelectedKey(null)
    updateParams(next => {
      if (nextTab === 'marketplace') next.set('tab', 'marketplace')
      else next.delete('tab')
    })
  }

  const search = searchParams.get('q') ?? ''
  const rawStatus = searchParams.get('status')
  const statusFilter: HealthFilter = rawStatus === 'healthy' || rawStatus === 'pending' || rawStatus === 'inactive' ? rawStatus : 'all'
  const rawSort = searchParams.get('sort')
  const sortKey: InventorySortKey = SORT_KEYS.includes(rawSort as InventorySortKey) ? rawSort as InventorySortKey : 'name'
  const sortDirection = searchParams.get('dir') === 'desc' ? 'desc' : 'asc'
  const rawGroup = searchParams.get('group')
  const groupBy: InventoryGroupBy = rawGroup === 'type' || rawGroup === 'source' ? rawGroup : 'none'

  const setSortTo = (key: InventorySortKey, direction: 'asc' | 'desc') => updateParams(next => { applyInventorySort(next, key, direction) })
  const setGroupBy = (value: InventoryGroupBy) => updateParams(next => { if (value === 'none') next.delete('group'); else next.set('group', value) })
  const setSearch = (value: string) => updateParams(next => {
    if (value) next.set('q', value)
    else next.delete('q')
  })
  const setStatusFilter = (value: HealthFilter) => updateParams(next => {
    if (value && value !== 'all') next.set('status', value)
    else next.delete('status')
  })
  const clearFilters = () => updateParams(next => {
    next.delete('q')
    next.delete('status')
  })
  const detailUrl = (name: string) => `/plugins/${encodeURIComponent(name)}${search ? `?q=${encodeURIComponent(search)}` : ''}`

  useEffect(() => { void loadPackages() }, [loadPackages])
  useEffect(() => startVisiblePolling(() => void refreshCurrent(), 10000), [refreshCurrent])

  const instanceDown = Boolean(error) && !loaded
  const rows = useMemo(
    () => pluginInventory(loaded ? plugins : null, packages.status === 'ready' ? packages.value : null),
    [loaded, plugins, packages],
  )
  const term = search.trim().toLowerCase()
  const filtered = useMemo(
    () => sortInventory(
      rows.filter(row => (
        (!term
          || row.name.toLowerCase().includes(term)
          || row.packageName.toLowerCase().includes(term)
          || row.instanceKey.toLowerCase().includes(term)
          || row.description.toLowerCase().includes(term))
        && matchesHealthFilter(row, statusFilter)
      )),
      sortKey,
      sortDirection,
    ),
    [rows, term, statusFilter, sortKey, sortDirection],
  )
  const groups = useMemo(() => groupInventory(filtered, groupBy), [filtered, groupBy])
  const counts = useMemo(() => inventoryCounts(rows), [rows])
  // Not until the instance list is in: the gateway's packages alone read as 「none running」 (#64 plugins-loading-looks-final).
  const waiting = pluginsFirstReadPending({ loaded, error })

  const activeConfigScope = canReadConfig && configSource.scope === connectionScope && isInboxCacheScopeActive(connectionScope)
  const selectedRow = useMemo(
    () => (selectedKey ? rows.find(row => row.key === selectedKey) ?? null : null),
    [rows, selectedKey],
  )
  const matchedConfigKey = useMemo(() => {
    if (!selectedRow || !activeConfigScope) return null
    const candidates = [selectedRow.instanceKey, selectedRow.name].filter((value): value is string => Boolean(value))
    return candidates.find(key => configSource.configKeys.includes(key)) ?? null
  }, [selectedRow, activeConfigScope, configSource.configKeys])
  const selectedPages = useMemo(() => {
    if (!selectedRow || selectedRow.kind !== 'plugin') return []
    return getPluginRoutesForOwner(rowIdentity(selectedRow), {
      packageName: selectedRow.packageName || selectedRow.plugin?.management?.packageName,
      routes,
    })
  }, [selectedRow, routes])

  if (!isInboxCacheScopeActive(connectionScope)) return null

  return (
    <PageShell className="console-plugins-page">
      <PageHeader
        title={i18n.t("插件")}
        description={i18n.t("已安装插件与状态，范围开关在功能矩阵设置。")}
        actions={<>
          {developerMode ? <Button variant="text" size="sm" asChild><Link to={CONSOLE_PATHS.introspection}><Blocks />{i18n.t("运行时能力")}</Link></Button> : null}
          <Button variant="secondary" size="sm" disabled={loading} aria-busy={loading || undefined} onClick={() => void refreshCurrent()}>
            <RefreshCw className={loading ? 'animate-spin' : ''} />{i18n.t("刷新")}
          </Button>
          {/* The page's one primary action (the Plugins design): install from the marketplace. */}
          {activeTab !== 'marketplace' ? (
            <Button variant="primary" size="sm" onClick={() => setActiveTab('marketplace')}>
              <Store />{i18n.t("安装插件")}
            </Button>
          ) : null}
        </>}
      />
      <UnderlineTabs
        rootRef={tabsRef}
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel={i18n.t("插件")}
        items={[
          { id: 'installed', label: i18n.t("已安装"), count: loaded ? rows.length : null, icon: <Package className="h-4 w-4" aria-hidden="true" /> },
          { id: 'marketplace', label: i18n.t("插件市场"), icon: <Store className="h-4 w-4" aria-hidden="true" /> },
        ]}
      />
      {activeTab === 'marketplace' ? (
        <Suspense fallback={<Skeleton className="h-64 rounded-[var(--console-radius-3)]" />}>
          <EmbeddedMarketplacePage embedded />
        </Suspense>
      ) : (
        <>
          {error && loaded ? <StatusState compact error={error} description={i18n.t("刷新失败，以下是上次读取的列表。")} onRetry={() => void refreshCurrent()} /> : null}
          {instanceDown ? (
            <StatusState compact error={error} description={rows.length
              ? i18n.t("实例暂未响应，以下为网关记录的已安装包。")
              : undefined} onRetry={() => void refreshCurrent()} />
          ) : null}

          {waiting ? (
            <StatusState kind="loading" placeholder={<div className="console-plugin-catalog-list console-glass-card p-3 space-y-2.5">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-16 rounded-[var(--console-radius-2)]" />)}
            </div>} />
          ) : <>
            {counts.pending > 0 && statusFilter !== 'pending' ? (
              <Banner tone="warn" icon={<Clock aria-hidden="true" />}
                action={<Button variant="white" size="sm" onClick={() => setStatusFilter('pending')}>{i18n.t("去处理")}</Button>}>
                {i18n.t("{0} 个插件需处理", [counts.pending])}
              </Banner>
            ) : null}

            <div className="console-plugin-catalog-toolbar is-sticky">
              <p className="sr-only">{i18n.t("共 {0} 个", [rows.length])}</p>
              {/* Streamlined toolbar: status pills + search + compact 「更多筛选」 popover for grouping & sorting. */}
              <Segmented role="radiogroup" aria-label={i18n.t("健康状态")} value={statusFilter} onValueChange={setStatusFilter} className="console-plugin-catalog-filters"
                options={FILTERS.map(option => ({ value: option.key, label: <span className="inline-flex items-center gap-1 whitespace-nowrap">{i18n.t(option.label)}<span className="console-plugin-filter-count">{counts[option.key]}</span></span> }))} />
              <div className="console-plugin-catalog-search">
                <Search aria-hidden="true" />
                <Input type="search" aria-label={i18n.t("搜索插件…")} placeholder={i18n.t("搜索插件…")} value={search}
                  onChange={e => setSearch(e.target.value)} className="pl-10" />
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="secondary" size="sm" className="console-plugin-more-filters-btn">
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{i18n.t("更多筛选")}</span>
                    {(groupBy !== 'none' || sortKey !== 'name' || sortDirection !== 'asc') ? (
                      <Badge variant="outline" size="sm">
                        {(groupBy !== 'none' ? 1 : 0) + (sortKey !== 'name' || sortDirection !== 'asc' ? 1 : 0)}
                      </Badge>
                    ) : null}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="console-plugin-more-filters-popover">
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">{i18n.t("分组方式")}</p>
                      <Segmented role="radiogroup" aria-label={i18n.t("分组方式")} value={groupBy} onValueChange={setGroupBy} className="console-plugin-catalog-groups"
                        options={GROUPS.map(option => ({ value: option.key, label: i18n.t(option.label) }))} />
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">{i18n.t("排序")}</p>
                      <div className="console-plugin-catalog-sort">
                        <SelectField
                          aria-label={i18n.t("排序字段")}
                          value={sortKey}
                          onValueChange={value => { if (SORT_KEYS.includes(value as InventorySortKey)) setSortTo(value as InventorySortKey, sortDirection) }}
                          options={SORT_KEYS.map(key => ({ value: key, label: i18n.t(SORT_LABELS[key]) }))}
                          className="console-plugin-sort-select"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setSortTo(sortKey, sortDirection === 'asc' ? 'desc' : 'asc')}
                        >
                          {sortDirection === 'asc' ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                          {sortDirection === 'asc' ? i18n.t("升序") : i18n.t("降序")}
                        </Button>
                      </div>
                    </div>
                    {(groupBy !== 'none' || sortKey !== 'name' || sortDirection !== 'asc') ? (
                      <div className="flex justify-end border-t border-[hsl(var(--console-line))] pt-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => updateParams(next => { next.delete('group'); applyInventorySort(next, 'name', 'asc') })}
                        >
                          {i18n.t("重置筛选")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            {filtered.length ? (
              <div className="console-plugin-catalog-groups-stack">
                {groups.map(group => (
                  <section key={group.key} className="console-plugin-group">
                    {groupBy !== 'none' ? (
                      <div className="console-plugin-group-header">
                        <h2 className="console-plugin-group-title">
                          {i18n.t(groupBy === 'type' ? TYPE_LABELS[group.key as PluginType] : SOURCE_LABELS[group.key as PluginSource])}
                        </h2>
                        <span className="console-plugin-group-count">{group.rows.length}</span>
                      </div>
                    ) : null}
                    <ul
                      className="console-plugin-catalog-list console-glass-card"
                      aria-label={groupBy !== 'none'
                        ? i18n.t(groupBy === 'type' ? TYPE_LABELS[group.key as PluginType] : SOURCE_LABELS[group.key as PluginSource])
                        : i18n.t("已安装的插件")}
                    >
                      {group.rows.map(row => {
                        const id = rowIdentity(row)
                        const configurable = row.kind === 'plugin' && activeConfigScope && (
                          configSource.configKeys.includes(row.instanceKey) || configSource.configKeys.includes(row.name)
                        )
                        const pluginPages = row.kind === 'plugin'
                          ? getPluginRoutesForOwner(id, {
                            packageName: row.packageName || row.plugin?.management?.packageName,
                            routes,
                          })
                          : []
                        return (
                          <CatalogItem
                            key={row.key}
                            row={row}
                            href={detailUrl(id)}
                            configurable={configurable}
                            pluginPages={pluginPages}
                            onQuickConfig={() => setSelectedKey(row.key)}
                          />
                        )
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            ) : rows.length ? (
              <StatusState kind="empty" title={i18n.t("没有匹配的插件")} description={i18n.t("试试其他名称，或清除筛选。")}
                actions={<Button variant="secondary" size="sm" onClick={clearFilters}>{i18n.t("清除筛选")}</Button>} />
            ) : !instanceDown ? (
              <StatusState kind="empty" title={i18n.t("还没有安装插件")} description={i18n.t("前往插件市场安装，由网关自动停启实例完成变更。")}
                actions={<Button size="sm" onClick={() => setActiveTab('marketplace')}><Store />{i18n.t("去插件市场")}</Button>} />
            ) : null}
          </>}
        </>
      )}

      <SlideOverDrawer
        open={selectedRow !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setSelectedKey(null)
        }}
        title={selectedRow?.name ?? ''}
        description={selectedRow?.description || i18n.t("暂无描述")}
        widthClassName="max-w-xl"
        footer={
          selectedRow ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSelectedKey(null)}>
                {i18n.t("关闭")}
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                {selectedRow.kind === 'plugin' ? (
                  <Button variant="secondary" size="sm" asChild>
                    <Link to={featureGlobalHref(selectedRow.instanceKey)}>
                      <ToggleLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      {i18n.t("功能配置")}
                    </Link>
                  </Button>
                ) : null}
                <Button variant="primary" size="sm" asChild>
                  <Link to={detailUrl(rowIdentity(selectedRow))}>
                    {i18n.t("打开完整详情页")}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {selectedRow ? (
          <div className="space-y-5">
            <section className="space-y-3 rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={selectedRow.health === 'healthy' ? 'outline' : HEALTH_TONES[selectedRow.health] === 'warning' ? 'warning' : 'secondary'}>
                    {selectedRow.plugin?.management
                      ? managementLabel(selectedRow.plugin.management, i18n.locale)
                      : i18n.t(HEALTH_LABELS[selectedRow.health])}
                  </Badge>
                  {selectedRow.kind === 'plugin' ? (
                    <span className="text-xs text-muted-foreground">
                      {isRowRunning(selectedRow) ? i18n.t("运行中") : i18n.t("已停用")}
                    </span>
                  ) : null}
                  {selectedRow.version ? (
                    <Badge variant="secondary">v{selectedRow.version}</Badge>
                  ) : null}
                </div>
                {selectedRow.instanceKey ? (
                  <InlineCode title={selectedRow.packageName || selectedRow.instanceKey}>
                    {selectedRow.instanceKey}
                  </InlineCode>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{i18n.t("类型")}：{i18n.t(TYPE_LABELS[pluginType(selectedRow)])}</span>
                <span>{i18n.t("来源")}：{i18n.t(SOURCE_LABELS[pluginSource(selectedRow)])}</span>
                {selectedRow.packageName && selectedRow.packageName !== selectedRow.instanceKey ? (
                  <span className="font-mono">{selectedRow.packageName}</span>
                ) : null}
              </div>

              {selectedPages.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {selectedPages.map(page => (
                    <Button key={page.path} variant="outline" size="sm" asChild className="console-plugin-open-page-btn">
                      <Link to={page.path}>
                        <span>{page.title}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  ))}
                </div>
              ) : null}

              {selectedRow.plugin?.management && !selectedRow.plugin.management.published ? (
                <p className="text-xs text-muted-foreground">
                  {i18n.t("配置尚未应用，请到详情页核对生效。")}
                </p>
              ) : null}

              {selectedRow.plugin?.managementError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>
                    {i18n.t("状态读取失败：{0}", [selectedRow.plugin.managementError])}
                  </AlertDescription>
                </Alert>
              ) : null}
            </section>

            <section className="space-y-2.5">
              {(!canReadConfig || !matchedConfigKey) ? (
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {i18n.t("插件配置")}
                  </h3>
                </div>
              ) : null}

              {!canReadConfig ? (
                <StatusState compact kind="forbidden" permissions={['ops.config.read']} />
              ) : matchedConfigKey ? (
                <PluginSettingsSection
                  embedded
                  displayTitle={i18n.t("插件配置")}
                  key={`${connectionScope}:${matchedConfigKey}`}
                  pluginName={matchedConfigKey}
                  sourceRevision={activeConfigScope ? configSource.revision || undefined : undefined}
                  onSuccess={() => {
                    void refreshCurrent()
                    void configSource.load().catch(() => {})
                  }}
                />
              ) : configSource.loading && !configSource.loaded ? (
                <div className="space-y-2 rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ) : selectedRow.kind === 'package' ? (
                <div className="rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-4 text-xs leading-5 text-muted-foreground">
                  {i18n.t("已安装但未启用，填写配置后自动重启生效（失败自动回滚）。")}
                </div>
              ) : (
                <div className="rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-4 text-xs leading-5 text-muted-foreground">
                  {i18n.t("暂无独立配置项，启停与依赖管理请打开详情页。")}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </SlideOverDrawer>
    </PageShell>
  )
}

function CatalogItem({ row, href, configurable, pluginPages, onQuickConfig }: {
  row: InventoryRow
  href: string
  configurable: boolean
  pluginPages: PluginPageLink[]
  onQuickConfig: () => void
}) {
  const i18n = useI18n()
  const management = row.plugin?.management
  const tone = HEALTH_TONES[row.health]
  const type = i18n.t(TYPE_LABELS[pluginType(row)])
  const iconType = pluginIconType(row), TypeIcon = iconType ? TYPE_ICONS[iconType] : null
  const source = i18n.t(SOURCE_LABELS[pluginSource(row)])
  const statusVariant = row.health === 'healthy' ? 'outline' : tone === 'warning' ? 'warning' : 'secondary'
  const statusText = management
    ? managementLabel(management, i18n.locale)
    : row.health === 'healthy'
      ? i18n.t("运行正常")
      : i18n.t(HEALTH_LABELS[row.health])

  return (
    <li className="console-plugin-catalog-item">
      <Link to={href} className="console-plugin-catalog-row">
        <span className="console-plugin-catalog-icon" aria-hidden="true">
          {TypeIcon ? <TypeIcon /> : null}
          <span className={`console-plugin-status-dot is-${tone}`} />
        </span>

        <span className="console-plugin-catalog-identity">
          <span className="console-plugin-catalog-title-row">
            <strong>{row.name}</strong>
            {row.packageName && row.packageName !== row.name ? (
              <code className="console-plugin-catalog-package">{row.packageName}</code>
            ) : null}
            {configurable ? (
              <span className="console-plugin-config-hint">
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                {i18n.t("可配置")}
              </span>
            ) : null}
          </span>
          <span className="console-plugin-catalog-desc" title={row.description || undefined}>
            {row.description || i18n.t("暂无描述")}
          </span>
          <span className="console-plugin-catalog-meta">
            <span>{type}</span>
            <span aria-hidden="true">·</span>
            <span>{source}</span>
            {row.version ? (
              <>
                <span aria-hidden="true">·</span>
                <code>v{row.version}</code>
              </>
            ) : null}
          </span>
        </span>

        <span className="console-plugin-catalog-state">
          <Badge variant={statusVariant}>{statusText}</Badge>
          {management && !management.published && management.status !== 'missing-config' ? (
            <small>{i18n.t("尚未确认应用")}</small>
          ) : null}
          {row.plugin?.managementError ? (
            <small className="text-destructive">{i18n.t("状态读取失败：{0}", [row.plugin.managementError])}</small>
          ) : null}
        </span>
      </Link>

      <div className="console-plugin-catalog-actions">
        {pluginPages.length === 1 ? (
          <Button
            variant="outline"
            size="sm"
            asChild
            className="console-plugin-open-page-btn"
          >
            <Link
              to={pluginPages[0].path}
              aria-label={i18n.t("打开 {0} 页面", [row.name])}
            >
              <span>{i18n.t("打开页面")}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        ) : pluginPages.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="console-plugin-open-page-btn"
                aria-label={i18n.t("打开 {0} 页面", [row.name])}
              >
                <span>{i18n.t("打开页面")}</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {pluginPages.map(page => (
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
          variant="secondary"
          size="sm"
          className="min-w-[5.75rem] justify-center"
          aria-label={configurable ? i18n.t("快速配置 {0}", [row.name]) : i18n.t("预览 {0}", [row.name])}
          onClick={onQuickConfig}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{configurable ? i18n.t("快速配置") : i18n.t("预览")}</span>
        </Button>
        <Link
          to={href}
          aria-label={i18n.t("查看 {0} 详情", [row.name])}
          className="console-plugin-catalog-chevron"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </li>
  )
}
