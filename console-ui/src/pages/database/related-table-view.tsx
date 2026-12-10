import { useI18n } from '../../i18n'
import { ErrorAlert } from '../../components/error-alert'
import { readErrorSummary } from '../../utils/read-error.mjs'
import { relatedUpdateReadback } from './related-update-result.mjs'
import { relatedPrimaryKeys, relatedRowIdentity } from './related-row-identity.mjs'
import { databaseSaveError } from './save-error.mjs'
import { relatedRowIssues } from './related-row-validation.mjs'
import { parseRelatedRow } from './related-row-draft.mjs'
import { useMutation } from './use-mutation'
import { useState, useEffect, useCallback, useMemo, useRef, useImperativeHandle, type Ref } from 'react'
import type { TableInfo, SelectResult } from '@zhin.js/client'
import { Plus, Trash2, Pencil, RefreshCw, Loader2, AlertCircle, CheckCircle, ChevronLeft, ChevronRight, Save, ArrowUp, ArrowDown, Key, Copy, Check, Search, X, Download, FileJson, FileSpreadsheet } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Alert, AlertDescription } from '../../components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '../../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../../components/ui/dropdown-menu'
import { SlideOverDrawer } from '../../components/ui/drawer'
import { copyText } from '../clipboard-copy.mjs'
import { JsonField } from './json-field'
import { useToast } from '../../components/toast'
import { ConfirmDialog } from '../../components/confirm-dialog'

export interface DatabaseViewHandle {
  refresh: () => void
  openAdd: () => void
}

export interface DatabaseViewStatus {
  loading: boolean
  busy: boolean
  hasError: boolean
}

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return ''
  const raw = typeof val === 'object' ? JSON.stringify(val) : String(val)
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`
  }
  return raw
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function RelatedTableView({
  tableName,
  tableInfo,
  select,
  insert,
  update,
  remove,
  readOnly,
  hideToolbar = false,
  onStatusChange,
  ref,
}: {
  tableName: string
  tableInfo?: TableInfo
  select: (table: string, page?: number, pageSize?: number, where?: any) => Promise<SelectResult>
  insert: (table: string, row: any) => Promise<any>
  update: (table: string, row: any, where: any) => Promise<any>
  remove: (table: string, where: any) => Promise<any>
  readOnly: boolean
  hideToolbar?: boolean
  onStatusChange?: (status: DatabaseViewStatus) => void
  ref?: Ref<DatabaseViewHandle>
}) {
  const i18n = useI18n()
  const { busy, gate, run } = useMutation()
  const [data, setData] = useState<SelectResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [savedAwaitingRefresh, setSavedAwaitingRefresh] = useState(false)
  const [page, setPage] = useState(1)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string; details?: string } | null>(null)
  const [editRow, setEditRow] = useState<any>(null)
  const [addRow, setAddRow] = useState(false)
  const [formData, setFormData] = useState<Record<string, string>>({})
  const [deleteTarget, setDeleteTarget] = useState<any>(null)
  const [inspectRow, setInspectRow] = useState<Record<string, unknown> | null>(null)
  const [copiedCol, setCopiedCol] = useState<string | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [sortCol, setSortCol] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [searchQuery, setSearchQuery] = useState('')
  const [pageSize, setPageSize] = useState<number>(50)
  const { success, error: toastError } = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    setReadError(null)
    setMsg(null)
    try {
      const result = await select(tableName, page, pageSize)
      const lastPage = Math.max(1, Math.ceil(result.total / pageSize))
      if (page > lastPage) {
        setPage(lastPage)
        return true
      }
      setData(result)
      setSavedAwaitingRefresh(false)
      return true
    } catch (err) {
      setReadError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setLoading(false)
    }
  }, [tableName, page, pageSize, select])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    setSearchQuery('')
  }, [tableName])

  useEffect(() => {
    setInspectRow(null)
    setCopiedCol(null)
  }, [tableName, page])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const columns = useMemo(() => {
    if (tableInfo?.columns) return Object.keys(tableInfo.columns)
    if (data?.rows?.length) return Object.keys(data.rows[0] as Record<string, unknown>)
    return []
  }, [tableInfo, data])

  const primaryKeys = useMemo(() => relatedPrimaryKeys(tableInfo?.columns), [tableInfo])
  const canIdentify = primaryKeys.length > 0

  const fieldIssues = useMemo(() => relatedRowIssues(columns, formData, tableInfo?.columns, i18n.locale), [columns, formData, tableInfo, i18n])
  const invalidDraft = Object.keys(fieldIssues).length > 0

  const handleSave = async (isNew: boolean) => {
    if (readOnly || gate.pending || invalidDraft || readError) return
    await run(async () => {
    setMsg(null)
    try {
      const row = parseRelatedRow(columns, formData, tableInfo?.columns, isNew ? undefined : editRow)
      if (isNew) {
        await insert(tableName, row)
      } else {
        const where = relatedRowIdentity(primaryKeys, editRow, i18n.locale)
        const result = await update(tableName, row, where)
        if (result?.affected === 0) {
          const current = await select(tableName, 1, 2, where)
          const outcome = relatedUpdateReadback(current.rows, row, tableInfo?.columns)
          if (outcome !== 'saved') {
            setMsg({ type: 'error', text: outcome === 'missing' ? i18n.t("记录已不存在或主键已改变。当前输入已保留，请取消后刷新列表。") : i18n.t("未确认更新结果。当前输入已保留，请取消后刷新列表核对。") })
            return
          }
        }
      }
      setSavedAwaitingRefresh(true)
      setEditRow(null)
      setAddRow(false)
      setFormData({})
      const refreshed = await load()
      setMsg(refreshed ? { type: 'success', text: isNew ? i18n.t("添加成功") : i18n.t("更新成功") } : null)
    } catch (err) {
      setMsg(databaseSaveError(err, i18n.locale))
    }
    })
  }

  const handleDelete = async (row: any) => {
    if (gate.pending || readOnly || readError) return
    setDeleteTarget(row)
  }

  const confirmDelete = async () => {
    if (!deleteTarget || gate.pending || readOnly || readError) return
    await run(async () => {
    try {
      await remove(tableName, relatedRowIdentity(primaryKeys, deleteTarget, i18n.locale))
      if (inspectRow === deleteTarget) setInspectRow(null)
      success(i18n.t("删除成功"))
      await load()
    } catch (err) {
      toastError((err as Error).message)
    } finally {
      setDeleteTarget(null)
    }
    })
  }

  const openEdit = (row: any) => {
    setMsg(null)
    setEditRow(row)
    setAddRow(false)
    const fd: Record<string, string> = {}
    for (const col of columns) {
      fd[col] = typeof row[col] === 'object' ? JSON.stringify(row[col]) : String(row[col] ?? '')
    }
    setFormData(fd)
  }

  const openAdd = useCallback(() => {
    setMsg(null)
    setEditRow(null)
    setAddRow(true)
    const fd: Record<string, string> = {}
    for (const col of columns) fd[col] = ''
    setFormData(fd)
  }, [columns])

  useImperativeHandle(ref, () => ({
    refresh: () => { void load() },
    openAdd,
  }), [load, openAdd])

  useEffect(() => {
    onStatusChange?.({ loading, busy, hasError: !!readError })
  }, [loading, busy, readError, onStatusChange])

  const hasCurrentPage = !!data && data.page === page
  const totalPages = data ? Math.ceil(data.total / pageSize) : 0

  const handleSortClick = (col: string) => {
    if (sortCol === col) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortCol(col)
      setSortDir('asc')
    }
  }

  const sortedRows = useMemo(() => {
    if (!data?.rows?.length || !sortCol) return data?.rows ?? []
    const sorted = (data.rows as Record<string, unknown>[]).slice().sort((a, b) => {
      const aVal = a[sortCol]
      const bVal = b[sortCol]
      if (aVal == null && bVal == null) return 0
      if (aVal == null) return 1
      if (bVal == null) return -1
      const aStr = typeof aVal === 'object' ? JSON.stringify(aVal) : String(aVal)
      const bStr = typeof bVal === 'object' ? JSON.stringify(bVal) : String(bVal)
      const cmp = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' })
      return sortDir === 'asc' ? cmp : -cmp
    })
    return sorted
  }, [data?.rows, sortCol, sortDir])

  const trimmedQuery = searchQuery.trim()
  const filteredRows = useMemo(() => {
    if (!trimmedQuery) return sortedRows
    const needle = trimmedQuery.toLowerCase()
    return (sortedRows as Record<string, unknown>[]).filter((row) => {
      const keys = columns.length ? columns : Object.keys(row)
      return keys.some((col) => {
        const val = row[col]
        if (val === null || val === undefined) return false
        const text = typeof val === 'object' ? JSON.stringify(val) : String(val)
        return text.toLowerCase().includes(needle)
      })
    })
  }, [sortedRows, trimmedQuery, columns])

  const handleExportJson = useCallback(() => {
    if (!filteredRows.length) return
    const content = JSON.stringify(filteredRows, null, 2)
    downloadFile(`${tableName}-page-${page}.json`, content, 'application/json;charset=utf-8')
    success(i18n.t("已导出 {0} 条记录", [filteredRows.length]))
  }, [filteredRows, tableName, page, success, i18n])

  const handleExportCsv = useCallback(() => {
    if (!filteredRows.length) return
    const exportCols = columns.length
      ? columns
      : Object.keys((filteredRows[0] as Record<string, unknown>) ?? {})
    const headerLine = exportCols.map(escapeCsvCell).join(',')
    const dataLines = (filteredRows as Record<string, unknown>[]).map((row) =>
      exportCols.map((col) => escapeCsvCell(row[col])).join(',')
    )
    const content = '\uFEFF' + [headerLine, ...dataLines].join('\r\n')
    downloadFile(`${tableName}-page-${page}.csv`, content, 'text/csv;charset=utf-8')
    success(i18n.t("已导出 {0} 条记录", [filteredRows.length]))
  }, [filteredRows, columns, tableName, page, success, i18n])

  const primaryKeySet = useMemo(() => new Set(primaryKeys), [primaryKeys])

  const formatInspectValue = (val: unknown): {
    kind: 'null' | 'boolean' | 'number' | 'json' | 'empty' | 'text'
    display: string
    copyValue: string
  } => {
    if (val === null || val === undefined) {
      return { kind: 'null', display: 'null', copyValue: 'null' }
    }
    if (typeof val === 'boolean') {
      const s = String(val)
      return { kind: 'boolean', display: s, copyValue: s }
    }
    if (typeof val === 'number') {
      const s = String(val)
      return { kind: 'number', display: s, copyValue: s }
    }
    if (typeof val === 'object') {
      const pretty = JSON.stringify(val, null, 2)
      return { kind: 'json', display: pretty, copyValue: pretty }
    }
    const str = String(val)
    if (str === '') {
      return { kind: 'empty', display: '""', copyValue: '' }
    }
    const trimmed = str.trim()
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsed = JSON.parse(trimmed)
        if (parsed !== null && typeof parsed === 'object') {
          return { kind: 'json', display: JSON.stringify(parsed, null, 2), copyValue: str }
        }
      } catch {
        // Not valid JSON; render as plain text
      }
    }
    return { kind: 'text', display: str, copyValue: str }
  }

  const handleCopyField = async (col: string, text: string) => {
    const ok = await copyText(text, navigator.clipboard, document)
    if (!ok) {
      toastError(i18n.t("复制失败"))
      return
    }
    setCopiedCol(col)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      setCopiedCol((prev) => (prev === col ? null : prev))
    }, 1800)
  }

  const inspectPkSummary = useMemo(() => {
    if (!inspectRow || !primaryKeys.length) return undefined
    const parts = primaryKeys
      .filter((key) => inspectRow[key] !== undefined && inspectRow[key] !== null)
      .map((key) => `${key}: ${typeof inspectRow[key] === 'object' ? JSON.stringify(inspectRow[key]) : String(inspectRow[key])}`)
    return parts.length ? parts.join(' · ') : undefined
  }, [inspectRow, primaryKeys])

  const renderCellValue = (val: unknown) => {
    if (val === null || val === undefined) {
      return <span className="text-muted-foreground/55 italic">null</span>
    }
    if (typeof val === 'number') {
      return <span className="tabular-nums text-foreground">{String(val)}</span>
    }
    if (typeof val === 'boolean') {
      return (
        <span className="inline-flex items-center rounded bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground/85">
          {String(val)}
        </span>
      )
    }
    const text = typeof val === 'object' ? JSON.stringify(val) : String(val)
    return <span className="block max-w-[300px] truncate tabular-nums">{text}</span>
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {(msg && !(msg.type === 'error' && (editRow !== null || addRow))) || readError || (!readOnly && !canIdentify) || !hideToolbar ? (
        <div className="flex flex-col gap-2.5 px-3.5 sm:px-4 pt-3 pb-2 shrink-0">
          {msg && !(msg.type === 'error' && (editRow !== null || addRow)) && (
            <Alert variant={msg.type === 'error' ? 'destructive' : 'success'} className="py-2 shrink-0">
              {msg.type === 'error' ? <AlertCircle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
              <AlertDescription>{msg.text}{msg.details ? <details className="mt-2 text-xs"><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><p className="mt-2 whitespace-pre-wrap break-words">{msg.details}</p></details> : null}</AlertDescription>
            </Alert>
          )}

          {readError ? <div className="space-y-2 shrink-0">
            <ErrorAlert error={savedAwaitingRefresh ? i18n.t("记录已保存，但列表刷新失败。请重试读取列表。") : readErrorSummary(readError, i18n.t("表数据"), i18n.locale)} onRetry={() => { void load() }} />
            {hasCurrentPage ? <p className="text-xs text-muted-foreground">{i18n.t("当前显示上次加载的数据。")}</p> : null}
            <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><p className="mt-2 whitespace-pre-wrap break-words">{readError}</p></details>
          </div> : null}

          {!hideToolbar && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button size="sm" variant="outline" onClick={load} disabled={loading || busy}>
                <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />{i18n.t("刷新")}</Button>
              {!readOnly && <Button size="sm" disabled={loading || busy || !!readError} onClick={openAdd}><Plus className="w-3.5 h-3.5 mr-1" />{i18n.t("添加")}</Button>}
            </div>
          )}

          {!readOnly && !canIdentify ? <p className="text-xs text-muted-foreground">{i18n.t("此表未声明主键，暂不支持编辑或删除记录。")}</p> : null}
        </div>
      ) : null}

      {data && (
        <div className="shrink-0 border-b border-border/50 bg-white/55 dark:bg-slate-900/55 backdrop-blur-md px-3.5 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative flex items-center flex-1 min-w-[11rem] max-w-sm">
              <Search className="w-3.5 h-3.5 text-muted-foreground pointer-events-none absolute left-2.5" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={i18n.t("搜索当前页记录…")}
                aria-label={i18n.t("搜索当前页记录…")}
                className="h-7 w-full rounded-lg border border-border/60 bg-white/75 dark:bg-slate-900/75 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={i18n.t("清除搜索")}
                  className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {trimmedQuery ? (
              <span className="inline-flex items-center rounded-md border border-border/50 bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                {i18n.t("匹配 {0} / {1} 条", [filteredRows.length, sortedRows.length])}
              </span>
            ) : null}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs rounded-lg gap-1.5"
                disabled={loading || !filteredRows.length}
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {i18n.t("导出")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[9rem]">
              <DropdownMenuItem onSelect={handleExportJson} disabled={!filteredRows.length}>
                <FileJson className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                {i18n.t("导出 JSON")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={handleExportCsv} disabled={!filteredRows.length}>
                <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                {i18n.t("导出 CSV")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <div
        className="flex-1 min-h-[14rem] min-w-0 overflow-auto overscroll-contain scroll-smooth touch-pan-x touch-pan-y"
        role="region"
        aria-label={i18n.t("数据表，宽表可在此区域内左右滑动")}
      >
        <table className="text-sm border-collapse min-w-full w-max">
          <thead className="sticky top-0 z-10 backdrop-blur-md bg-white/85 dark:bg-slate-900/85">
            <tr className="border-b border-border/60">
              {columns.map((col: string) => (
                <th
                  key={col}
                  aria-sort={sortCol === col ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap border-b border-border/60"
                >
                  <button type="button" disabled={loading || busy}
                    aria-label={i18n.t("按 {0} {1}排列（当前页）", [col, sortCol === col && sortDir === 'asc' ? i18n.t("降序") : i18n.t("升序")])}
                    title={i18n.t("排序当前页")}
                    onClick={() => handleSortClick(col)}
                    className="inline-flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:text-foreground disabled:opacity-50 font-mono">
                    {primaryKeySet.has(col) ? <Key className="w-3 h-3 text-primary/80 shrink-0" aria-hidden="true" /> : null}
                    {col}
                    {sortCol === col && (
                      sortDir === 'asc'
                        ? <ArrowUp className="w-3 h-3 text-primary" />
                        : <ArrowDown className="w-3 h-3 text-primary" />
                    )}
                  </button>
                </th>
              ))}
              {!readOnly && <th className="px-3.5 py-2.5 text-right text-xs font-medium text-muted-foreground whitespace-nowrap border-b border-border/60 w-24 min-w-[5.5rem]">
                {i18n.t("操作")}</th>}
            </tr>
          </thead>
          <tbody>
            {loading && !hasCurrentPage ? (
              <tr><td colSpan={Math.max(1, columns.length + (readOnly ? 0 : 1))} className="text-center py-10"><span role="status" aria-label={i18n.t("正在加载表数据")}><Loader2 className="w-4 h-4 animate-spin inline-block text-muted-foreground" /></span></td></tr>
            ) : readError && !hasCurrentPage ? (
              <tr><td colSpan={Math.max(1, columns.length + (readOnly ? 0 : 1))} className="text-center py-10 text-sm text-muted-foreground">{i18n.t("数据未加载")}</td></tr>
            ) : !data?.rows?.length ? (
              <tr><td colSpan={Math.max(1, columns.length + (readOnly ? 0 : 1))} className="text-center py-10 text-sm text-muted-foreground">{i18n.t("暂无数据")}</td></tr>
            ) : !filteredRows.length ? (
              <tr><td colSpan={Math.max(1, columns.length + (readOnly ? 0 : 1))} className="text-center py-10 text-sm text-muted-foreground">{i18n.t("无匹配记录")}</td></tr>
            ) : filteredRows.map((row: any, i: number) => (
              <tr
                key={i}
                tabIndex={0}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, a, input, [role="button"]')) return
                  if (window.getSelection()?.toString()) return
                  setInspectRow(row)
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setInspectRow(row)
                  }
                }}
                className={`group cursor-pointer border-b border-border/45 hover:bg-primary/[0.04] dark:hover:bg-primary/[0.08] focus-visible:outline-none focus-visible:bg-primary/[0.06] dark:focus-visible:bg-primary/[0.12] transition-colors ${inspectRow === row ? 'bg-primary/[0.06] dark:bg-primary/[0.12]' : ''}`}
              >
                {columns.map((col: string) => {
                  const raw = row[col]
                  const titleText = raw === null || raw === undefined ? 'null' : typeof raw === 'object' ? JSON.stringify(raw) : String(raw)
                  return (
                    <td
                      key={col}
                      className="px-3.5 py-2 font-mono text-xs whitespace-nowrap align-middle"
                      title={titleText}
                    >
                      {renderCellValue(raw)}
                    </td>
                  )
                })}
                {!readOnly && <td className="px-3.5 py-1.5 text-right space-x-1 whitespace-nowrap w-24 min-w-[5.5rem] align-middle">
                  <Button size="sm" variant="ghost" disabled={loading || busy || !!readError || !canIdentify} aria-label={i18n.t("编辑记录")} className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); openEdit(row) }}><Pencil className="w-3 h-3" /></Button>
                  <Button size="sm" variant="ghost" disabled={loading || busy || !!readError || !canIdentify} aria-label={i18n.t("删除记录")} className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive" onClick={(e) => { e.stopPropagation(); handleDelete(row) }}><Trash2 className="w-3 h-3" /></Button>
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="shrink-0 border-t border-border/50 bg-white/55 dark:bg-slate-900/55 backdrop-blur-md px-3.5 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground tabular-nums">
          {loading && !hasCurrentPage ? i18n.t("正在加载第 {0} 页…", [page]) : data ? i18n.t("共 {0} 条 · 第 {1}/{2} 页{3}", [data.total, page, totalPages || 1, sortCol ? i18n.t(" · 本页排序") : '']) : loading ? i18n.t("加载中…") : i18n.t("未加载")}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <select
              aria-label={i18n.t("每页条数")}
              disabled={loading || busy}
              value={pageSize}
              onChange={(e) => {
                const next = Number(e.target.value)
                if (!Number.isFinite(next) || next <= 0) return
                setPageSize(next)
                setPage(1)
              }}
              className="h-7 rounded-lg border border-border/60 bg-white/75 dark:bg-slate-900/75 backdrop-blur-md px-2 text-xs font-medium text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 transition-colors cursor-pointer"
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>{i18n.t("{0} 条/页", [size])}</option>
              ))}
            </select>
          )}
          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" className="h-7 w-7 p-0 rounded-lg" aria-label={i18n.t("上一页")} disabled={loading || busy || page <= 1} onClick={() => setPage((p: number) => p - 1)}><ChevronLeft className="w-3.5 h-3.5" /></Button>
              <span className="text-xs font-medium text-foreground/80 tabular-nums px-1.5">{page} / {totalPages}</span>
              <Button size="sm" variant="outline" className="h-7 w-7 p-0 rounded-lg" aria-label={i18n.t("下一页")} disabled={loading || busy || page >= totalPages} onClick={() => setPage((p: number) => p + 1)}><ChevronRight className="w-3.5 h-3.5" /></Button>
            </div>
          )}
        </div>
      </div>

      <SlideOverDrawer
        open={inspectRow !== null}
        onOpenChange={(open) => {
          if (!open) {
            setInspectRow(null)
            setCopiedCol(null)
          }
        }}
        title={i18n.t("{0} · 记录详情", [tableName])}
        description={inspectPkSummary ?? i18n.t("共 {0} 个字段", [columns.length])}
        widthClassName="sm:max-w-xl"
        footer={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setInspectRow(null)
                setCopiedCol(null)
              }}
            >
              {i18n.t("关闭")}
            </Button>
            {!readOnly && canIdentify && inspectRow ? (
              <Button
                size="sm"
                disabled={loading || busy || !!readError}
                onClick={() => {
                  const target = inspectRow
                  setInspectRow(null)
                  setCopiedCol(null)
                  openEdit(target)
                }}
              >
                <Pencil className="w-3.5 h-3.5 mr-1" />
                {i18n.t("编辑此记录")}
              </Button>
            ) : null}
          </>
        }
      >
        {inspectRow ? (
          <dl className="divide-y divide-border/50">
            {columns.map((col: string) => {
              const colDef = tableInfo?.columns?.[col]
              const isPk = primaryKeySet.has(col)
              const formatted = formatInspectValue(inspectRow[col])
              const isCopied = copiedCol === col
              return (
                <div key={col} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs font-medium text-foreground break-all">{col}</span>
                      {isPk ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                          <Key className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          PK
                        </span>
                      ) : null}
                      {colDef?.type ? (
                        <span className="inline-flex items-center rounded-md bg-muted/75 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {colDef.type}
                        </span>
                      ) : null}
                    </dt>
                    <button
                      type="button"
                      onClick={() => { void handleCopyField(col, formatted.copyValue) }}
                      aria-label={i18n.t("复制 {0}", [col])}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span className="text-emerald-600 dark:text-emerald-400">{i18n.t("已复制")}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>{i18n.t("复制")}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <dd className="min-w-0">
                    {formatted.kind === 'null' || formatted.kind === 'empty' ? (
                      <span className="font-mono text-xs italic text-muted-foreground/65">{formatted.display}</span>
                    ) : formatted.kind === 'boolean' ? (
                      <span className="inline-flex items-center rounded-md bg-muted/70 px-2 py-0.5 font-mono text-xs font-medium text-foreground">
                        {formatted.display}
                      </span>
                    ) : formatted.kind === 'number' ? (
                      <span className="font-mono text-xs tabular-nums text-foreground">{formatted.display}</span>
                    ) : formatted.kind === 'json' ? (
                      <pre className="max-h-72 overflow-auto rounded-lg border border-border/50 bg-muted/35 p-3 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-words">
                        {formatted.display}
                      </pre>
                    ) : (
                      <div className="rounded-lg border border-border/45 bg-muted/20 px-3 py-2 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-words">
                        {formatted.display}
                      </div>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
        ) : null}
      </SlideOverDrawer>

      {!readOnly && <Dialog open={editRow !== null || addRow} onOpenChange={(open) => { if (!open && !gate.pending) { setEditRow(null); setAddRow(false); setFormData({}); setMsg(null) } }}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{addRow ? i18n.t("添加记录") : i18n.t("编辑记录")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {columns.map((col: string) => (
              <JsonField
                key={col}
                label={col}
                error={fieldIssues[col]}
                disabled={busy}
                value={formData[col] ?? ''}
                onChange={(v: string) => { setFormData((prev: Record<string, string>) => ({ ...prev, [col]: v })); setMsg(null) }}
              />
            ))}
          </div>
          {msg?.type === 'error' && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{msg.text}</p>{msg.details ? <details className="text-xs"><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><p className="mt-2 whitespace-pre-wrap break-words">{msg.details}</p></details> : null}</div>}
          <DialogFooter>
            <DialogClose asChild><Button variant="outline" size="sm" disabled={busy}>{i18n.t("取消")}</Button></DialogClose>
            <Button size="sm" disabled={busy || invalidDraft} onClick={() => handleSave(addRow)}><Save className="w-3.5 h-3.5 mr-1" />{i18n.t("保存")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
      {!readOnly && <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open && !gate.pending) setDeleteTarget(null) }}
        title={i18n.t("删除记录")}
        description={deleteTarget ? i18n.t("将删除 {0} 中 {1} 的记录。此操作无法撤销。", [tableName, primaryKeys.map(key => `${key}=${String(deleteTarget[key])}`).join('、')]) : undefined}
        variant="destructive"
        confirmLabel={i18n.t("删除")}
        onConfirm={confirmDelete}
      />}
    </div>
  )
}
