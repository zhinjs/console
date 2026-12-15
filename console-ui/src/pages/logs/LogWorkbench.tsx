import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import { useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  Circle,
  Copy,
  Download,
  Filter,
  Info,
  Layers,
  MoreHorizontal,
  X,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react'
import { selectedHistoryEntry } from './history-model.mjs'
import { Badge, Button, Checkbox, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, ErrorAlert, Input, ListItemButton, SelectField, StatCard, StatGrid } from '@zhin.js/console-ui'
import './disclosure.css'

export interface LogEntry {
  id: string | number
  level: string
  message: string
  timestamp: string
  source: string
}

export interface LogStats {
  total: number
  byLevel: Record<string, number>
  oldestTimestamp: string | null
}

export interface LogWorkbenchState {
  loading: boolean
  source: string
  page: number
  pageSize: number
  total: number | null
  totalPages: number | null
  sources: {source:string;count:number}[]
  logs: LogEntry[]
  stats: LogStats | null
  level: 'all' | 'debug' | 'info' | 'warn' | 'error'
  query: string
  autoScroll: boolean
  error: string | null
  logsKnown: boolean
  canManage: boolean
  readOnly: boolean
}

export interface LogWorkbenchActions {
  selectSource(source:string):void
  changePage(page:number):void
  changePageSize(size:number):void
  selectLevel(level: string): void
  changeQuery(query: string): void
  changeAutoScroll(enabled: boolean): void
  refresh(): void
  retry(): void
  clearAll(): void
  cleanup(days?: number, maxRecords?: number): void
}

interface LogWorkbenchProps {
  state: LogWorkbenchState
  actions: LogWorkbenchActions
  endRef: RefObject<HTMLDivElement | null>
}

const LEVEL_META = {
  debug: { label: 'Debug', icon: Circle, className: 'is-debug' },
  info: { label: 'Info', icon: Info, className: 'is-info' },
  warn: { label: 'Warn', icon: AlertTriangle, className: 'is-warn' },
  error: { label: 'Error', icon: XCircle, className: 'is-error' },
} as const

type KnownLogLevel = keyof typeof LEVEL_META
const OVERVIEW_LEVELS = ['info', 'warn', 'error'] as const

export function getLevelMeta(level: string) {
  return LEVEL_META[level as KnownLogLevel] ?? {
    label: level ? level.toUpperCase() : 'UNKNOWN',
    icon: Circle,
    className: 'is-debug',
  }
}

export function formatLogLine(log: LogEntry): string {
  return `[${log.timestamp}] [${log.level}] ${log.source ? `${log.source} ` : ''}${log.message}`
}

export function LogWorkbench({ state, actions, endRef }: LogWorkbenchProps) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [selection, setSelection] = useState<LogEntry | null>(null)
  const [copyRecentState, setCopyRecentState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const selected = selection ? selectedHistoryEntry(state.logs,selection) : null
  const logEntries = state.logs.map(log => ({log,id:String(log.id)}))
  const selectedOnPage = selected ? state.logs.some(log => String(log.id) === String(selected.id)) : false
  const sourceCounts = state.sources
  const levelCount = (level: KnownLogLevel) => state.stats?.byLevel[level] ?? 0
  const visibleTotal = state.logs.length
  const visibleLevels: KnownLogLevel[] = developerMode || state.level === 'debug'
    ? ['debug', 'info', 'warn', 'error']
    : ['info', 'warn', 'error']

  const handleCopyRecentLogs = async () => {
    if (state.logs.length === 0) return
    const text = state.logs.map(formatLogLine).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopyRecentState('copied')
      window.setTimeout(() => setCopyRecentState('idle'), 2000)
    } catch {
      setCopyRecentState('failed')
    }
  }

  const handleExportLogs = () => {
    if (state.logs.length === 0) return
    const text = state.logs.map(formatLogLine).join('\n')
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `zhin-logs-${stamp}.log`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="console-log-workbench" aria-label={i18n.t("日志诊断工作台")}>
      <div className="console-log-sticky-head">
        {state.stats && state.stats.total > 0 ? (
          <div className="console-severity-strip" aria-hidden="true">
            <span style={{ width: `${(levelCount('info') / state.stats.total) * 100}%`, background: 'hsl(var(--muted-foreground) / 0.45)' }} />
            <span style={{ width: `${(levelCount('warn') / state.stats.total) * 100}%`, background: 'hsl(var(--warning-fill))' }} />
            <span style={{ width: `${(levelCount('error') / state.stats.total) * 100}%`, background: 'hsl(var(--destructive-fill))' }} />
            <span style={{ width: `${(levelCount('debug') / state.stats.total) * 100}%`, background: 'hsl(var(--muted-foreground) / 0.2)' }} />
          </div>
        ) : null}

        {/* Compact inline level filter pills — replaces bulky 140px KPI card wall */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 px-3.5 py-2" role="group" aria-label={i18n.t("日志概况")}>
          <button
            type="button"
            onClick={() => actions.selectLevel('all')}
            aria-pressed={state.level === 'all'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer tabular-nums ${
              state.level === 'all'
                ? 'border-[#0891B2]/40 bg-[#ECFEFF] text-[#0891B2] dark:border-cyan-400/40 dark:bg-cyan-400/15 dark:text-cyan-300'
                : 'border-border/80 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{i18n.t("总日志")}</span>
            <strong className="font-semibold">{state.stats?.total ?? '—'}</strong>
          </button>
          {OVERVIEW_LEVELS.map((level) => {
            const meta = LEVEL_META[level]
            const Icon = meta.icon
            const count = levelCount(level)
            const active = state.level === level
            const toneClass = level === 'error' && count > 0
              ? active
                ? 'border-destructive/50 bg-destructive/10 text-destructive'
                : 'border-destructive/25 bg-card text-destructive hover:bg-destructive/5'
              : level === 'warn' && count > 0
                ? active
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-amber-500/25 bg-card text-amber-700 dark:text-amber-300 hover:bg-amber-500/5'
                : active
                  ? 'border-[#0891B2]/40 bg-[#ECFEFF] text-[#0891B2] dark:border-cyan-400/40 dark:bg-cyan-400/15 dark:text-cyan-300'
                  : 'border-border/80 bg-card text-muted-foreground hover:text-foreground'
            return (
              <button
                key={level}
                type="button"
                onClick={() => actions.selectLevel(level)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer tabular-nums ${toneClass}`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{meta.label}</span>
                <strong className="font-semibold">{state.stats ? levelCount(level) : '—'}</strong>
              </button>
            )
          })}
          {state.stats?.oldestTimestamp ? (
            <span className="ml-auto hidden text-[11px] text-muted-foreground tabular-nums md:inline">
              {i18n.t("最早 {0}", [new Date(state.stats.oldestTimestamp).toLocaleString(i18n.locale)])}
            </span>
          ) : null}
        </div>

        <div className="console-log-toolbar gap-2">
          <div className="relative min-w-[14rem] flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label={i18n.t("搜索日志消息或来源")} placeholder={i18n.t("搜索消息、来源…")} value={state.query} onChange={(event) => actions.changeQuery(event.target.value)} className="pl-10" />
          </div>
          <SelectField value={state.level} onValueChange={actions.selectLevel} className="w-32" aria-label={i18n.t("日志级别")}
            options={[{ value: 'all', label: i18n.t("所有级别") }, ...visibleLevels.map(value => ({ value, label: LEVEL_META[value].label }))]} />
          <label className="console-log-autoscroll">
            <Checkbox checked={state.autoScroll} onCheckedChange={(checked) => actions.changeAutoScroll(checked === true)} />
            <span>{i18n.t("跟随最新")}</span>
          </label>
          <div className="console-log-toolbar-actions">
            <Button variant="ghost" size="sm" onClick={actions.refresh}><RefreshCw />{i18n.t("刷新")}</Button>
            <Button variant="secondary" size="sm" disabled={state.logs.length === 0} onClick={() => { void handleCopyRecentLogs() }}>
              <Copy />
              {copyRecentState === 'copied' ? i18n.t("已复制最近日志") : i18n.t("复制最近日志")}
            </Button>
            <Button variant="secondary" size="sm" disabled={state.logs.length === 0} onClick={handleExportLogs}>
              <Download />
              {i18n.t("导出日志")}
            </Button>
            <Button variant="secondary" size="sm" aria-expanded={sourcesOpen} aria-controls="log-source-directory" onClick={() => setSourcesOpen(open => !open)}><Filter />{state.source ? i18n.t("来源：{0}", [state.source]) : i18n.t("来源筛选")}</Button>
            {!state.readOnly ? <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" disabled={!state.canManage} aria-label={i18n.t("日志维护操作")}><MoreHorizontal />{i18n.t("维护")}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>{i18n.t("日志维护")}</DropdownMenuLabel>
                <DropdownMenuItem disabled={!state.canManage} onSelect={() => actions.cleanup(7)}>{i18n.t("清理 7 天前的日志")}</DropdownMenuItem>
                <DropdownMenuItem disabled={!state.canManage} onSelect={() => actions.cleanup(undefined, 5000)}>{i18n.t("仅保留最近 5000 条")}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!state.canManage} className="text-destructive" onSelect={actions.clearAll}>{i18n.t("清空全部日志")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu> : null}
          </div>
        </div>
      </div>

      <div className={cn("console-log-layout console-log-layout--disclosure", sourcesOpen && "has-sources", selection && "has-inspector")}>
        {sourcesOpen ? <aside id="log-source-directory" className="console-log-sources" aria-label={i18n.t("来源聚合")}>
          <header><span className="console-eyebrow">{i18n.t("全部历史来源（按级别与搜索筛选）")}</span><small>{state.logsKnown ? i18n.t("{0} 个来源", [sourceCounts.length]) : '—'}</small></header>
          <ListItemButton type="button" className={!state.source ? 'is-selected' : undefined} onClick={() => actions.selectSource('')}>
            <span>{i18n.t("全部来源")}</span><strong>{state.logsKnown ? sourceCounts.reduce((sum,row)=>sum+row.count,0) : '—'}</strong>
          </ListItemButton>
          {state.source && !sourceCounts.some(row=>row.source === state.source) ? <ListItemButton type="button" className="is-selected" onClick={()=>actions.selectSource('')}><span>{i18n.t("当前来源：")}{state.source} {i18n.t(" · 清除")}</span></ListItemButton> : null}
          {sourceCounts.map(({source, count}) => (
            <ListItemButton key={source} type="button" disabled={!source} className={state.source === source ? 'is-selected' : undefined} onClick={() => actions.selectSource(source)} title={source}>
              <span>{source || i18n.t("未标注来源")}</span><strong>{state.logsKnown ? count : '—'}</strong>
            </ListItemButton>
          ))}
        </aside> : null}

        <section className="console-log-stream" aria-labelledby="log-stream-title">
          <header>
            <div><h2 id="log-stream-title">{i18n.t("历史事件")}</h2></div>
            <Badge variant="outline">{i18n.t("本页 ")}{state.logsKnown ? visibleTotal : '—'} {i18n.t(" 条")}</Badge>
          </header>
          <div className="console-log-stream-body">
            <div ref={endRef} />
            {state.loading && !state.logsKnown ? <StatusState kind="loading" compact title={i18n.t("正在读取日志历史…")} /> : state.error ? (
              <ErrorAlert error={state.error} onRetry={actions.retry} />
            ) : state.logs.length === 0 ? (
              <EmptyState illustration="logs" title={i18n.t("当前筛选没有日志")} description={i18n.t("日志到达后会自动出现在此处。")} />
            ) : (
              logEntries.map(({ log, id }) => {
                const meta = getLevelMeta(log.level)
                const Icon = meta.icon
                return (
                  <ListItemButton key={id} type="button" className={cn('console-log-event', meta.className, id === String(selected?.id) && 'is-selected')} aria-pressed={id === String(selected?.id)} onClick={() => setSelection(log)}>
                    <span className="console-log-event-icon"><Icon /></span>
                    <span className="console-log-event-body">
                      <span><time>{formatLogTime(log.timestamp, undefined, i18n.locale)}</time><code>{log.source || 'runtime'}</code></span>
                      <strong>{log.message}</strong>
                    </span>
                    <ArrowRight className="console-log-event-arrow" />
                  </ListItemButton>
                )
              })
            )}
          </div>
          <nav className="console-log-pagination" aria-label={i18n.t("日志历史分页")}>
            <Button variant="secondary" size="sm" disabled={state.loading || !state.logsKnown || state.page <= 1} onClick={()=>actions.changePage(state.page-1)}>{i18n.t("上一页")}</Button>
            <span className="console-log-page-summary" aria-live="polite">{state.logsKnown ? i18n.t("第 {0} / {1} 页 · 筛选结果 {2} 条", [state.page, state.totalPages, state.total]) : i18n.t("分页总数暂时未知")}</span>
            <SelectField aria-label={i18n.t("每页日志条数")} value={String(state.pageSize)} onValueChange={value => actions.changePageSize(Number(value))}
              options={[50, 100, 200].map(size => ({ value: String(size), label: <>{i18n.t("每页 ")}{size} {i18n.t(" 条")}</> }))} />
            <Button variant="secondary" size="sm" disabled={state.loading || !state.logsKnown || state.page >= (state.totalPages ?? 1)} onClick={()=>actions.changePage(state.page+1)}>{i18n.t("下一页")}</Button>
          </nav>
        </section>

        {selected ? <LogInspector key={String(selected.id)} log={selected} offPage={!selectedOnPage} developerMode={developerMode} onFilterSource={actions.selectSource} onClose={() => setSelection(null)} /> : null}
      </div>
    </section>
  )
}

export function LogInspector({ log, offPage, developerMode = false, onFilterSource, onClose }: { log: LogEntry | null; offPage:boolean; developerMode?: boolean; onFilterSource(source: string): void; onClose(): void }) {
  const i18n = useI18n()
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  if (!log) {
    return <aside className="console-log-inspector is-empty" aria-label={i18n.t("事件 Inspector")}><EmptyState compact illustration="record" title={i18n.t("选择一条事件")} description={i18n.t("完整时间、来源与诊断动作会显示在这里。")} /></aside>
  }
  const meta = getLevelMeta(log.level)
  const Icon = meta.icon
  const line = formatLogLine(log)
  const runtimeFilter = encodeURIComponent(log.source || log.message.slice(0, 80))
  return (
    <aside className="console-log-inspector" aria-label={i18n.t("事件 Inspector")}>
      <header>
        <div className="flex items-center justify-between gap-2"><span className="console-eyebrow">{i18n.t("事件详情")}</span><Button variant="ghost" size="sm" aria-label={i18n.t("关闭事件详情")} onClick={onClose}><X /></Button></div>
        <div><span className={cn('console-log-inspector-level', meta.className)}><Icon />{meta.label}</span><time>{formatLogTime(log.timestamp, true, i18n.locale)}</time></div>
        <h3>{log.message}</h3>
      </header>
      {offPage ? <p role="status">{i18n.t("所选事件不在当前页或当前筛选中；下方保留该事件快照。")}</p> : null}
      {developerMode ? (
        <details>
          <summary>{i18n.t("技术字段")}</summary>
          <dl>
          <div><dt>source</dt><dd>{log.source || 'runtime'}</dd></div>
          <div><dt>timestamp</dt><dd>{log.timestamp}</dd></div>
          <div><dt>level</dt><dd>{log.level}</dd></div>
          </dl>
        </details>
      ) : null}
      <div className="console-log-inspector-actions">
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(line)
              setCopyState('copied')
            } catch {
              setCopyState('failed')
            }
          }}
        ><Copy />{copyState === 'copied' ? i18n.t("已复制") : i18n.t("复制事件")}</Button>
        {log.source ? <Button size="sm" variant="secondary" onClick={() => onFilterSource(log.source)}><Filter />{i18n.t("仅看此来源")}</Button> : null}
        {developerMode ? <Button size="sm" variant="ghost" asChild><Link to={`/introspection?tab=commands&filter=${runtimeFilter}`}>{i18n.t("在能力目录中搜索来源名称")}<ArrowRight /></Link></Button> : null}
      </div>
      {copyState === 'failed' ? <p className="console-log-copy-error" role="status">{i18n.t("浏览器拒绝了剪贴板访问，请展开原始事件后手动复制。")}</p> : null}
      {developerMode || copyState === 'failed' ? (
        <details>
          <summary>{i18n.t("原始事件")}</summary>
          <pre>{line}</pre>
        </details>
      ) : null}
    </aside>
  )
}

export function formatLogTime(timestamp: string, complete = false, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp
  return complete ? date.toLocaleString(locale) : date.toLocaleTimeString(locale, { hour12: false })
}
