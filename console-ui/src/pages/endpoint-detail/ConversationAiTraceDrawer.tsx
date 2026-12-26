import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  MessageSquareOff,
  RefreshCw,
  SquareArrowOutUpRight,
  Wrench,
} from 'lucide-react'
import { Badge, Button, cn, ErrorAlert } from '@zhin.js/ui'
import { SlideOverDrawer } from '../../components/SlideOverDrawer'
import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { agentSessionsPath, buildSessionKey } from '../../utils/agent-session'
import { apiFetch } from '../../utils/auth'
import { pluginRpc } from '../../utils/plugin-rpc'
import { isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { ConversationTrace } from '../ConversationTrace'
import { useConversationTraces } from '../useConversationTraces'
import {
  REPLAY_LIST_METHOD,
  REPLAY_PERMISSION,
  foldReplayRows,
  isPermissionDenied,
  validateReplayList,
  type ReplayEntry,
  type ReplayRow,
} from '../bot-replay-model.mjs'
import {
  formatTraceMetric,
  readTraceDetail,
  traceFailure,
  traceFailureKind,
  traceQuery,
  traceStatus,
  traceUsage,
  type TraceDetail,
  type TraceFailureKind,
  type TraceTurn,
} from '../conversation-trace-model.mjs'
import {
  DECISIONS_QUERY_LIMIT,
  buildConversationDecisionsQuery,
  describeDecisionSummary,
  mergeTimelineItems,
} from './conversation-decisions-model.mjs'
import { conversationDiagnosticTarget } from './message-diagnostics.mjs'
import type { DiagnosticConversation, SidebarSelection } from './types'
import '../conversation-trace.css'

export type ChannelSelection = Extract<SidebarSelection, { type: 'channel' }>
export type DrawerFilter = 'all' | 'replies' | 'decisions'

export interface ConversationAiTraceDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  adapter: string
  endpointId: string
  endpoint?: { id: string; adapter: string }
  selection: ChannelSelection
  conversationName: string
  developerMode?: boolean
  initialFilter?: DrawerFilter
}

export function buildConversationTraceSessionKey(
  adapter: string,
  endpointId: string,
  selection: Pick<ChannelSelection, 'channelType' | 'id'>,
): string {
  return buildSessionKey(adapter, endpointId, selection.channelType, selection.id)
}

function isErrorStatus(status: string): boolean {
  return status === 'error' || status === 'failed' || status === 'aborted' || status === 'max_steps'
}

function isSuccessStatus(status: string): boolean {
  return status === 'completed' || status === 'ok' || status === 'success'
}

function outcomeVariant(code: string): 'outline' | 'secondary' | 'warning' | 'destructive' {
  if (code === 'allow') return 'outline'
  if (code === 'error') return 'destructive'
  if (code === 'deny') return 'warning'
  return 'secondary'
}

/** Human-readable tool list for a single turn in normal mode (no raw JSON payloads). */
function NormalModeTurnTools({
  turn,
  connectionScope,
  conversation,
}: {
  turn: TraceTurn
  connectionScope?: string
  conversation?: DiagnosticConversation
}) {
  const i18n = useI18n()
  const [state, setState] = useState<{
    detail: TraceDetail | null
    loading: boolean
    error: string | null
    errorKind: TraceFailureKind | null
  }>({ detail: null, loading: true, error: null, errorKind: null })

  useEffect(() => {
    if (!isInboxCacheScopeActive(connectionScope)) return
    const controller = new AbortController()
    let alive = true
    setState({ detail: null, loading: true, error: null, errorKind: null })
    void apiFetch(traceQuery('turn', turn.session_key, turn.turn_id, undefined, conversation), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!alive) return
        if (!response.ok) {
          setState({
            detail: null,
            loading: false,
            error: traceFailure(response.status),
            errorKind: traceFailureKind(response.status),
          })
          return
        }
        const body: unknown = await response.json()
        if (!alive) return
        const detail = readTraceDetail(body, turn.session_key, turn.turn_id, 'zh-CN', conversation)
        setState({ detail, loading: false, error: null, errorKind: null })
      })
      .catch((caught) => {
        if (!alive || controller.signal.aborted) return
        setState({
          detail: null,
          loading: false,
          error: caught instanceof Error ? caught.message : traceFailure(0),
          errorKind: 'other',
        })
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [turn.session_key, turn.turn_id, connectionScope, conversation])

  if (state.loading) {
    return <StatusState kind="loading" compact title={i18n.t("正在读取工具调用摘要…")} />
  }
  if (state.error) {
    return <ErrorAlert kind={state.errorKind ?? undefined} error={i18n.t(state.error)} />
  }
  const tools = state.detail?.tool_calls ?? []
  if (tools.length === 0) {
    return <p className="text-xs text-muted-foreground">{i18n.t("本回合未记录工具调用明细。")}</p>
  }

  return (
    <ul className="space-y-1.5" aria-label={i18n.t("工具调用摘要")}>
      {tools.map((tool, index) => {
        const failed = isErrorStatus(tool.status) || Boolean(tool.error)
        return (
          <li
            key={`${tool.tool_use_id}:${index}`}
            className="rounded-[var(--console-radius-2,8px)] bg-card px-2.5 py-2 text-xs space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground min-w-0">
                <Wrench className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{tool.tool_name}</span>
              </span>
              <span className={cn('shrink-0 text-[11px]', failed ? 'text-destructive' : 'text-muted-foreground')}>
                {traceStatus(tool.status, i18n.locale)}
                {tool.duration_ms === undefined ? '' : ` · ${(tool.duration_ms / 1000).toFixed(1)}s`}
              </span>
            </div>
            {tool.error ? (
              <p role="alert" className="text-[11px] text-destructive break-words">
                {tool.error}
              </p>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** Human-readable summary card for a single AI turn in normal mode. */
function NormalModeTurnCard({
  turn,
  timeFormatter,
  selectedTurn,
  onSelectTurn,
  connectionScope,
  conversation,
}: {
  turn: TraceTurn
  timeFormatter: Intl.DateTimeFormat
  selectedTurn: string
  onSelectTurn: (id: string) => void
  connectionScope?: string
  conversation?: DiagnosticConversation
}) {
  const i18n = useI18n()
  const models = [...new Set(turn.usage_calls?.map((call) => call.model).filter(Boolean) ?? [])]
  const tokensLabel = `${formatTraceMetric(traceUsage([turn]).totalTokens, i18n.locale)} tok`
  const durationLabel = turn.duration_ms === undefined ? null : `${(turn.duration_ms / 1000).toFixed(1)}s`
  const status = turn.termination.status
  const failed = isErrorStatus(status)
  const succeeded = isSuccessStatus(status)
  const expandable = turn.tool_calls > 0
  const expanded = expandable && selectedTurn === turn.turn_id

  return (
    <article
      data-drawer-item="turn"
      className="rounded-[var(--console-radius-4,16px)] bg-muted/40 p-3.5 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-medium text-foreground">
            {timeFormatter.format(turn.started_at)}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{models.join(' · ') || i18n.t("模型未记录")}</span>
          </div>
        </div>
        <Badge
          variant={failed ? 'destructive' : succeeded ? 'secondary' : 'outline'}
          className="shrink-0 inline-flex items-center gap-1 text-[11px]"
        >
          {failed ? (
            <AlertTriangle className="h-3 w-3" aria-hidden />
          ) : succeeded ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden />
          ) : null}
          {traceStatus(status, i18n.locale)}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Wrench className="h-3 w-3" aria-hidden />
          {turn.tool_calls > 0
            ? i18n.t("{0} 次工具调用", [turn.tool_calls])
            : i18n.t("无工具调用")}
        </span>
        {durationLabel ? (
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" aria-hidden />
            {durationLabel}
          </span>
        ) : null}
        <span>{tokensLabel}</span>
      </div>

      {failed && turn.termination.reason ? (
        <p role="alert" className="text-xs text-destructive break-words">
          {turn.termination.reason}
        </p>
      ) : null}

      {expandable ? (
        <div className="pt-0.5">
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-foreground/80 hover:text-foreground transition-colors"
            aria-expanded={expanded}
            onClick={() => onSelectTurn(expanded ? '' : turn.turn_id)}
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
            {expanded ? i18n.t("收起工具调用") : i18n.t("查看调用的工具")}
          </button>
          {expanded ? (
            <div className="mt-2">
              <NormalModeTurnTools
                turn={turn}
                connectionScope={connectionScope}
                conversation={conversation}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

/** Human-readable ambient/gate decision card explaining why AI replied or stayed quiet. */
export function ConversationDecisionCard({
  entry,
  timeFormatter,
  developerMode = false,
}: {
  entry: ReplayEntry
  timeFormatter: Intl.DateTimeFormat
  developerMode?: boolean
}) {
  const i18n = useI18n()
  const summary = describeDecisionSummary(entry, i18n.locale)

  return (
    <article
      data-drawer-item="decision"
      className="rounded-[var(--console-radius-4,16px)] border border-border/60 bg-card/60 p-3.5 space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-medium text-foreground">
            {timeFormatter.format(summary.view.at)}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <MessageSquareOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate font-medium text-foreground/90">{summary.view.kind}</span>
          </div>
        </div>
        <Badge
          variant={outcomeVariant(summary.view.outcomeCode)}
          className="shrink-0 text-[11px]"
        >
          {summary.view.outcome}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground">
        <span>{summary.headline}</span>
        {summary.tags.map((tag) => (
          <Badge key={tag} variant="outline" className="text-[11px]">
            {tag}
          </Badge>
        ))}
      </div>

      {summary.view.detail ? (
        <p className="text-xs text-muted-foreground break-words">{summary.view.detail}</p>
      ) : null}

      {summary.foldedLabels.length > 0 ? (
        <p
          className="text-xs text-muted-foreground"
          title={summary.foldedCodes.join('\n')}
        >
          {i18n.t('随后：{0}', [summary.foldedLabels.join(i18n.t('、'))])}
        </p>
      ) : null}

      {summary.facts.length > 0 ? (
        <p className="text-xs text-muted-foreground break-words" data-judge-facts="">
          {summary.facts.join(' · ')}
        </p>
      ) : null}

      {developerMode ? (
        <div className="font-mono text-[11px] text-muted-foreground break-all">
          {summary.view.code}
        </div>
      ) : null}
    </article>
  )
}

/** Consumer-friendly AI execution turn summary list (used when developerMode is off). */
export function NormalModeTurnList({
  turns,
  loading,
  error,
  errorKind,
  refresh,
  selectedTurn,
  onSelectTurn,
  connectionScope,
  conversation,
}: {
  turns: TraceTurn[]
  loading: boolean
  error: string | null
  errorKind?: TraceFailureKind | null
  refresh: () => void
  selectedTurn: string
  onSelectTurn: (id: string) => void
  connectionScope?: string
  conversation?: DiagnosticConversation
}) {
  const i18n = useI18n()
  const timeFormatter = new Intl.DateTimeFormat(i18n.locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  return (
    <section className="space-y-3" aria-label={i18n.t("AI 执行摘要")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {i18n.t("最近 {0} 次 AI 执行", [turns.length])}
        </span>
        <Button variant="ghost" size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className={cn('h-3.5 w-3.5 mr-1', loading && 'animate-spin')} aria-hidden />
          {i18n.t("刷新")}
        </Button>
      </div>

      {error ? <ErrorAlert kind={errorKind ?? undefined} error={i18n.t(error)} onRetry={refresh} /> : null}

      {loading && !turns.length ? (
        <StatusState kind="loading" compact title={i18n.t("正在读取 AI 执行记录…")} />
      ) : !error && !turns.length ? (
        <StatusState
          kind="empty"
          compact
          title={i18n.t("本会话暂无 AI 执行记录")}
          description={i18n.t("当 AI 在此会话中回复或调用工具后，执行摘要会显示在这里。")}
        />
      ) : null}

      <div className="space-y-2.5">
        {turns.map((turn) => (
          <NormalModeTurnCard
            key={turn.turn_id}
            turn={turn}
            timeFormatter={timeFormatter}
            selectedTurn={selectedTurn}
            onSelectTurn={onSelectTurn}
            connectionScope={connectionScope}
            conversation={conversation}
          />
        ))}
      </div>
    </section>
  )
}

export function ConversationDecisionsList({
  entries,
  loading,
  error,
  denied,
  refresh,
  developerMode = false,
}: {
  entries: ReplayEntry[]
  loading: boolean
  error: string | null
  denied: boolean
  refresh: () => void
  developerMode?: boolean
}) {
  const i18n = useI18n()
  const timeFormatter = new Intl.DateTimeFormat(i18n.locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  if (denied) {
    return <StatusState kind="forbidden" compact permissions={[REPLAY_PERMISSION]} />
  }

  return (
    <section className="space-y-3" aria-label={i18n.t("判定与未回复")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {i18n.t("最近 {0} 条判定记录", [entries.length])}
        </span>
        <Button variant="ghost" size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className={cn('h-3.5 w-3.5 mr-1', loading && 'animate-spin')} aria-hidden />
          {i18n.t("刷新")}
        </Button>
      </div>

      {error ? <ErrorAlert error={error} onRetry={refresh} /> : null}

      {loading && !entries.length ? (
        <StatusState kind="loading" compact title={i18n.t("正在读取判定记录…")} />
      ) : !error && !entries.length ? (
        <StatusState
          kind="empty"
          compact
          title={i18n.t("本会话暂无判定记录")}
          description={i18n.t("机器人在此会话中判断是否插话、是否被门槛拦截时，原因会记录在这里。")}
        />
      ) : null}

      <div className="space-y-2.5">
        {entries.map((entry) => (
          <ConversationDecisionCard
            key={entry.row.id}
            entry={entry}
            timeFormatter={timeFormatter}
            developerMode={developerMode}
          />
        ))}
      </div>
    </section>
  )
}

export function ConversationAiTraceDrawer({
  open,
  onOpenChange,
  adapter,
  endpointId,
  endpoint,
  selection,
  conversationName,
  developerMode,
  initialFilter = 'all',
}: ConversationAiTraceDrawerProps) {
  const i18n = useI18n()
  const [devModeFromStore] = useDeveloperMode()
  const isDeveloperMode = developerMode ?? devModeFromStore
  const connectionScope = useInboxCacheScope()
  const access = useConsoleAccess()
  const canReadDecisions = hasConsolePermission(REPLAY_PERMISSION, access)
  const sessionKey = buildConversationTraceSessionKey(adapter, endpointId, selection)
  const target = conversationDiagnosticTarget(endpoint, selection, i18n.locale)
  const conversation = 'conversation' in target ? target.conversation : undefined
  const unavailableReason = 'reason' in target ? target.reason : undefined
  const [selectedTurn, setSelectedTurn] = useState('')
  const [filter, setFilter] = useState<DrawerFilter>(initialFilter)
  const [decisionsState, setDecisionsState] = useState<{
    rows: ReplayRow[]
    loading: boolean
    error: string | null
    denied: boolean
  }>({ rows: [], loading: false, error: null, denied: false })
  const [decisionsRevision, setDecisionsRevision] = useState(0)

  useEffect(() => {
    setSelectedTurn('')
    setFilter(initialFilter)
  }, [sessionKey, open, initialFilter])

  const traces = useConversationTraces(
    open && !unavailableReason ? sessionKey : '',
    connectionScope,
    open ? conversation : undefined,
  )

  const refreshDecisions = useCallback(() => {
    setDecisionsRevision((v) => v + 1)
  }, [])

  useEffect(() => {
    if (!open || unavailableReason || !isInboxCacheScopeActive(connectionScope)) return
    if (!canReadDecisions) {
      setDecisionsState({ rows: [], loading: false, error: null, denied: true })
      return
    }
    const controller = new AbortController()
    let alive = true
    setDecisionsState((prev) => ({ ...prev, loading: true, error: null, denied: false }))
    const query = buildConversationDecisionsQuery(adapter, selection, DECISIONS_QUERY_LIMIT)
    void pluginRpc<unknown>('root', REPLAY_LIST_METHOD, query, { signal: controller.signal })
      .then((data) => {
        if (!alive) return
        const validated = validateReplayList(data, i18n.locale)
        setDecisionsState({ rows: validated.items, loading: false, error: null, denied: false })
      })
      .catch((caught) => {
        if (!alive || controller.signal.aborted) return
        if (isPermissionDenied(caught)) {
          setDecisionsState({ rows: [], loading: false, error: null, denied: true })
        } else {
          setDecisionsState((prev) => ({
            ...prev,
            loading: false,
            error: caught instanceof Error ? caught.message : i18n.t("读取判定记录失败。"),
          }))
        }
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [open, unavailableReason, connectionScope, canReadDecisions, adapter, selection.channelType, selection.id, i18n.locale, decisionsRevision])

  const foldedDecisions = useMemo(() => foldReplayRows(decisionsState.rows), [decisionsState.rows])
  const timelineItems = useMemo(
    () => mergeTimelineItems(traces.turns, foldedDecisions),
    [traces.turns, foldedDecisions],
  )
  const timeFormatter = useMemo(
    () => new Intl.DateTimeFormat(i18n.locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    [i18n.locale],
  )

  const refreshAll = () => {
    void traces.refresh()
    if (canReadDecisions) refreshDecisions()
  }

  const filterChips: Array<{ id: DrawerFilter; label: string; count?: number }> = [
    { id: 'all', label: i18n.t("全部"), count: traces.turns.length + foldedDecisions.length },
    { id: 'replies', label: i18n.t("AI 回复"), count: traces.turns.length },
    { id: 'decisions', label: i18n.t("判定与未回复"), count: canReadDecisions ? foldedDecisions.length : undefined },
  ]

  return (
    <SlideOverDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={i18n.t("AI 执行记录")}
      description={conversationName}
      widthClassName="sm:max-w-xl"
    >
      <div className="space-y-4">
        {isDeveloperMode ? (
          <div className="rounded-[var(--console-radius-4,16px)] bg-muted/45 p-3.5 space-y-2.5 text-xs">
            <div className="space-y-1">
              <div className="font-medium text-foreground">{i18n.t("会话标识（sessionKey）")}</div>
              <code className="block font-mono break-all text-muted-foreground select-all">
                {sessionKey}
              </code>
            </div>
            <div>
              <Button variant="secondary" size="sm" asChild>
                <Link to={agentSessionsPath(sessionKey)} onClick={() => onOpenChange(false)}>
                  <SquareArrowOutUpRight className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                  {i18n.t("在会话与分支检查器中打开")}
                </Link>
              </Button>
            </div>
          </div>
        ) : null}

        {!isInboxCacheScopeActive(connectionScope) ? (
          <StatusState kind="empty" compact title={i18n.t("请先连接 Host 后查看 AI 执行记录")} />
        ) : unavailableReason ? (
          <p role="status" className="text-sm text-muted-foreground">{unavailableReason}</p>
        ) : (
          <>
            <div
              role="tablist"
              aria-label={i18n.t("筛选 AI 记录类型")}
              className="flex flex-wrap items-center gap-1.5"
            >
              {filterChips.map((chip) => {
                const active = filter === chip.id
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(chip.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/50 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{chip.label}</span>
                    {chip.count !== undefined ? (
                      <span className="tabular-nums opacity-80">{chip.count}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {filter === 'decisions' ? (
              <ConversationDecisionsList
                entries={foldedDecisions}
                loading={decisionsState.loading}
                error={decisionsState.error}
                denied={!canReadDecisions || decisionsState.denied}
                refresh={refreshDecisions}
                developerMode={isDeveloperMode}
              />
            ) : filter === 'replies' ? (
              isDeveloperMode ? (
                <ConversationTrace
                  turns={traces.turns}
                  revision={traces.revision}
                  loading={traces.loading}
                  error={traces.error}
                  errorKind={traces.errorKind}
                  refresh={() => void traces.refresh()}
                  selectedTurn={selectedTurn}
                  onSelectTurn={setSelectedTurn}
                  connectionScope={connectionScope}
                  conversation={conversation}
                />
              ) : (
                <NormalModeTurnList
                  turns={traces.turns}
                  loading={traces.loading}
                  error={traces.error}
                  errorKind={traces.errorKind}
                  refresh={() => void traces.refresh()}
                  selectedTurn={selectedTurn}
                  onSelectTurn={setSelectedTurn}
                  connectionScope={connectionScope}
                  conversation={conversation}
                />
              )
            ) : isDeveloperMode ? (
              <div className="space-y-4">
                <ConversationTrace
                  turns={traces.turns}
                  revision={traces.revision}
                  loading={traces.loading}
                  error={traces.error}
                  errorKind={traces.errorKind}
                  refresh={refreshAll}
                  selectedTurn={selectedTurn}
                  onSelectTurn={setSelectedTurn}
                  connectionScope={connectionScope}
                  conversation={conversation}
                />
                {canReadDecisions && !decisionsState.denied && (foldedDecisions.length > 0 || decisionsState.error) ? (
                  <ConversationDecisionsList
                    entries={foldedDecisions}
                    loading={decisionsState.loading}
                    error={decisionsState.error}
                    denied={false}
                    refresh={refreshDecisions}
                    developerMode
                  />
                ) : null}
              </div>
            ) : (
              <section className="space-y-3" aria-label={i18n.t("AI 执行与判定时间线")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {foldedDecisions.length > 0
                      ? i18n.t("最近 {0} 次 AI 执行 · {1} 条判定", [traces.turns.length, foldedDecisions.length])
                      : i18n.t("最近 {0} 次 AI 执行", [traces.turns.length])}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={refreshAll}
                    disabled={traces.loading || decisionsState.loading}
                  >
                    <RefreshCw
                      className={cn('h-3.5 w-3.5 mr-1', (traces.loading || decisionsState.loading) && 'animate-spin')}
                      aria-hidden
                    />
                    {i18n.t("刷新")}
                  </Button>
                </div>

                {traces.error ? (
                  <ErrorAlert kind={traces.errorKind ?? undefined} error={i18n.t(traces.error)} onRetry={refreshAll} />
                ) : null}
                {decisionsState.error ? (
                  <ErrorAlert error={decisionsState.error} onRetry={refreshDecisions} />
                ) : null}

                {(traces.loading || decisionsState.loading) && timelineItems.length === 0 ? (
                  <StatusState kind="loading" compact title={i18n.t("正在读取 AI 执行记录…")} />
                ) : !traces.error && !decisionsState.error && timelineItems.length === 0 ? (
                  <StatusState
                    kind="empty"
                    compact
                    title={i18n.t("本会话暂无 AI 执行记录")}
                    description={i18n.t("当 AI 在此会话中回复、调用工具或判定是否插话后，记录会显示在这里。")}
                  />
                ) : null}

                <div className="space-y-2.5">
                  {timelineItems.map((item) =>
                    item.kind === 'turn' ? (
                      <NormalModeTurnCard
                        key={item.key}
                        turn={item.turn}
                        timeFormatter={timeFormatter}
                        selectedTurn={selectedTurn}
                        onSelectTurn={setSelectedTurn}
                        connectionScope={connectionScope}
                        conversation={conversation}
                      />
                    ) : (
                      <ConversationDecisionCard
                        key={item.key}
                        entry={item.entry}
                        timeFormatter={timeFormatter}
                      />
                    ),
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </SlideOverDrawer>
  )
}
