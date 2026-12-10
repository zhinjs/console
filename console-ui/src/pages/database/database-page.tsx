import { useI18n } from '../../i18n'
import { useState, useMemo, useEffect, useRef, useCallback, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { useDatabaseConsole } from './use-database-console'
import { readErrorSummary } from '../../utils/read-error.mjs'
import type { DatabaseType, TableInfo } from '@zhin.js/client'
import { Database as DatabaseIcon, Table2, Trash2, RefreshCw, Key, Search, X, Plus } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { ErrorAlert } from '../../components/error-alert'
import { EmptyState } from '../../components/empty-state'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'
import { ScrollArea } from '../../components/ui/scroll-area'
import { PageHeader } from '../../components/PageHeader'
import { ConfirmDialog } from '../../components/confirm-dialog'
import { DB_TYPE_LABELS, DIALECT_LABELS } from './constants'
import { RelatedTableView, type DatabaseViewHandle, type DatabaseViewStatus } from './related-table-view'
import { DocumentCollectionView } from './document-collection-view'
import { KvBucketView } from './kv-bucket-view'
import { SchemaTableView } from './schema-table-view'
import { isDemoMode } from '../../utils/demo-mode'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'

type StudioTab = 'data' | 'schema'

export default function DatabasePage() {
  const i18n = useI18n()
  const readOnly = isDemoMode()
  const scope = useInboxCacheScope()
  const {
    info, tables, loaded, loading, error,
    loadInfo, loadTables, dropTable,
    select, insert, update, remove,
    kvGet, kvSet, kvDelete, kvEntries,
  } = useDatabaseConsole()

  const [selectedTable, setSelectedTable] = useState<string | null>(null)
  const [tableSearch, setTableSearch] = useState('')
  const [activeTab, setActiveTab] = useState<StudioTab>('data')
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ name: string; label: string } | null>(null)
  const [studioStatus, setStudioStatus] = useState<DatabaseViewStatus>({ loading: false, busy: false, hasError: false })
  const studioRef = useRef<DatabaseViewHandle>(null)
  const userClearedRef = useRef(false)
  const prevScopeRef = useRef(scope)

  useEffect(() => {
    if (prevScopeRef.current !== scope) {
      prevScopeRef.current = scope
      setSelectedTable(null)
      setTableSearch('')
      setActiveTab('data')
      setStudioStatus({ loading: false, busy: false, hasError: false })
      userClearedRef.current = false
    }
  }, [scope])

  // Auto-select the first table on initial load (unless explicitly cleared)
  useEffect(() => {
    if (!tables.length) {
      if (loaded && selectedTable !== null) setSelectedTable(null)
      return
    }
    if (!selectedTable && !userClearedRef.current) {
      setSelectedTable(tables[0].name)
      return
    }
    if (selectedTable && loaded && !tables.some((t: TableInfo) => t.name === selectedTable)) {
      setSelectedTable(tables[0].name)
    }
  }, [tables, loaded, selectedTable])

  const selectedTableInfo = useMemo(
    () => tables.find((t: TableInfo) => t.name === selectedTable),
    [tables, selectedTable],
  )
  const dbType: DatabaseType = info?.type ?? 'related'
  const objectLabel = dbType === 'related' ? i18n.t("表") : dbType === 'document' ? i18n.t("集合") : i18n.t("桶")
  const railTitle = dbType === 'related' ? i18n.t("数据表") : dbType === 'document' ? i18n.t("集合") : i18n.t("桶")
  const searchPlaceholder = dbType === 'related'
    ? i18n.t("搜索数据表…")
    : dbType === 'document'
      ? i18n.t("搜索集合…")
      : i18n.t("搜索桶…")

  const filteredTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase()
    if (!q) return tables
    return tables.filter((t: TableInfo) => t.name.toLowerCase().includes(q))
  }, [tables, tableSearch])

  const selectedColumnCount = selectedTableInfo?.columns ? Object.keys(selectedTableInfo.columns).length : 0
  const showSchemaTab = dbType === 'related'

  useEffect(() => {
    if (!showSchemaTab && activeTab !== 'data') {
      setActiveTab('data')
    }
  }, [showSchemaTab, activeTab])

  useEffect(() => {
    if (!mobileDrawerOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileDrawerOpen])

  const handleSelectTable = useCallback((name: string) => {
    userClearedRef.current = false
    setSelectedTable(name)
    setMobileDrawerOpen(false)
    setStudioStatus({ loading: false, busy: false, hasError: false })
  }, [])

  const handleStatusChange = useCallback((status: DatabaseViewStatus) => {
    setStudioStatus(prev => (
      prev.loading === status.loading && prev.busy === status.busy && prev.hasError === status.hasError
        ? prev
        : status
    ))
  }, [])

  const addButtonLabel = dbType === 'document'
    ? i18n.t("添加文档")
    : dbType === 'keyvalue'
      ? i18n.t("添加键值")
      : i18n.t("新增记录")

  const handleStudioRefresh = () => {
    if (showSchemaTab && activeTab === 'schema') {
      loadTables().catch(() => {})
      return
    }
    studioRef.current?.refresh()
  }

  const renderTableRailBody = (inDrawer: boolean) => (
    <>
      <div className="px-3.5 pt-3 pb-2.5 border-b border-border/50 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-muted-foreground tracking-wide">
              {railTitle}
            </span>
            {loaded ? (
              <span className="inline-flex items-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                {tableSearch.trim() ? `${filteredTables.length} / ${tables.length}` : tables.length}
              </span>
            ) : null}
          </div>
          {inDrawer ? (
            <button
              type="button"
              aria-label={i18n.t("关闭")}
              onClick={() => setMobileDrawerOpen(false)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border/60 bg-white/70 dark:bg-white/[0.08] text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground/70" aria-hidden="true" />
          <input
            type="text"
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-8 rounded-full border border-border/60 bg-white/70 dark:bg-slate-900/60 backdrop-blur-md pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors"
          />
          {tableSearch ? (
            <button
              type="button"
              aria-label={i18n.t("清除搜索")}
              onClick={() => setTableSearch('')}
              className="absolute right-2 inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0 [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!min-w-0">
        <div className="p-2 space-y-0.5">
          {loading && !tables.length ? (
            <div className="space-y-2 p-1.5">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-8 w-full rounded-xl" />)}
            </div>
          ) : !tables.length && (!loaded || error) ? (
            <EmptyState compact title={error ? i18n.t("数据库对象尚未读取成功") : i18n.t("等待读取数据库对象")} />
          ) : !tables.length ? (
            <EmptyState compact title={i18n.t("暂无数据")} />
          ) : !filteredTables.length ? (
            <EmptyState compact title={i18n.t("未找到匹配的{0}", [objectLabel])} />
          ) : filteredTables.map((t: TableInfo) => {
            const isSelected = selectedTable === t.name
            const colCount = t.columns ? Object.keys(t.columns).length : null
            return (
              <div
                key={t.name}
                role="button"
                tabIndex={0}
                aria-current={isSelected ? 'true' : undefined}
                className={`
                  group w-full flex items-center justify-between gap-2 min-w-0 px-2.5 py-2 text-sm text-left
                  transition-colors rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
                  ${isSelected
                    ? 'bg-primary/12 text-primary font-medium ring-1 ring-inset ring-primary/15'
                    : 'text-foreground/85 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'}
                `}
                onClick={() => handleSelectTable(t.name)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleSelectTable(t.name)
                  }
                }}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {dbType === 'keyvalue' ? (
                    <Key className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                  ) : (
                    <Table2 className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                  )}
                  <span className="truncate text-[13px]">{t.name}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {colCount !== null && (
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                        isSelected
                          ? 'bg-primary/15 text-primary'
                          : 'bg-black/[0.05] dark:bg-white/[0.08] text-muted-foreground'
                      }`}
                    >
                      {i18n.t("{0} 列", [colCount])}
                    </span>
                  )}
                  {!readOnly && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={i18n.t("删除{0} {1}", [objectLabel, t.name])}
                      className="h-5 w-5 p-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-destructive shrink-0"
                      onClick={(e: MouseEvent) => {
                        e.stopPropagation()
                        setDeleteTarget({ name: t.name, label: objectLabel })
                      }}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </ScrollArea>
    </>
  )

  return (
    <>
    <div className="mx-auto w-full max-w-[1400px] space-y-4 pb-20 lg:pb-4">
      <PageHeader
        title={i18n.t("数据库")}
        description={readOnly ? i18n.t("浏览 {0} 中的数据（Demo 只读）。", [i18n.t(DB_TYPE_LABELS[dbType])]) : i18n.t("浏览和管理 {0} 中的数据；左栏选择对象，右侧查看与编辑。", [i18n.t(DB_TYPE_LABELS[dbType])])}
        actions={
          <div className="flex items-center gap-2">
            {info && (
              <Badge variant="secondary" className="font-normal hidden sm:inline-flex">
                {DIALECT_LABELS[info.dialect] || info.dialect} · {i18n.t(DB_TYPE_LABELS[info.type])}
              </Badge>
            )}
            <Button variant="outline" size="sm" onClick={() => { loadInfo().catch(() => {}); loadTables().catch(() => {}) }} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />{i18n.t("刷新")}</Button>
          </div>
        }
      />

      {error && (
        <div><ErrorAlert error={readErrorSummary(error, i18n.t("数据库信息"), i18n.locale)} onRetry={() => { void loadInfo().catch(() => {}); void loadTables().catch(() => {}) }} /><details className="text-xs"><summary>{i18n.t("技术详情")}</summary><p>{error}</p></details></div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)] lg:h-[calc(100dvh-11.5rem)] lg:min-h-[540px]">
        <aside className="hidden lg:flex console-glass-card rounded-2xl overflow-hidden flex-col min-w-0 h-full">
          {renderTableRailBody(false)}
        </aside>

        <section className="console-glass-card rounded-2xl overflow-hidden flex flex-col min-w-0 min-h-[calc(100dvh-14rem)] lg:min-h-0 lg:h-full">
          {selectedTable ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2.5 border-b border-border/50 bg-white/45 dark:bg-slate-900/45 backdrop-blur-md min-w-0 shrink-0">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {dbType === 'keyvalue' ? (
                    <Key className="w-4 h-4 text-primary shrink-0" />
                  ) : (
                    <Table2 className="w-4 h-4 text-primary shrink-0" />
                  )}
                  <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate min-w-0">{selectedTable}</h2>
                  {info && (
                    <span className="hidden sm:inline-flex items-center rounded-full border border-border/60 bg-white/60 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] text-muted-foreground shrink-0">
                      {DIALECT_LABELS[info.dialect] || info.dialect}
                    </span>
                  )}
                  {selectedColumnCount > 0 && (
                    <span className="inline-flex items-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums shrink-0">
                      {i18n.t("{0} 列", [selectedColumnCount])}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {showSchemaTab && (
                    <div
                      role="tablist"
                      aria-label={i18n.t("表视图")}
                      className="inline-flex items-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] p-0.5 border border-border/40"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'data'}
                        onClick={() => setActiveTab('data')}
                        className={`px-2.5 py-1 text-xs rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          activeTab === 'data'
                            ? 'bg-white dark:bg-slate-800 text-foreground font-medium shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {i18n.t("数据记录")}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'schema'}
                        onClick={() => setActiveTab('schema')}
                        className={`px-2.5 py-1 text-xs rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          activeTab === 'schema'
                            ? 'bg-white dark:bg-slate-800 text-foreground font-medium shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {i18n.t("表结构")}
                      </button>
                    </div>
                  )}

                  {!readOnly && (!showSchemaTab || activeTab === 'data') && (
                    <Button
                      size="sm"
                      className="h-8 rounded-full px-3 text-xs"
                      disabled={studioStatus.loading || studioStatus.busy || studioStatus.hasError}
                      onClick={() => studioRef.current?.openAdd()}
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />{addButtonLabel}
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-full px-3 text-xs bg-white/60 dark:bg-slate-900/50"
                    disabled={activeTab === 'schema' ? loading : studioStatus.loading || studioStatus.busy}
                    onClick={handleStudioRefresh}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 mr-1 ${(activeTab === 'schema' ? loading : studioStatus.loading) ? 'animate-spin' : ''}`} />
                    {i18n.t("刷新")}
                  </Button>
                </div>
              </div>

              <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
                {showSchemaTab && activeTab === 'schema' ? (
                  <SchemaTableView tableInfo={selectedTableInfo} />
                ) : dbType === 'keyvalue' ? (
                  <KvBucketView
                    key={`${scope ?? ''}:${selectedTable}`}
                    ref={studioRef}
                    hideToolbar
                    onStatusChange={handleStatusChange}
                    tableName={selectedTable}
                    kvGet={kvGet}
                    kvSet={kvSet}
                    kvDelete={kvDelete}
                    kvEntries={kvEntries}
                    readOnly={readOnly}
                  />
                ) : dbType === 'document' ? (
                  <DocumentCollectionView
                    key={`${scope ?? ''}:${selectedTable}`}
                    ref={studioRef}
                    hideToolbar
                    onStatusChange={handleStatusChange}
                    tableName={selectedTable}
                    select={select}
                    insert={insert}
                    update={update}
                    remove={remove}
                    readOnly={readOnly}
                  />
                ) : (
                  <RelatedTableView
                    key={`${scope ?? ''}:${selectedTable}`}
                    ref={studioRef}
                    hideToolbar
                    onStatusChange={handleStatusChange}
                    tableName={selectedTable}
                    tableInfo={selectedTableInfo}
                    select={select}
                    insert={insert}
                    update={update}
                    remove={remove}
                    readOnly={readOnly}
                  />
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center flex-1 text-muted-foreground p-6">
              <div className="text-center">
                <DatabaseIcon className="w-12 h-12 mx-auto mb-3 opacity-30" />
                <p className="text-sm">
                  {error || !loaded ? i18n.t("数据库对象尚未读取成功，请先重试或使用有权限的身份连接。") : i18n.t("在左侧选择一个{0}{1}", [objectLabel, readOnly ? i18n.t("查看数据") : i18n.t("开始管理")])}
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>

    {typeof document !== 'undefined' ? createPortal(
      <>
        <button
          type="button"
          aria-label={railTitle}
          aria-expanded={mobileDrawerOpen}
          onClick={() => setMobileDrawerOpen(true)}
          className="fixed bottom-5 left-4 z-40 inline-flex items-center gap-2 rounded-full border border-white/85 dark:border-white/15 bg-white/88 dark:bg-slate-900/88 backdrop-blur-xl px-4 py-2.5 text-sm font-medium text-foreground shadow-[0_12px_32px_-8px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,0.92)] transition-transform active:scale-95 lg:hidden"
        >
          {dbType === 'keyvalue' ? (
            <Key className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          ) : (
            <Table2 className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          )}
          <span>{railTitle}</span>
          {loaded ? (
            <span className="inline-flex items-center rounded-full bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary tabular-nums">
              {tables.length}
            </span>
          ) : null}
        </button>

        {mobileDrawerOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={railTitle}>
            <div
              className="fixed inset-0 bg-slate-950/35 backdrop-blur-xs"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <aside className="fixed left-3 top-3 bottom-3 z-10 flex w-[min(320px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[22px] border border-white/85 dark:border-white/14 bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl shadow-[0_24px_60px_-16px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.94)]">
              {renderTableRailBody(true)}
            </aside>
          </div>
        ) : null}
      </>,
      document.body,
    ) : null}

    {!readOnly && <ConfirmDialog
      open={!!deleteTarget}
      onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}
      title={i18n.t("删除{0}", [deleteTarget?.label || ''])}
      description={i18n.t("确定要删除{0} \"{1}\" 吗？此操作不可撤销！", [deleteTarget?.label || '', deleteTarget?.name])}
      variant="destructive"
      confirmLabel={i18n.t("删除")}
      onConfirm={async () => {
        if (!deleteTarget) return
        const deletedName = deleteTarget.name
        await dropTable(deletedName)
        if (selectedTable === deletedName) {
          const next = tables.find((t: TableInfo) => t.name !== deletedName)
          if (next) {
            setSelectedTable(next.name)
          } else {
            userClearedRef.current = true
            setSelectedTable(null)
          }
        }
        setDeleteTarget(null)
      }}
    />}
    </>
  )
}
