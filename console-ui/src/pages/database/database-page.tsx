import { useI18n } from '../../i18n'
import { useId, useState, useMemo, useRef, type CSSProperties } from 'react'
import { tabPanelProps, tabTriggerProps } from '../../utils/tab-panel-link.mjs'
import { useDatabaseConsole, databaseAdmin } from './use-database-console'
import type { DatabaseType, TableInfo } from '@zhin.js/client'
import { Table2, Trash2, RefreshCw, Key, ArrowLeft, TerminalSquare, Plus } from 'lucide-react'
import { Badge, Button, Card, CardContent, ConfirmDialog, EmptyState, PageHeader, ScrollArea, Skeleton, Tabs, TabsList, TabsTrigger } from '@zhin.js/ui'
import { OpsLoadState } from '../ops/load-state'
import { StatusState } from '../../components/StatusState'
import { DB_TYPE_LABELS, DIALECT_LABELS } from './constants'
import { RelatedTableView } from './related-table-view'
import { DocumentCollectionView } from './document-collection-view'
import { KvBucketView } from './kv-bucket-view'
import { SqlConsole } from './sql-console'
import { SchemaEditor, CreateTableEditor } from './schema-editor'
import { ddlFailure, dropCheckResult } from './ddl-outcome-model.mjs'
import { DdlCheckNotice, DdlErrorDetails, useDdlCheck } from './ddl-outcome'
import { SplitHandle, useSplitWidth } from './resizable-split'
import { databaseCapabilities, databaseDescription, isSystemTable, needsConsoleRole, sqlUnavailableReason } from './database-console-model.mjs'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { useToast } from '../../components/toast'
import { withoutDroppedTables, type DroppedTables } from './drop-table-model.mjs'

/** `db:info` `name` from a newer Host (older `@zhin.js/client` types do not list it yet). */
function databaseNameOf(info: unknown): string | undefined {
  const name = info && typeof info === 'object' ? (info as { name?: unknown }).name : undefined
  return typeof name === 'string' ? name : undefined
}

/** What the detail pane shows: a table (data or structure), the SQL editor, or the new-table form. */
type DetailMode = 'data' | 'structure'

export default function DatabasePage() {
  const i18n = useI18n()
  const readOnly = !hasConsolePermission('ops.database.write')
  const canSchema = hasConsolePermission('ops.database.schema')
  const {
    info, tables, loaded, loading, error, errorCause,
    loadInfo, loadTables, dropTable,
    select, insert, update, remove,
    kvGet, kvSet, kvDelete, kvEntries,
  } = useDatabaseConsole()
  const toast = useToast()

  const [selectedTable, setSelectedTable] = useState<string | null>(null)
  const [tool, setTool] = useState<'sql' | 'create' | null>(null)
  const [mode, setMode] = useState<DetailMode>('data')
  // 数据 / 结构 switch the region below the header (it sits outside the Tabs, see tabPanelProps).
  const modeTabsId = useId()
  const [dataVersion, setDataVersion] = useState(0)
  const [deleteTarget, setDeleteTarget] = useState<{ name: string; label: string } | null>(null)
  // The Host's message of a failed drop, under 「技术详情」 in the still-open confirmation.
  const [dropDetails, setDropDetails] = useState<string | null>(null)
  // A drop whose outcome is unknown (#64): no drop is offered again until 「核对」 reads the table list.
  const dropCheck = useDdlCheck<{ name: string; label: string }>(async ({ name }) => {
    const result = dropCheckResult(await loadTables(), name, i18n.locale)
    if (result.applied) setSelectedTable(current => current === name ? null : current)
    return result
  })
  // Tables already dropped while the list could not be refreshed: never offer them again from the stale snapshot.
  const [dropped, setDropped] = useState<DroppedTables<TableInfo> | null>(null)
  const split = useSplitWidth()
  const container = useRef<HTMLDivElement | null>(null)
  const visibleTables = useMemo(() => withoutDroppedTables(tables, dropped), [tables, dropped])
  const selectedTableInfo = useMemo(() => visibleTables.find((t: TableInfo) => t.name === selectedTable), [visibleTables, selectedTable])
  const dbType: DatabaseType = info?.type ?? 'related'
  // zhin's own tables (the Host marks them `system`): read-only whatever the permissions say.
  const systemTable = isSystemTable(selectedTableInfo as { system?: unknown } | undefined)
  const tableReadOnly = readOnly || systemTable
  const capabilities = useMemo(() => databaseCapabilities(info), [info])
  const objectLabel = dbType === 'related' ? i18n.t("表") : dbType === 'document' ? i18n.t("集合") : i18n.t("桶")
  // The SQL editor and the schema editor appear only on Hosts that report the capability block.
  const showTools = capabilities.reported
  const detailOpen = !!selectedTable || !!tool
  const unsupportedReason = capabilities.reason || i18n.t('当前数据库（{0}）不支持 SQL 与表结构编辑，只有 SQLite、MySQL、PostgreSQL 支持。', [info?.dialect ?? ''])

  const openTable = (name: string) => { setTool(null); setSelectedTable(name) }
  const openTool = (next: 'sql' | 'create') => { setSelectedTable(null); setTool(next) }
  const closeDetail = () => { setSelectedTable(null); setTool(null) }
  const refreshAll = () => { void loadInfo().catch(() => {}); void loadTables().catch(() => {}) }

  return (
    <>
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title={i18n.t("数据库")}
        description={databaseDescription({ dialectLabel: info ? DIALECT_LABELS[info.dialect] || info.dialect : '', databaseName: databaseNameOf(info), readOnly }, i18n.locale)}
        actions={
          <div className="flex items-center gap-2">
            {info && (
              <Badge variant="secondary" className="font-normal hidden sm:inline-flex">
                {DIALECT_LABELS[info.dialect] || info.dialect} · {i18n.t(DB_TYPE_LABELS[info.type])}
              </Badge>
            )}
            <Button variant="secondary" size="sm" onClick={refreshAll} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />{i18n.t("刷新")}</Button>
          </div>
        }
      />

      {error && (
        <OpsLoadState error={error} cause={errorCause} resource={i18n.t("数据库信息")} permissions={['ops.database.read']} onRetry={refreshAll} />
      )}

      <DdlCheckNotice controller={dropCheck} />

      {/* A failed first read shows only its state: an empty explorer would read as "no tables". */}
      {error && !loaded && !tables.length ? null : <Card className="overflow-hidden border-border/80 shadow-sm">
        <CardContent className="p-0">
          <div ref={container} className="flex flex-col md:flex-row h-[max(28rem,calc(100dvh-11rem))]"
            style={{ '--db-list-width': `${split.width}px` } as CSSProperties}>
            <div
              className={`w-full md:w-[var(--db-list-width)] border-b md:border-b-0 flex-col shrink-0 min-h-0 ${
                detailOpen ? 'hidden md:flex' : 'flex flex-1 md:flex-none'
              }`}
              data-db-list
            >
              <div className="flex items-center gap-1 px-3 py-2 border-b bg-muted/30">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider truncate">
                  {dbType === 'related' ? i18n.t("数据表") : dbType === 'document' ? i18n.t("集合") : i18n.t("桶")}
                </span>
                {showTools && canSchema && capabilities.schema ? (
                  <Button type="button" size="icon" variant="ghost" className="ml-auto h-6 w-6" aria-label={i18n.t('新建表')} title={i18n.t('新建表')}
                    data-action="create-table" onClick={() => openTool('create')}><Plus className="w-3.5 h-3.5" /></Button>
                ) : null}
              </div>
              {/* Every SQL statement, read-only queries included, needs `ops.database.schema` (`db:query` / `db:execute`). */}
              {showTools && canSchema ? (
                <button type="button" data-tool="sql" aria-current={tool === 'sql' ? 'true' : undefined}
                  className={`flex items-center gap-2 px-3 py-2 text-sm text-left border-b hover:bg-accent transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${tool === 'sql' ? 'bg-accent text-accent-foreground font-medium' : ''}`}
                  onClick={() => openTool('sql')}>
                  <TerminalSquare className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">{i18n.t('SQL 查询')}</span>
                </button>
              ) : null}
              <ScrollArea className="flex-1">
                <div className="py-1">
                  {loading && !tables.length ? (
                    <div className="space-y-2 p-3">
                      {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
                    </div>
                  ) : !visibleTables.length && (!loaded || error) ? (
                    <EmptyState compact title={error ? i18n.t("数据库对象尚未读取成功") : i18n.t("等待读取数据库对象")} />
                  ) : !visibleTables.length ? (
                    <EmptyState compact illustration="table" title={i18n.t("这个数据库还没有表")} description={i18n.t("建表后会列在这里。")} />
                  ) : visibleTables.map((t: TableInfo) => (
                    <button
                      key={t.name}
                      type="button"
                      data-table={t.name}
                      aria-current={selectedTable === t.name ? 'true' : undefined}
                      title={t.name}
                      className={`
                        w-full flex items-center gap-2 px-3 py-2 text-sm text-left
                        hover:bg-accent transition-colors rounded-sm cursor-pointer
                        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset
                        ${selectedTable === t.name ? 'bg-accent text-accent-foreground font-medium' : ''}
                      `}
                      onClick={() => openTable(t.name)}
                    >
                      {dbType === 'keyvalue' ? <Key className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <Table2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
                      <span className="truncate flex-1">{t.name}</span>
                      {t.columns && <Badge variant="secondary" size="sm" className="ml-auto shrink-0">{Object.keys(t.columns).length} {i18n.t(" 列")}</Badge>}
                    </button>
                  ))}
                </div>
              </ScrollArea>
            </div>

            <SplitHandle width={split.width} onChange={split.setWidth} onCommit={split.commit} containerRef={container} />

            <div
              className={`flex-1 min-w-0 min-h-0 flex-col ${
                detailOpen ? 'flex' : 'hidden md:flex'
              }`}
            >
              {tool ? (
                <>
                  <div className="flex items-center gap-2 px-3 sm:px-4 py-3 border-b bg-muted/20 min-w-0 shrink-0">
                    <Button type="button" variant="ghost" size="sm" className="md:hidden shrink-0 -ml-1 px-2" onClick={closeDetail} aria-label={i18n.t("返回{0}列表", [objectLabel])}>
                      <ArrowLeft className="w-4 h-4 mr-1" />{i18n.t("返回")}</Button>
                    <h2 className="text-base sm:text-lg font-semibold truncate min-w-0">{tool === 'sql' ? i18n.t('SQL 查询') : i18n.t('新建表')}</h2>
                  </div>
                  <div className="flex-1 min-h-0 min-w-0 p-3 sm:p-4 overflow-hidden">
                    {tool === 'sql' ? (
                      <SqlConsole admin={databaseAdmin} supported={capabilities.sql} reason={capabilities.sql ? undefined : (sqlUnavailableReason(capabilities) || unsupportedReason)} needsRole={needsConsoleRole(capabilities)}
                        dialect={info?.dialect ?? ''} dialectLabel={DIALECT_LABELS[info?.dialect ?? ''] || info?.dialect || ''} />
                    ) : (
                      <CreateTableEditor admin={databaseAdmin} supported={capabilities.schema} reason={capabilities.schema ? undefined : unsupportedReason}
                        onCancel={closeDetail}
                        onCreated={name => { void loadTables().catch(() => {}); openTable(name); setMode('structure') }} listTables={loadTables} />
                    )}
                  </div>
                </>
              ) : selectedTable ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 max-sm:gap-y-1 px-3 sm:px-4 py-3 border-b bg-muted/20 min-w-0 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="md:hidden shrink-0 -ml-1 px-2"
                      onClick={() => setSelectedTable(null)}
                      aria-label={i18n.t("返回{0}列表", [objectLabel])}
                    >
                      <ArrowLeft className="w-4 h-4 mr-1" />
                      {i18n.t("返回")}</Button>
                    {dbType === 'keyvalue' ? (
                      <Key className="w-4 h-4 text-muted-foreground shrink-0 hidden sm:block" />
                    ) : (
                      <Table2 className="w-4 h-4 text-muted-foreground shrink-0 hidden sm:block" />
                    )}
                    <h2 className="text-base sm:text-lg font-semibold truncate min-w-0 max-sm:flex-1" title={selectedTable}>{selectedTable}</h2>
                    {/* Phones: the name keeps the first row; tabs and delete move to a second row. */}
                    <div className="basis-full h-0 sm:hidden" aria-hidden="true" />
                    {showTools ? (
                      <Tabs value={mode} onValueChange={value => setMode(value as DetailMode)} className="shrink-0">
                        <TabsList className="h-8">
                          <TabsTrigger value="data" className="text-xs px-3" data-tab="data" {...tabTriggerProps(modeTabsId, 'data')}>{i18n.t('数据')}</TabsTrigger>
                          <TabsTrigger value="structure" className="text-xs px-3" data-tab="structure" {...tabTriggerProps(modeTabsId, 'structure')}>{i18n.t('结构')}</TabsTrigger>
                        </TabsList>
                      </Tabs>
                    ) : null}
                    {!showTools && selectedTableInfo?.columns && (
                      <div className="hidden lg:flex gap-1 ml-2 flex-wrap min-w-0">
                        {(Object.entries(selectedTableInfo.columns) as [string, { type: string; primary?: boolean }][]).slice(0, 8).map(([col, def]) => (
                          <Badge key={col} variant="outline" size="sm">
                            {col}{def.primary ? ' 🔑' : ''}: {def.type}
                          </Badge>
                        ))}
                        {Object.keys(selectedTableInfo.columns).length > 8 && (
                          <Badge variant="outline" size="sm">+{Object.keys(selectedTableInfo.columns).length - 8}</Badge>
                        )}
                      </div>
                    )}
                    {!tableReadOnly && (
                      <Button
                        type="button"
                        variant="destructive-outline"
                        size="sm"
                        data-action="drop-table"
                        disabled={Boolean(dropCheck.held)}
                        className="ml-auto order-last shrink-0"
                        aria-label={i18n.t("删除{0} {1}", [objectLabel, selectedTable])}
                        onClick={() => setDeleteTarget({ name: selectedTable, label: objectLabel })}
                      >
                        <Trash2 />
                        {i18n.t("删除{0}", [objectLabel])}
                      </Button>
                    )}
                  </div>

                  {systemTable ? (
                    <p className="px-3 sm:px-4 pt-3 text-sm text-muted-foreground" data-notice="system-table">
                      {i18n.t('这是 zhin 自己的系统表，在这里只能查看。要修改，请用对应的命令或页面（例如「AI 与模型」「聊天角色」「定时任务」）。')}
                    </p>
                  ) : null}
                  <div className="flex-1 min-h-0 min-w-0 p-3 sm:p-4 overflow-hidden" {...(showTools ? tabPanelProps(modeTabsId, mode) : {})}>
                    {showTools && mode === 'structure' ? (
                      dbType === 'related' ? (
                        <SchemaEditor key={selectedTable} tableName={selectedTable} admin={databaseAdmin} canEdit={canSchema && !systemTable}
                          supported={capabilities.schema} reason={capabilities.schema ? undefined : unsupportedReason}
                          onChanged={() => { void loadTables().catch(() => {}); setDataVersion(version => version + 1) }} />
                      ) : (
                        <StatusState kind="unsupported" title={i18n.t('表结构编辑不可用')} description={unsupportedReason} />
                      )
                    ) : dbType === 'keyvalue' ? (
                      <KvBucketView
                        key={selectedTable}
                        tableName={selectedTable}
                        kvGet={kvGet}
                        kvSet={kvSet}
                        kvDelete={kvDelete}
                        kvEntries={kvEntries}
                        readOnly={tableReadOnly}
                      />
                    ) : dbType === 'document' ? (
                      <DocumentCollectionView
                        key={selectedTable}
                        tableName={selectedTable}
                        select={select}
                        insert={insert}
                        update={update}
                        remove={remove}
                        readOnly={tableReadOnly}
                      />
                    ) : (
                      <RelatedTableView
                        key={`${selectedTable}:${dataVersion}`}
                        tableName={selectedTable}
                        tableInfo={selectedTableInfo}
                        select={select}
                        insert={insert}
                        update={update}
                        remove={remove}
                        readOnly={tableReadOnly}
                        serverSort={capabilities.sort}
                      />
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-center h-full p-4">
                  <EmptyState illustration="table"
                    description={error || !loaded ? i18n.t("数据库对象尚未读取成功，请先重试或使用有权限的身份连接。") : i18n.t("在左侧选择一个{0}{1}", [objectLabel, readOnly ? i18n.t("查看数据") : i18n.t("开始管理")])} />
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>}
    </div>
    {!readOnly && <ConfirmDialog
      open={!!deleteTarget}
      onOpenChange={(open) => { if (!open) { setDeleteTarget(null); setDropDetails(null) } }}
      title={i18n.t("删除{0}", [deleteTarget?.label || ''])}
      description={i18n.t("确定要删除{0} \"{1}\" 吗？此操作不可撤销！", [deleteTarget?.label || '', deleteTarget?.name])}
      variant="destructive"
      confirmLabel={i18n.t("删除")}
      confirmText={deleteTarget?.name}
      onConfirm={async () => {
        if (!deleteTarget || dropCheck.held) return
        const { name, label } = deleteTarget
        setDropDetails(null)
        let refreshError: unknown
        try {
          ({ refreshError } = await dropTable(name))
        } catch (failed) {
          const failure = ddlFailure(failed, 'drop', i18n.locale)
          if (failure.unknown) {
            // The drop may have run: close without offering it again; 「核对」 reads the table list.
            dropCheck.hold({ subject: { name, label }, text: failure.text, details: failure.details })
            setDeleteTarget(null)
            return
          }
          // A failed drop rejects here so ConfirmDialog shows why (in the UI language) and keeps the table.
          setDropDetails(failure.details)
          throw new Error(failure.text)
        }
        dropCheck.clearResult()
        if (selectedTable === name) setSelectedTable(null)
        setDeleteTarget(null)
        if (refreshError) {
          setDropped(previous => ({ source: tables, names: previous?.source === tables ? [...previous.names, name] : [name] }))
          toast.warning(i18n.t("已删除{0} \"{1}\"，但刷新列表失败，请稍后点击刷新。", [label, name]))
        } else {
          toast.success(i18n.t("已删除{0} \"{1}\"", [label, name]))
        }
      }}
    >
      <DdlErrorDetails details={dropDetails} />
    </ConfirmDialog>}
    </>
  )
}
