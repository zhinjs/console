import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  RefreshCw,
  SquareArrowOutUpRight,
  Wrench,
} from 'lucide-react'
import { Badge, Button, cn, ErrorAlert } from '@zhin.js/console-ui'
import { SlideOverDrawer } from '../../components/SlideOverDrawer'
import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import { agentSessionsPath, buildSessionKey } from '../../utils/agent-session'
import { apiFetch } from '../../utils/auth'
import { isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { ConversationTrace } from '../ConversationTrace'
import { useConversationTraces } from '../useConversationTraces'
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
import { conversationDiagnosticTarget } from './message-diagnostics.mjs'
import type { DiagnosticConversation, SidebarSelection } from './types'
import '../conversation-trace.css'

export type ChannelSelection = Extract<SidebarSelection, { type: 'channel' }>

export interface ConversationAiTraceDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  adapter: string
  endpointId: string
  endpoint?: { id: string; adapter: string }
  selection: ChannelSelection
  conversationName: string
  developerMode?: boolean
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
        {turns.map((turn) => {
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
              key={turn.turn_id}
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
        })}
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
}: ConversationAiTraceDrawerProps) {
  const i18n = useI18n()
  const [devModeFromStore] = useDeveloperMode()
  const isDeveloperMode = developerMode ?? devModeFromStore
  const connectionScope = useInboxCacheScope()
  const sessionKey = buildConversationTraceSessionKey(adapter, endpointId, selection)
  const target = conversationDiagnosticTarget(endpoint, selection, i18n.locale)
  const conversation = 'conversation' in target ? target.conversation : undefined
  const unavailableReason = 'reason' in target ? target.reason : undefined
  const [selectedTurn, setSelectedTurn] = useState('')

  useEffect(() => {
    setSelectedTurn('')
  }, [sessionKey, open])

  const traces = useConversationTraces(
    open && !unavailableReason ? sessionKey : '',
    connectionScope,
    open ? conversation : undefined,
  )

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
        ) : isDeveloperMode ? (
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
        )}
      </div>
    </SlideOverDrawer>
  )
}
