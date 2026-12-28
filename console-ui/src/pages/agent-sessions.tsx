import { useI18n } from '../i18n'
import { isPersonalSessionKey } from './personal-session-model.mjs'
import { PersonalSessionPanel } from './PersonalSessionPanel'
import { ConversationHistory } from './ConversationHistory'
import { ConversationTrace } from './ConversationTrace'
import { useConversationTraces } from './useConversationTraces'
import './conversation-trace.css'
import type { DiagnosticConversation } from './endpoint-detail/types'
import './agent-sessions.css'
import { Alert, AlertDescription, Badge, Button, cn, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, ErrorAlert, PageHeader, SelectField, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@zhin.js/ui'
import { SessionMessageDetails } from './SessionMessageDetails'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle, History, Loader2, MessageSquare, MessagesSquare, MoreHorizontal, AlertTriangle, X } from 'lucide-react'
import { apiFetch } from '../utils/auth'
import { isLikelySessionKey, parseSessionKeyFromQuery, parseImSessionKey } from '../utils/agent-session'
import { isKeyOnlySessionKey, scheduleIdOfKey, sessionLabel } from '../utils/session-label.mjs'
import { loadAgentSessionHistory, pushAgentSessionHistory } from '../utils/agent-session-history'
import { AgentSessionPicker } from '../components/AgentSessionPicker'
import { StatusState } from '../components/StatusState'
import { CONSOLE_REST } from '../contracts/zhin-console'
import { CONSOLE_PATHS } from '../console-routes.mjs'
import { featureUnavailableState } from '../utils/feature-disabled.mjs'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { httpRouteAccess } from '../utils/http-permission.mjs'
import { sessionsPageDescription } from './agent-sessions-description.mjs'
import { permissionLabel } from './access/access-model.mjs'
import { readRecentSessions, recentSessionInScope, recentSessionsPending, sessionsNeedingGroupNames, summarizeRecentSessions, withGroupNames, type RecentSession, type RecentSessionSummary } from './agent-session-recent.mjs'
import { useAmbientGroupCatalog } from './AmbientGroupPicker'
import { groupNamesFromCatalog } from './ambient-group-picker-model.mjs'
import { sessionChats, sessionConversationScope, sessionKeyInScope, type SessionChat } from './scope/records-model.mjs'
import { readScopeFilterParams } from './insights/scope-filter.mjs'
import { scopeHref, scopeIdentity } from '../scope/scope-tree.mjs'
import { useDeveloperMode } from '../hooks/useDeveloperMode'

const RECENT_SESSIONS_PATH = '/api/agent/trace-archive/sessions'

interface TreePoint {
  index: number
  messageId: number
  preview: string
  parentMessageId?: number | null
  activePath?: boolean
}

interface SessionTree {
  connectionScope?: string
  sessionKey: string
  sessionId: string
  activeLeafMessageId: number | null
  points: TreePoint[]
}

export default function AgentSessionsPage() {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const readOnly = !hasConsolePermission('endpoint.operate')
  // 「从这里继续」 sends POST /agent/sessions/<key>/leaf: allowed exactly when the Host allows it
  // (agent.configure in protocol 1.10), not by endpoint.operate (#64 session-leaf-permission-mismatch).
  const leafAccess = httpRouteAccess('POST', '/agent/sessions/_/leaf', name => hasConsolePermission(name))
  const canSwitchLeaf = leafAccess.allowed
  const scope = useInboxCacheScope()
  const [searchParams, setSearchParams] = useSearchParams()
  const sessionKeyFromUrl = parseSessionKeyFromQuery(searchParams.get('sessionKey'))
  // `?adapter=&endpoint=&conversation=` (the shared scope parameters, e.g. from an object page's
  // 记录 tab): only that scope's sessions.
  const scopeFilter = readScopeFilterParams(searchParams)
  const clearScopeFilter = () => setSearchParams(previous => { const next = new URLSearchParams(previous); for (const key of ['adapter', 'endpoint', 'conversation']) next.delete(key); return next }, { replace: true })
  const [sessionKey, setSessionKey] = useState(sessionKeyFromUrl)
  const [directoryOpen, setDirectoryOpen] = useState(!sessionKeyFromUrl)
  const selectedKey = isLikelySessionKey(sessionKeyFromUrl) ? sessionKeyFromUrl : ''
  const [resolvedConversation, setResolvedConversation] = useState<{ identity: string; conversation?: DiagnosticConversation; error?: string; errorKind?: '404' | '503' | 'other'; retry?: () => void } | null>(null)
  const resolved = resolvedConversation?.identity === JSON.stringify([scope, selectedKey]) ? resolvedConversation : null
  const personal = isPersonalSessionKey(selectedKey)
  // Hashed keys (个人会话、群聊 scene-task) and `schedule:<id>` carry no conversation address: their
  // turns are read by key, and their conversation by the chat those turns recorded as their origin
  // (`chats` below), under the same Host permission as opening that chat itself.
  // They always open directly on 「执行过程」(trace) so users never land on an empty 「对话」 state.
  const keyOnly = isKeyOnlySessionKey(selectedKey)
  const [viewChoice, setViewChoice] = useState<{ keyOnly: boolean; sessionKey: string; view: string; opened: boolean } | null>(null)
  const view = keyOnly
    ? (viewChoice?.sessionKey === selectedKey ? viewChoice.view : 'trace')
    : (viewChoice?.keyOnly === false ? viewChoice.view : 'conversation')
  // A key-only session's chat is read once 「对话」 is opened, then stays mounted (loaded pages, scroll).
  const chatOpened = !keyOnly || view === 'conversation' || (viewChoice?.sessionKey === selectedKey && viewChoice.opened)
  const setView = (next: string) => setViewChoice({ keyOnly, sessionKey: selectedKey, view: next, opened: next === 'conversation' || chatOpened })
  // A key-only session is placed by its turns: they are read whenever the Host lets this identity read them.
  const readTurns = !readOnly || (keyOnly && httpRouteAccess('GET', '/agent/trace-archive/turns', name => hasConsolePermission(name)).allowed)
  const traces = useConversationTraces(readTurns ? selectedKey : '', scope, resolved?.conversation)
  const [traceSelection, setTraceSelection] = useState<{ identity: string; turnId: string } | null>(null)
  const selected = parseImSessionKey(selectedKey)
  const [history, setHistory] = useState<string[]>(() => loadAgentSessionHistory())
  const [recentFailed, setRecentFailed] = useState(false)
  // The recent list is the Agent's trace archive: without an Agent it is off (503), not unreadable (zhinjs/zhin#1250).
  const [recentAgentOff, setRecentAgentOff] = useState(false)
  const [recentResult, setRecent] = useState<{ connectionScope?: string; rows: RecentSession[]; summary: RecentSessionSummary | null } | null>(null)
  const recentCurrent = recentResult && isInboxCacheScopeActive(scope) && recentResult.connectionScope === scope ? recentResult : null
  // When the current 「最近会话」 read began: the picker reads 「正在读取…」, then 「仍在加载…」, until it answers.
  // A read starts whenever the connection or the personal mode changes (the effect below); the time is
  // taken in that very render, so a switch never shows the previous read's age.
  const recentReadKey = `${scope}\u0000${personal}`
  const [recentStart, setRecentStart] = useState(() => ({ key: recentReadKey, at: Date.now() }))
  if (recentStart.key !== recentReadKey) setRecentStart({ key: recentReadKey, at: Date.now() })
  const recentStartedAt = recentStart.key === recentReadKey ? recentStart.at : Date.now()
  const recentPending = recentSessionsPending({ scopeActive: isInboxCacheScopeActive(scope), personal, settled: recentCurrent !== null })
  const recentRows = recentCurrent ? (scopeFilter ? recentCurrent.rows.filter(row => recentSessionInScope(row, scopeFilter)) : recentCurrent.rows).slice(0, 12) : null
  const selectedRecentRow = recentCurrent?.rows.find(row => row.sessionKey === selectedKey)
  // Groups whose record kept no name (#64 `session-group-name-missing`) take the name the adapter has
  // now; the group lists are read only when one of the listed groups shows just its number.
  const needGroupNames = sessionsNeedingGroupNames([...(recentRows ?? []), ...(selectedRecentRow ? [selectedRecentRow] : [])])
  const groupCatalog = useAmbientGroupCatalog(needGroupNames)
  const groupNames = needGroupNames && groupCatalog.catalog ? groupNamesFromCatalog(groupCatalog.catalog) : null
  const recent = recentRows ? withGroupNames(recentRows, groupNames) : null
  const selectedRecent = selectedRecentRow ? withGroupNames([selectedRecentRow], groupNames)[0] : undefined
  const sessionSummary = recentCurrent?.summary ?? null
  // History of this browser is only keys: a hashed one is placed by the origin its listed row recorded.
  const historyInScope = (key: string) => {
    if (!scopeFilter) return true
    const row = recentCurrent?.rows.find(value => value.sessionKey === key)
    return row ? recentSessionInScope(row, scopeFilter) : sessionKeyInScope(key, scopeFilter)
  }
  // The chats a key-only session's turns came from; several are offered to choose from.
  const chats = keyOnly ? sessionChats(selectedRecentRow, traces.turns) : []
  const [chatChoice, setChatChoice] = useState<{ identity: string; key: string } | null>(null)
  const chat = chats.find(value => chatChoice?.identity === JSON.stringify([scope, selectedKey]) && value.key === chatChoice.key) ?? chats[0]
  const chatName = (value: SessionChat) => sessionLabel({ sessionKey: value.key, platform: value.adapter, scopeKind: value.kind,
    sceneLabel: value.name || (value.kind === 'group' ? groupNames?.get(`${value.adapter}:${value.id}`) : undefined) || value.id }, i18n.locale)
  const continueScope = sessionConversationScope(keyOnly ? chat?.key ?? '' : selectedKey)
  const [loadedTree, setTree] = useState<SessionTree | null>(null)
  const tree =
    isInboxCacheScopeActive(scope) &&
    loadedTree?.connectionScope === scope &&
    loadedTree?.sessionKey === selectedKey
      ? loadedTree
      : null
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<'none' | '404' | '503' | 'other'>('none')

  const requestSequence = useRef(0)
  const switchInFlight = useRef(false)
  const [confirmPoint, setConfirmPoint] = useState<(TreePoint & { sessionKey: string }) | null>(null)
  const [switching, setSwitching] = useState(false)
  const [switchMsg, setSwitchMsg] = useState<string | null>(null)
  const identity = JSON.stringify([scope, selectedKey])
  const identityRef = useRef(identity)
  identityRef.current = identity
  const [feedbackIdentity, setFeedbackIdentity] = useState<string | null>(null)
  const currentFeedback = feedbackIdentity === identity && isInboxCacheScopeActive(scope)

  const fetchTree = useCallback(
    async (key: string, switchMessage: string | null = null) => {
      const connectionScope = scope
      if (!isInboxCacheScopeActive(connectionScope)) return
      const trimmed = key.trim()
      if (!trimmed || identityRef.current !== JSON.stringify([connectionScope, trimmed])) return
      setFeedbackIdentity(JSON.stringify([connectionScope, trimmed]))
      if (!isLikelySessionKey(trimmed)) {
        requestSequence.current += 1
        setLoading(false)
        setTree(null)
        setConfirmPoint(null)
        setErrorKind('other')
        setError(i18n.t('无法识别这个会话地址，请从左侧列表重新选择'))
        return
      }
      const sequence = ++requestSequence.current
      setConfirmPoint(null)
      setLoading(true)
      setError(null)
      setErrorKind('none')
      setTree(null)
      setSwitchMsg(switchMessage)
      try {
        const encoded = encodeURIComponent(trimmed)
        const res = await apiFetch(`${CONSOLE_REST.AGENT_SESSIONS}/${encoded}/tree`)
        const data = await res.json()
        if (sequence !== requestSequence.current || !isInboxCacheScopeActive(connectionScope)) return

        if (res.status === 404) {
          setErrorKind('404')
          setError(data.error ?? i18n.t('未找到活跃会话：{0}', [trimmed]))
          return
        }
        if (res.status === 503) {
          setErrorKind('503')
          setError(i18n.t('会话分支还没准备好，请检查 Agent 配置。'))
          return
        }
        if (!res.ok || !data.success) {
          setErrorKind('other')
          throw new Error(data.error ?? `HTTP ${res.status}`)
        }

        setTree({ ...(data.data as SessionTree), connectionScope })
        setHistory(pushAgentSessionHistory(trimmed))
      } catch (err) {
        if (sequence !== requestSequence.current || !isInboxCacheScopeActive(connectionScope)) return
        setErrorKind('other')
        setError((err as Error).message)
      } finally {
        if (sequence === requestSequence.current) setLoading(false)
      }
    },
    [i18n, scope],
  )

  const handleSwitchLeaf = async (point: TreePoint & { sessionKey: string }) => {
    if (
      !canSwitchLeaf ||
      switchInFlight.current ||
      !isInboxCacheScopeActive(scope) ||
      identityRef.current !== JSON.stringify([scope, point.sessionKey])
    )
      return
    const trimmed = point.sessionKey.trim()
    if (!trimmed) return
    const viewSequence = requestSequence.current
    setFeedbackIdentity(JSON.stringify([scope, trimmed]))
    switchInFlight.current = true
    setSwitching(true)
    setSwitchMsg(null)
    try {
      const encoded = encodeURIComponent(trimmed)
      const res = await apiFetch(`${CONSOLE_REST.AGENT_SESSIONS}/${encoded}/leaf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: point.messageId }),
      })
      const data = await res.json()
      if (
        viewSequence !== requestSequence.current ||
        !isInboxCacheScopeActive(scope) ||
        identityRef.current !== JSON.stringify([scope, trimmed])
      )
        return

      if (res.status === 404) {
        setErrorKind('404')
        setError(data.error ?? i18n.t('未找到活跃会话：{0}', [trimmed]))
        return
      }
      if (res.status === 503) {
        setErrorKind('503')
        setError(i18n.t('会话分支还没准备好，请检查 Agent 配置。'))
        return
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error ?? data.message ?? i18n.t('切换失败 (HTTP {0})', [res.status]))
      }

      setConfirmPoint(null)
      await fetchTree(trimmed, i18n.t('已切换至消息 #{0}', [point.messageId]))
    } catch (err) {
      if (
        viewSequence !== requestSequence.current ||
        !isInboxCacheScopeActive(scope) ||
        identityRef.current !== JSON.stringify([scope, trimmed])
      )
        return
      setSwitchMsg(null)
      setError((err as Error).message)
      setErrorKind('other')
    } finally {
      switchInFlight.current = false
      setSwitching(false)
    }
  }

  useEffect(() => {
    requestSequence.current += 1
    setTree(null)
    setFeedbackIdentity(null)
    setConfirmPoint(null)
    setError(null)
    setSwitchMsg(null)
    setLoading(false)
  }, [scope])

  useEffect(
    () => () => {
      requestSequence.current += 1
    },
    [],
  )

  // Recent sessions come from the Host's trace archive; without it the picker falls back to this browser's history.
  useEffect(() => {
    let active = true
    if (!isInboxCacheScopeActive(scope)) { setRecent(null); setRecentFailed(false); setRecentAgentOff(false); return }
    if (personal) return
    setRecent(null)
    setRecentFailed(false)
    setRecentAgentOff(false)
    void apiFetch(RECENT_SESSIONS_PATH, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          const body: unknown = await res.json().catch(() => null)
          const off = featureUnavailableState({ status: res.status, body }) !== null
          return { rows: [] as RecentSession[], summary: null, failed: !off, off }
        }
        const body: unknown = await res.json()
        return { rows: readRecentSessions(body, Number.POSITIVE_INFINITY), summary: summarizeRecentSessions(body), failed: false, off: false }
      })
      .catch(() => ({ rows: [] as RecentSession[], summary: null, failed: true, off: false }))
      .then(({ rows, summary, failed, off }) => {
        if (active && isInboxCacheScopeActive(scope)) { setRecent({ connectionScope: scope, rows, summary }); setRecentFailed(failed); setRecentAgentOff(off) }
      })
    return () => {
      active = false
    }
  }, [scope, personal])

  useEffect(() => {
    if (sessionKeyFromUrl || switchInFlight.current) return
    if (isInboxCacheScopeActive(scope) && recent === null) return
    const filteredHistory = scopeFilter ? history.filter(historyInScope) : history
    const candidate =
      recent?.find((row) => isLikelySessionKey(row.sessionKey))?.sessionKey ??
      filteredHistory.find((key) => isLikelySessionKey(key))
    if (!candidate) return
    const next = new URLSearchParams(searchParams)
    next.set('sessionKey', candidate)
    setSearchParams(next, { replace: true })
    setDirectoryOpen(false)
  }, [sessionKeyFromUrl, scope, recent, history, scopeFilter, searchParams, setSearchParams])

  useEffect(() => {
    if (!sessionKeyFromUrl) return
    setSessionKey(sessionKeyFromUrl)
    if (isLikelySessionKey(sessionKeyFromUrl)) {
      if (view === 'branches') void fetchTree(sessionKeyFromUrl)
    } else {
      setErrorKind('other')
      setError(i18n.t('无法识别这个会话地址，请从左侧列表重新选择'))
    }
  }, [sessionKeyFromUrl, fetchTree, view])

  return (
    <div className="console-page console-conversations-page mx-auto w-full max-w-[1280px]">
      <PageHeader
        title={i18n.t('聊天记录')}
        description={i18n.t(sessionsPageDescription({ canChat: !readOnly, canBranch: canSwitchLeaf }))}
        actions={
          sessionSummary && sessionSummary.sessions > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 py-1 tabular-nums">
                <MessagesSquare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                {i18n.t('{0} 会话 · {1} 轮', [sessionSummary.sessions, sessionSummary.turns])}
              </span>
              <span className="inline-flex items-center rounded-lg border border-border/80 bg-card px-2.5 py-1 tabular-nums">
                {sessionSummary.others > 0
                  ? i18n.t('群聊与频道 {0} · 私聊 {1} · 其他 {2}', [sessionSummary.groups, sessionSummary.privates, sessionSummary.others])
                  : i18n.t('群聊与频道 {0} · 私聊 {1}', [sessionSummary.groups, sessionSummary.privates])}
              </span>
              {sessionSummary.failed > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-1 font-medium text-destructive tabular-nums">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('{0} 出错', [sessionSummary.failed])}
                </span>
              ) : null}
            </div>
          ) : undefined
        }
      />

      <div className="console-session-workspace">
        <aside className={cn('console-session-directory', directoryOpen && 'is-open')}>
          <Button
            variant="secondary"
            className="console-session-directory-toggle"
            aria-expanded={directoryOpen}
            aria-controls="session-directory"
            onClick={() => setDirectoryOpen((value) => !value)}
          >
            {i18n.t('切换对话')}
          </Button>
          <div id="session-directory">
            {recentAgentOff ? <p role="status" className="mb-2 text-xs text-muted-foreground">
              {i18n.t('最近会话需要 AI 智能体（@zhin.js/agent），当前实例没有安装或没有启用它；下面只显示本机历史。')}{' '}
              <Link className="underline underline-offset-2" to={CONSOLE_PATHS.ai}>{i18n.t('打开 AI 与模型')}</Link>
            </p> : recentFailed ? <p role="status" className="mb-2 text-xs text-warning">{i18n.t('最近会话未能读取，仅显示本机历史。')}</p> : null}
            {scopeFilter ? (
              <p role="status" className="console-session-scope-filter">
                <span>{i18n.t('只显示 {0} 的会话', [scopeIdentity(scopeFilter)])}</span>
                <Button variant="ghost" size="sm" onClick={clearScopeFilter}><X />{i18n.t('显示全部')}</Button>
              </p>
            ) : null}
            <AgentSessionPicker
              value={sessionKey}
              history={scopeFilter ? history.filter(historyInScope) : history}
              recent={recent}
              recentLoadingSince={recentPending ? recentStartedAt : null}
              recentUnread={recentFailed || recentAgentOff}
              loading={loading}
              actionLabel={i18n.t('查看记录')}
              onChange={(key) => {
                if (switchInFlight.current) return
                requestSequence.current += 1
                setSessionKey(key)
                setTree(null)
                setConfirmPoint(null)
                setLoading(false)
                setError(null)
                setSwitchMsg(null)
              }}
              onLoad={(key) => {
                if (switchInFlight.current || !isLikelySessionKey(key)) return
                const next = new URLSearchParams(searchParams)
                next.set('sessionKey', key)
                setSearchParams(next)
                setDirectoryOpen(false)
                setHistory(pushAgentSessionHistory(key))
                if (key === selectedKey && view === 'branches') void fetchTree(key)
              }}
            />
          </div>
        </aside>
        <section
          className={cn(
            'console-session-reading',
            !selectedKey && !sessionKeyFromUrl && 'flex min-h-[300px] items-center justify-center',
          )}
          aria-label={i18n.t('当前对话')}
        >
          {selectedKey ? (
            <>
              <Tabs
                className="console-session-tabs"
                value={view}
                onValueChange={(value) => {
                  if (!switchInFlight.current) {
                    setConfirmPoint(null)
                    setView(value)
                  }
                }}
              >
                <div className="console-session-reading-head">
                  <header className="console-session-heading">
                    <div className="min-w-0">
                      {/* The full key only in the tooltip: a hashed key names no conversation. */}
                      <h2 title={selectedKey}>{selected ? selectedRecent?.sceneLabel || selected.sceneId : sessionLabel({ ...(selectedRecent ?? (chat ? { platform: chat.adapter, scopeKind: chat.kind, sceneLabel: chat.name || chat.id } : null)), sessionKey: selectedKey }, i18n.locale)}</h2>
                      {selected ? <p>{selected.platform} · {selected.endpointId}</p> : personal ? <p>{i18n.t('个人会话')}</p> : null}
                    </div>
                    {/* A conversation session can be continued in its chat; anything else is history only. */}
                    <div className="flex items-center gap-2">
                      {continueScope ? (
                        <Button asChild variant="secondary" size="sm">
                          <Link to={scopeHref(continueScope, 'chat')}><MessageSquare />{i18n.t('在会话中继续聊天')}</Link>
                        </Button>
                      ) : <span className="console-session-readonly">{i18n.t('仅可查看')}</span>}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={i18n.t('更多操作')}>
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => { if (!switchInFlight.current) { setConfirmPoint(null); setView('branches') } }}>
                            <History className="h-4 w-4" aria-hidden="true" />
                            {i18n.t('回溯对话')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </header>
                  <TabsList aria-label={i18n.t('记录视图')}>
                    <TabsTrigger value="conversation">{i18n.t('对话')}</TabsTrigger>
                    <TabsTrigger value="trace">{i18n.t('执行过程')}</TabsTrigger>
                    {view === 'branches' ? <TabsTrigger value="branches">{i18n.t('回溯对话')}</TabsTrigger> : null}
                  </TabsList>
                </div>
                {personal ? <PersonalSessionPanel key={`${scope}:${selectedKey}`} sessionKey={selectedKey} connectionScope={scope} preferredOwnerId={searchParams.get('personalOwner')} /> : null}
                <TabsContent value="conversation" forceMount className="data-[state=inactive]:hidden">
                  {!chatOpened ? null : chat ? (
                    <>
                      <div className="console-session-chat-source">
                        {chats.length > 1 ? (
                          <SelectField
                            aria-label={i18n.t('选择聊天')}
                            value={chat.key}
                            onValueChange={(key) => setChatChoice({ identity, key })}
                            options={chats.map(value => ({ value: value.key, label: chats.some(other => other.endpoint !== value.endpoint) ? `${chatName(value)} · ${value.endpoint}` : chatName(value) }))}
                          />
                        ) : null}
                        <p>{chats.length > 1
                          ? i18n.t('这个会话来自 {0} 段聊天。这里显示所选聊天的完整记录，也包括不属于这个会话的消息。', [chats.length])
                          : i18n.t('这里显示「{0}」的完整记录，也包括不属于这个会话的消息。', [chatName(chat)])}</p>
                      </div>
                      <ConversationHistory
                        key={`${scope}:${selectedKey}:${chat.key}`}
                        sessionKey={chat.key}
                        connectionScope={scope}
                        turns={traces.turns}
                        onRefresh={traces.refresh}
                        onOpenTrace={(turnId) => { setTraceSelection({ identity, turnId }); setView('trace') }}
                      />
                    </>
                  ) : scheduleIdOfKey(selectedKey) ? (
                    <EmptyState
                      compact
                      illustration="messages"
                      title={i18n.t('这里不显示定时任务的对话')}
                      description={i18n.t('定时任务按计划运行，Console 这里不显示它的对话内容；每一轮的处理过程可在「执行过程」页签查看，任务本身在「定时任务」页。')}
                      action={{ label: i18n.t('查看执行过程'), onSelect: () => setView('trace') }}
                    />
                  ) : keyOnly && (traces.loading || recentPending) ? (
                    <StatusState kind="loading" compact title={i18n.t('加载中…')} />
                  ) : keyOnly && traces.error ? (
                    <ErrorAlert error={i18n.t(traces.error)} kind={traces.errorKind ?? 'other'} onRetry={() => void traces.refresh()} />
                  ) : keyOnly ? (
                    <EmptyState
                      compact
                      illustration="messages"
                      title={i18n.t('没找到这个会话对应的聊天')}
                      description={i18n.t('读到的记录里没有写明它来自哪段聊天（较早的记录、较旧的 Host，或当前身份不能读取执行过程）。对话本身仍在原来的聊天里，请到它所在的平台或沙盒查看；每一轮的处理过程可在「执行过程」页签查看。')}
                      action={{ label: i18n.t('查看执行过程'), onSelect: () => setView('trace') }}
                    />
                  ) : <ConversationHistory
                    key={`${scope}:${selectedKey}`}
                    sessionKey={selectedKey}
                    connectionScope={scope}
                    turns={traces.turns}
                    onRefresh={traces.refresh}
                    onOpenTrace={(turnId) => { setTraceSelection({ identity, turnId }); setView('trace') }}
                    onConversation={(conversation, error, retry, errorKind) => setResolvedConversation({ identity, conversation, error, errorKind, retry })}
                  />}
                </TabsContent>
                <TabsContent value="trace">
                  <ConversationTrace turns={traces.turns} revision={traces.revision} loading={keyOnly ? traces.loading : !resolved?.conversation && !resolved?.error || traces.loading} error={keyOnly ? traces.error : resolved?.error ?? traces.error} errorKind={keyOnly ? traces.errorKind : resolved?.error ? resolved.errorKind : traces.errorKind}
                    refresh={() => { if (keyOnly) void traces.refresh(); else if (resolved?.conversation) void traces.refresh(); else if (resolved?.retry) { setResolvedConversation({ identity }); resolved.retry() } }}
                    selectedTurn={traceSelection?.identity === identity ? traceSelection.turnId : ''}
                    onSelectTurn={(turnId) => setTraceSelection({ identity, turnId })} connectionScope={scope} conversation={resolved?.conversation} />
                </TabsContent>
                <TabsContent value="branches">
                  {currentFeedback && switchMsg && (
                    <Alert variant="success">
                      <CheckCircle className="h-4 w-4" />
                      <AlertDescription>{switchMsg}</AlertDescription>
                    </Alert>
                  )}

                  {currentFeedback && error && (
                    <ErrorAlert error={error} kind={errorKind} onRetry={() => fetchTree(sessionKey)} />
                  )}

                  {currentFeedback && loading && (
                    <div className="space-y-2">
                      {[...Array(4)].map((_, i) => (
                        <Skeleton key={i} className="h-14 w-full" />
                      ))}
                    </div>
                  )}

                  {tree && !loading && (
                    <section className="console-session-branches">
                      <div className="space-y-3">
                        {developerMode ? (
                          <details className="border-b border-[color:var(--console-border-subtle)] pb-3 text-xs text-muted-foreground">
                            <summary className="cursor-pointer">{i18n.t('技术详情')}</summary>
                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 break-all">
                              <span>
                                {i18n.t('会话：')}
                                <code className="text-foreground">{tree.sessionKey}</code>
                              </span>
                              <span>
                                sessionId: <code className="text-foreground">{tree.sessionId}</code>
                              </span>
                              <span>
                                {i18n.t('活跃叶节点:')}{' '}
                                <Badge variant="secondary">
                                  {tree.activeLeafMessageId ?? i18n.t('默认（最后一条）')}
                                </Badge>
                              </span>
                            </div>
                          </details>
                        ) : null}

                        {tree.points.length > 0 && !canSwitchLeaf ? (
                          <p className="px-4 pt-3 text-xs text-muted-foreground" role="note">
                            {leafAccess.missing
                              ? i18n.t('需要「{0}」权限才能从其他消息继续。', [permissionLabel(leafAccess.missing, i18n.t)])
                              : i18n.t('当前协议没有登记切换会话分支的权限，不能从其他消息继续。')}
                          </p>
                        ) : null}
                        {tree.points.length === 0 ? (
                          <EmptyState compact illustration="messages" title={i18n.t('暂无可继续的消息')} />
                        ) : (
                          <div className="divide-y">
                            {tree.points.map((point) => {
                              const isActive = tree.activeLeafMessageId === point.messageId
                              return (
                                <div key={point.messageId}>
                                  <div className={cn('px-4 py-4', isActive && 'bg-primary/5')}>
                                    <p className="mb-3 text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">
                                      {point.preview || i18n.t('（无预览）')}
                                    </p>
                                    <div className="flex items-center gap-2 mb-1 min-w-0">
                                      <Badge variant={isActive ? 'default' : 'outline'} className="shrink-0" title={String(point.messageId)}>
                                        #{point.index}
                                      </Badge>
                                      {isActive && (
                                        <Badge variant="default" className="ml-auto">
                                          {i18n.t('当前位置')}
                                        </Badge>
                                      )}
                                    </div>
                                    {(point.parentMessageId !== undefined ||
                                      point.activePath !== undefined) && (
                                      <p className="text-xs text-muted-foreground mb-1">
                                        {point.parentMessageId == null
                                          ? i18n.t('对话起点')
                                          : i18n.t('承接上文')}
                                        {point.activePath !== undefined &&
                                          ` · ${point.activePath ? i18n.t('当前路径') : i18n.t('其他分支')}`}
                                      </p>
                                    )}
                                    {canSwitchLeaf && (
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        disabled={isActive || switching}
                                        onClick={() =>
                                          setConfirmPoint({ ...point, sessionKey: tree.sessionKey })
                                        }
                                      >
                                        {i18n.t('从这里继续')}
                                      </Button>
                                    )}
                                  </div>
                                  <SessionMessageDetails
                                    key={`${tree.connectionScope}:${tree.sessionKey}:${tree.sessionId}:${point.messageId}`}
                                    sessionKey={tree.sessionKey}
                                    sessionId={tree.sessionId}
                                    messageId={point.messageId}
                                    connectionScope={tree.connectionScope}
                                  />
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                </TabsContent>
              </Tabs>
            </>
          ) : sessionKeyFromUrl ? (
            <ErrorAlert error={i18n.t('无法识别这个会话地址，请从左侧列表重新选择')} />
          ) : (
            <EmptyState compact illustration="messages" title={i18n.t('选择一个对话')} />
          )}
        </section>
      </div>

      {canSwitchLeaf && (
        <Dialog
          open={!!confirmPoint && tree?.sessionKey === confirmPoint.sessionKey}
          onOpenChange={(open) => !open && !switching && setConfirmPoint(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{i18n.t('从这条消息继续')}</DialogTitle>
              <DialogDescription>{i18n.t('后续 AI 对话将从这条消息继续。')}</DialogDescription>
            </DialogHeader>
            {confirmPoint && (
              <p className="text-sm text-muted-foreground border rounded-md p-3 bg-muted/30">
                {confirmPoint.preview}
              </p>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary" disabled={switching}>
                  {i18n.t('取消')}
                </Button>
              </DialogClose>
              <Button
                disabled={switching || !confirmPoint}
                onClick={() => confirmPoint && void handleSwitchLeaf(confirmPoint)}
              >
                {switching ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
                {i18n.t('确认切换')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
