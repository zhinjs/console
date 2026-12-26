import { startVisiblePolling } from '../hooks/visible-polling.mjs'
import { translate } from '../i18n/locale.mjs'
import { useI18n } from '../i18n'
import { readErrorSummary } from '../utils/read-error.mjs'
import { logPayloadAvailability } from './logs/read-state.mjs'
import { summarizeOptional } from './dashboard-health'
import { controlSwitchConfirm } from './dashboard-control-model.mjs'
import { VersionHintRow } from './ops/version-panel'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  AtSign,
  Blocks,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Command,
  Cpu,
  Eye,
  FileText,
  Loader2,
  MemoryStick,
  MessageSquare,
  MoreVertical,
  Package,
  Radio,
  RefreshCw,
  RotateCw,
  PackageOpen,
  Server,
  ServerOff,
  ShieldAlert,
  Sparkles,
  VolumeX,
  Wrench,
} from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Banner,
  Button,
  Card,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  PageShell,
  Skeleton,
  Tile,
  useConfirm,
  type CategoryTone,
} from '@zhin.js/ui'
import { adapterManageHref } from '../console-routes.mjs'
import { getAdapterWorkbenchRevision, hasCustomAdapterWorkbench, subscribeAdapterWorkbenches } from '../plugin-pages.mjs'
import { app } from '../utils/console-client'
import { apiFetchAhead, createAheadRead, consoleAhead } from '../bootstrap/ahead'
import { CONTROL_RPC, HOME_READS, RECENT_LOGS_LIMIT } from '../bootstrap/home-reads'
import { pluginRpc } from '../utils/plugin-rpc'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { useToast } from '../components/toast'
import { FirstRunChecklist } from '../components/FirstRunChecklist'
import { SystemRingGauges, type TelemetrySample } from '../components/SystemRingGauges'
import { BotAccountCard, type BotAccountCardEndpoint } from '../components/BotAccountCard'
import { SlideOverDrawer } from '../components/SlideOverDrawer'
import { StatusState } from '../components/StatusState'
import { RestartProgress } from '../components/ApplyFeedback'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { useConsoleAccess } from '../hooks/use-console-access'
import { useHostRestart } from '../hooks/use-host-restart'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { ATTENTION_PATH, DASHBOARD_ATTENTION_LIMIT, attentionInstanceNotice } from './attention/attention-model.mjs'
import { AttentionSummaryList } from './attention/AttentionSummaryList'
import { startAttention, useAttention } from './attention/use-attention'
import { endpointStatusLabel, endpointStatusTone, filterRecentLogs, isRecentLogErrorOrWarn, recentActivityNotice, recentLogHref } from './dashboard-overview-model.mjs'
import { startEndpointsAndLogin, useEndpointsAndLogin, useLoginTaskTypeLabel, WaitingLoginBadge } from './scope/login-tasks'
import { StartAccount, type AccountActionMode, type StartDecision } from './scope/start-account'
import { mcpDashboardDetail, summarizeMcp, type McpSummary } from './introspection/mcp-status-model.mjs'
import './attention/attention.css'
import './dashboard.css'

interface Stats {
  plugins: { total: number; active: number }
  endpoints: { total: number; online: number }
  commands: number
  uptime: number
  memory: number
}

interface SystemStatus {
  uptime: number
  memory: { rss: number; heapTotal: number; heapUsed: number; external: number }
  cpu?: { user: number; system: number }
  platform: string
  arch?: string
  pid?: number
  nodeVersion: string
  osMemory?: { freeMem: number; totalMem: number }
  hostname?: string
  cpuCount?: number
  cpuModel?: string
  loadavg?: readonly [number, number, number]
  disk?: { totalBytes: number; freeBytes: number; usedBytes: number; mount?: string }
}

interface OptionalOverview {
  logReadError: string | null
  errorLogs: number | null
  /** Errors in the attention item's window (24 hours); null from a Host that only counts all of them. */
  recentErrorLogs: number | null
  warningLogs: number | null
  agentStatus: 'unknown' | 'unavailable' | 'available'
  tools: number | null
  agents: number | null
  mcp: McpSummary | null
  /** The bindings `agents` counts, as answered. */
  bindings: unknown
}

interface IntrospectionEnvelope {
  total?: number
  items?: Array<Record<string, unknown>>
}

interface QuickLaunchItem {
  title: string
  path: string
  icon: typeof MessageSquare
  tone: Exclude<CategoryTone, 'neutral'>
}

interface RecentLogEntry {
  id: string
  level: string
  source: string
  message: string
  timestamp: string
}

type ControlSwitchKey = 'emergency_stop' | 'muted' | 'read_only' | 'mention_only'

interface ControlState {
  revision: number
  available: boolean
  persistent?: boolean
  instance: Record<ControlSwitchKey, boolean>
}

const EMPTY_OPTIONAL: OptionalOverview = {
  logReadError: null,
  errorLogs: null,
  recentErrorLogs: null,
  warningLogs: null,
  agentStatus: 'unknown',
  tools: null,
  agents: null,
  mcp: null,
  bindings: null,
}

const DASHBOARD_REQUEST_TIMEOUT_MS = 8_000
const MAX_TELEMETRY_SAMPLES = 20

async function fetchOptionalData(path: string, signal: AbortSignal): Promise<unknown | null> {
  try {
    const response = await apiFetchAhead(path, { signal })
    if (!response.ok) return null
    const body = await response.json()
    return body?.success === false ? null : body?.data ?? null
  } catch {
    return null
  }
}

async function fetchLogOverview(
  signal: AbortSignal,
  locale: 'zh-CN' | 'en' = 'zh-CN',
): Promise<{ data: unknown | null; error: string | null }> {
  try {
    const response = await apiFetchAhead(HOME_READS.logStats, { signal })
    if (!response.ok) {
      return {
        data: null,
        error: readErrorSummary(`HTTP ${response.status}`, translate(locale, '日志统计'), locale),
      }
    }
    const body = await response.json()
    if (body?.success !== true) {
      return {
        data: null,
        error: readErrorSummary(body?.error, translate(locale, '日志统计'), locale),
      }
    }
    const availability = logPayloadAvailability(body, locale)
    return availability.available
      ? { data: body.data ?? null, error: null }
      : { data: null, error: availability.message }
  } catch (cause) {
    return {
      data: null,
      error: readErrorSummary(
        cause instanceof Error ? cause.message : cause,
        translate(locale, '日志统计'),
        locale,
      ),
    }
  }
}

async function fetchRecentLogs(
  signal: AbortSignal,
  locale: 'zh-CN' | 'en' = 'zh-CN',
): Promise<RecentLogEntry[] | null> {
  try {
    const response = await apiFetchAhead(HOME_READS.recentLogs, { signal })
    if (!response.ok) return null
    const body = await response.json()
    if (body?.success !== true || !logPayloadAvailability(body, locale).available) return null
    const rawRows = Array.isArray(body.data)
      ? body.data
      : body.data && typeof body.data === 'object' && Array.isArray((body.data as { logs?: unknown[]; items?: unknown[] }).logs)
        ? (body.data as { logs: unknown[] }).logs
        : body.data && typeof body.data === 'object' && Array.isArray((body.data as { items?: unknown[] }).items)
          ? (body.data as { items: unknown[] }).items
          : []
    const entries: RecentLogEntry[] = []
    for (let index = 0; index < rawRows.length && entries.length < RECENT_LOGS_LIMIT; index++) {
      const row = rawRows[index] as Record<string, unknown> | null | undefined
      if (
        !row ||
        typeof row !== 'object' ||
        typeof row.message !== 'string' ||
        typeof row.level !== 'string' ||
        typeof row.timestamp !== 'string'
      ) {
        continue
      }
      entries.push({
        id: row.id != null ? String(row.id) : `${row.timestamp}-${index}`,
        level: row.level.toLowerCase(),
        source: typeof row.source === 'string' ? row.source : '',
        message: row.message,
        timestamp: row.timestamp,
      })
    }
    return entries
  } catch {
    return null
  }
}

function formatLogTime(timestamp: string): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return '—'
  return formatSampleTime(date)
}

function getRecentLogStyle(level: string): { dot: string; pill: string } {
  switch (level) {
    case 'error':
    case 'fatal':
      return {
        dot: 'bg-danger',
        pill: 'bg-danger-bg text-danger',
      }
    case 'warn':
    case 'warning':
      return {
        dot: 'bg-warn',
        pill: 'bg-warn-bg text-warn',
      }
    case 'info':
      return {
        dot: 'bg-primary',
        pill: 'bg-primary-soft text-brand-text',
      }
    default:
      return {
        dot: 'bg-faint',
        pill: 'bg-sunken text-muted-foreground',
      }
  }
}

function readTotal(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null
  const total = (value as IntrospectionEnvelope).total
  return typeof total === 'number' ? total : null
}

function readMcpSummary(value: unknown): McpSummary | null {
  if (!value || typeof value !== 'object') return null
  const envelope = value as IntrospectionEnvelope
  if (typeof envelope.total !== 'number') return null
  return summarizeMcp(Array.isArray(envelope.items) ? envelope.items : [], envelope.total)
}

function formatUptime(seconds: number, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return translate(locale, '{0} 天 {1} 小时', [days, hours])
  if (hours > 0) return translate(locale, '{0} 小时 {1} 分钟', [hours, minutes])
  return translate(locale, '{0} 分钟', [Math.max(minutes, 1)])
}

function formatMemory(bytes: number): string {
  if (!Number.isFinite(bytes)) return '—'
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`
}

function formatCpuTime(cpu: { user: number; system: number }): string {
  const totalMs = (cpu.user + cpu.system) / 1000
  if (!Number.isFinite(totalMs)) return '—'
  if (totalMs >= 1000) return `${(totalMs / 1000).toFixed(1)} s`
  return `${totalMs.toFixed(0)} ms`
}

function formatSampleTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function accountDetailHref(adapter: string, name: string): string {
  return adapter === 'sandbox'
    ? '/chat'
    : `/${encodeURIComponent(adapter)}/${encodeURIComponent(name)}`
}

interface HomeRead {
  stats: Stats
  status: SystemStatus
  recentLogs: RecentLogEntry[] | null
  controlState: ControlState | null
  optional: OptionalOverview
  sample: TelemetrySample | null
  at: number
}

/** Everything 首页 shows about the Host itself; throws what the page says when the Host state is unreadable. */
async function readHome(locale: 'zh-CN' | 'en', readOnly: boolean, abort: AbortSignal): Promise<HomeRead> {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(DASHBOARD_REQUEST_TIMEOUT_MS)])
  const [statsResponse, statusResponse, logs, recentLogs, tools, agents, mcp, control] = await Promise.all([
    apiFetchAhead(HOME_READS.stats, { signal }),
    apiFetchAhead(HOME_READS.status, { signal }),
    fetchLogOverview(signal, locale),
    fetchRecentLogs(signal, locale),
    fetchOptionalData(HOME_READS.tools, signal),
    fetchOptionalData(HOME_READS.bindings, signal),
    fetchOptionalData(HOME_READS.mcp, signal),
    readOnly ? Promise.resolve(null)
      : consoleAhead(CONTROL_RPC, () => pluginRpc<ControlState>('root', 'control', undefined, { signal })).catch(() => null),
  ])
  if (!statsResponse.ok || !statusResponse.ok) throw new Error(translate(locale, '无法读取 Host 状态'))
  const [statsBody, statusBody] = await Promise.all([statsResponse.json(), statusResponse.json()])
  if (!statsBody.success || !statusBody.success) throw new Error(translate(locale, 'Host 返回了无效状态'))

  const status: SystemStatus = statusBody.data
  const megabytes = (bytes: number) => Number.isFinite(bytes) ? Math.max(0, Math.round(bytes / (1024 * 1024))) : 0
  const optionalSummary = summarizeOptional(logs.data, agents)
  return {
    stats: statsBody.data,
    status,
    recentLogs,
    controlState: control && typeof control === 'object' && control.available ? control : null,
    optional: {
      ...optionalSummary,
      logReadError: logs.error,
      tools: readTotal(tools),
      agents: readTotal(agents),
      mcp: readMcpSummary(mcp),
      bindings: agents,
    },
    sample: status?.memory
      ? { rssMb: megabytes(status.memory.rss), heapMb: megabytes(status.memory.heapUsed), time: formatSampleTime(new Date()) }
      : null,
    at: Date.now(),
  }
}

const homeAhead = createAheadRead<HomeRead>()
const homeKey = (locale: string, readOnly: boolean) => `${locale} ${readOnly ? 'read' : 'control'}`

/**
 * Starts what 首页 reads when it opens. For the start of the Console, once its permissions are known. Settles
 * when every answer is here, or failed (the page reports that).
 */
export async function startHomeReads(locale: 'zh-CN' | 'en'): Promise<void> {
  const readOnly = !hasConsolePermission('agent.configure')
  await Promise.allSettled([
    homeAhead.start(homeKey(locale, readOnly), () => readHome(locale, readOnly, new AbortController().signal)),
    startAttention(locale),
    hasConsolePermission('endpoint.view') ? startEndpointsAndLogin(locale) : undefined,
  ])
}

export default function HomePage() {
  const i18n = useI18n()
  const navigate = useNavigate()
  const scope = useInboxCacheScope()
  const [developerMode] = useDeveloperMode()
  const access = useConsoleAccess()
  const readOnly = !hasConsolePermission('agent.configure', access)
  const canRestart = hasConsolePermission('ops.restart', access)
  // 重载依赖 is a low-level gateway dependency transaction: plugin.manage + developer mode.
  const canReinstall = developerMode && canRestart && hasConsolePermission('plugin.manage', access)
  const canViewStatus = hasConsolePermission('status.view', access)
  const accountsAllowed = hasConsolePermission('endpoint.view', access)
  const canManageAccounts = hasConsolePermission('endpoint.manage', access)
  const routes = useSyncExternalStore(app.subscribe, () => app.getRoutes(), () => app.getRoutes())
  const workbenchRevision = useSyncExternalStore(subscribeAdapterWorkbenches, getAdapterWorkbenchRevision, getAdapterWorkbenchRevision)
  const accountLoginHref = useCallback(
    (adapter: string, name: string) => (
      hasCustomAdapterWorkbench(routes, adapter) ? adapterManageHref(adapter) : accountDetailHref(adapter, name)
    ),
    [routes, workbenchRevision],
  )

  const attention = useAttention()
  const accountState = useEndpointsAndLogin(accountsAllowed)
  const accounts = useMemo(
    () => ({ ...accountState, allowed: accountsAllowed }),
    [accountState, accountsAllowed],
  )
  const loginTaskTypeLabel = useLoginTaskTypeLabel()

  const { confirm, ConfirmDialog: ConfirmDialogHost } = useConfirm()
  const { restarting, confirmRestart, confirmReinstall } = useHostRestart(confirm)
  const { success, error: toastError } = useToast()

  // The first read, when the Console started here: shown at once if it is back, awaited below if not.
  const [firstRead] = useState(() => homeAhead.take(homeKey(i18n.locale, readOnly)))
  const firstReadRef = useRef(firstRead)
  const first = firstRead?.value ?? null
  const [stats, setStats] = useState<Stats | null>(first?.stats ?? null)
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(first?.status ?? null)
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>(first?.sample ? [first.sample] : [])
  const [recentLogs, setRecentLogs] = useState<RecentLogEntry[] | null>(first?.recentLogs ?? null)
  const [optional, setOptional] = useState<OptionalOverview>(first?.optional ?? EMPTY_OPTIONAL)
  const [controlState, setControlState] = useState<ControlState | null>(first?.controlState ?? null)
  const [controlUpdating, setControlUpdating] = useState<ControlSwitchKey | null>(null)
  const [loading, setLoading] = useState(!first)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(first?.at ?? null)
  const [attentionDrawerOpen, setAttentionDrawerOpen] = useState(false)
  const [detailsExpanded, setDetailsExpanded] = useState(developerMode)
  const [recentLogsErrorsOnly, setRecentLogsErrorsOnly] = useState(false)
  const [accountAction, setAccountAction] = useState<{ adapter: string; endpoint: string; mode: AccountActionMode; attempt: number; decision: StartDecision | null } | null>(null)
  const [accountActionBusy, setAccountActionBusy] = useState(false)
  const triggerAccountAction = useCallback((adapter: string, endpoint: string, mode: AccountActionMode) => {
    setAccountActionBusy(true)
    setAccountAction((previous) => ({ adapter, endpoint, mode, attempt: (previous?.attempt ?? 0) + 1, decision: null }))
  }, [])
  const requestRef = useRef(0)
  const requestAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    setDetailsExpanded(developerMode)
  }, [developerMode])

  const fetchDashboard = useCallback(async (background = false, started?: Promise<HomeRead>) => {
    requestAbortRef.current?.abort()
    const controller = new AbortController()
    requestAbortRef.current = controller
    const requestId = ++requestRef.current
    if (background) setRefreshing(true)
    try {
      const read = await (started ?? readHome(i18n.locale, readOnly, controller.signal))
      if (requestId !== requestRef.current || controller.signal.aborted) return
      setStats(read.stats)
      setSystemStatus(read.status)
      setRecentLogs(read.recentLogs)
      setControlState(read.controlState)
      setOptional(read.optional)
      setError(null)
      const { sample } = read
      if (sample) setTelemetryHistory((previous) => [...previous.slice(-(MAX_TELEMETRY_SAMPLES - 1)), sample])
      setLastUpdatedAt(read.at)
    } catch (caught) {
      if (requestId !== requestRef.current || controller.signal.aborted) return
      const reason = caught as Error
      setStats(null)
      setSystemStatus(null)
      setRecentLogs(null)
      setControlState(null)
      setOptional(EMPTY_OPTIONAL)
      setError(
        reason.name === 'TimeoutError'
          ? i18n.t('Host 响应超时，请检查连接或服务状态')
          : reason.message,
      )
    } finally {
      if (requestId !== requestRef.current) return
      setLoading(false)
      setRefreshing(false)
    }
  }, [i18n, readOnly])

  useEffect(() => {
    requestAbortRef.current?.abort()
    const started = firstReadRef.current
    firstReadRef.current = null
    if (!started?.value) {
      setStats(null)
      setSystemStatus(null)
      setTelemetryHistory([])
      setRecentLogs(null)
      setControlState(null)
      setOptional(EMPTY_OPTIONAL)
      setError(null)
      setLastUpdatedAt(null)
      setLoading(true)
      void fetchDashboard(false, started?.result)
    }
    const stopPolling = startVisiblePolling(() => void fetchDashboard(), 10000)
    return () => {
      requestRef.current += 1
      requestAbortRef.current?.abort()
      stopPolling()
    }
  }, [fetchDashboard, scope])

  const refreshAll = useCallback(() => {
    void fetchDashboard(true)
    if (attention.allowed) attention.refresh()
    if (accounts.allowed) accounts.refresh()
  }, [fetchDashboard, attention, accounts])

  const handleToggleControl = async (key: ControlSwitchKey) => {
    if (!controlState?.available || readOnly || controlUpdating) return
    const currentValue = Boolean(controlState.instance?.[key])
    const ask = controlSwitchConfirm(key, !currentValue, i18n.locale)
    if (ask && !(await confirm(ask))) return
    setControlUpdating(key)
    try {
      const updated = await pluginRpc<ControlState>('root', 'control-set', {
        expectedRevision: controlState.revision,
        instance: { [key]: !currentValue },
      })
      if (updated && typeof updated === 'object' && updated.instance) {
        setControlState(updated)
      } else {
        setControlState((prev) =>
          prev
            ? {
                ...prev,
                revision: prev.revision + 1,
                instance: { ...prev.instance, [key]: !currentValue },
              }
            : prev,
        )
      }
      success(i18n.t('已更新 AI 运行控制开关'))
    } catch (err) {
      toastError(err instanceof Error ? err.message : i18n.t('更新 AI 运行控制开关失败'))
      try {
        const fresh = await pluginRpc<ControlState>('root', 'control')
        if (fresh && typeof fresh === 'object' && fresh.available) setControlState(fresh)
      } catch {
        // ignore
      }
    } finally {
      setControlUpdating(null)
    }
  }

  const controlSwitches: Array<{ key: ControlSwitchKey; label: string; icon: LucideIcon; danger?: boolean }> = [
    { key: 'emergency_stop', label: i18n.t('紧急停机'), icon: ShieldAlert, danger: true },
    { key: 'muted', label: i18n.t('全局静默'), icon: VolumeX },
    { key: 'read_only', label: i18n.t('只读观察'), icon: Eye },
    { key: 'mention_only', label: i18n.t('仅提及响应'), icon: AtSign },
  ]

  const quickLaunchItems = useMemo<QuickLaunchItem[]>(
    () => [
      {
        title: i18n.t('开始会话'),
        path: '/chat',
        icon: MessageSquare,
        tone: 1,
      },
      {
        title: i18n.t('配置 AI'),
        path: '/ai',
        icon: Sparkles,
        tone: 4,
      },
      {
        title: i18n.t('插件中心'),
        path: '/plugins',
        icon: Package,
        tone: 3,
      },
      {
        title: i18n.t('定时任务'),
        path: '/schedules',
        icon: Clock,
        tone: 5,
      },
    ],
    [i18n],
  )

  const waitingAccounts = useMemo(
    () =>
      accounts.allowed
        ? accounts.endpoints.filter((endpoint) => endpointStatusTone(endpoint, accounts.tasks) === 'warn')
        : [],
    [accounts.allowed, accounts.endpoints, accounts.tasks],
  )

  const unmatchedLoginTasks = useMemo(() => {
    if (!accounts.allowed || accounts.tasks.length === 0) return []
    const knownKeys = new Set(waitingAccounts.map((ep) => `${ep.adapter}\u0000${ep.name}`))
    return accounts.tasks.filter((task) => !knownKeys.has(`${task.adapter}\u0000${task.endpointKey}`))
  }, [accounts.allowed, accounts.tasks, waitingAccounts])

  const offlineEndpoints = Math.max(
    0,
    (stats?.endpoints.total ?? 0) - (stats?.endpoints.online ?? 0),
  )
  const hostAvailable = stats !== null && systemStatus !== null
  const mcpProblems = optional.mcp?.problems ?? 0
  const healthy =
    hostAvailable &&
    offlineEndpoints === 0 &&
    mcpProblems === 0 &&
    (optional.recentErrorLogs ?? optional.errorLogs) === 0

  const fallbackWaitingCount =
    attention.allowed &&
    attention.state.data?.mode === 'fallback' &&
    !attention.active.some((item) => item.kind.startsWith('login.'))
      ? waitingAccounts.length + unmatchedLoginTasks.length
      : 0
  const pendingCount = attention.allowed ? attention.active.length + fallbackWaitingCount : 0
  const hiddenAttentionCount = attention.snoozed.length + attention.ignored.length
  const hasWaitingLogins = accounts.allowed && (waitingAccounts.length > 0 || unmatchedLoginTasks.length > 0)
  const hasDrawerItems = attention.active.length > 0 || hasWaitingLogins

  const uptimeText = systemStatus ? formatUptime(systemStatus.uptime, i18n.locale) : null
  const accountRows = accounts.endpoints
  const visibleRecentLogs = useMemo(
    () => filterRecentLogs(recentLogs, recentLogsErrorsOnly),
    [recentLogs, recentLogsErrorsOnly],
  )
  const recentErrorCount = useMemo(
    () => (recentLogs ? recentLogs.filter(isRecentLogErrorOrWarn).length : 0),
    [recentLogs],
  )

  const statusHeadline = !hostAvailable
    ? i18n.t('连接异常')
    : pendingCount > 0
      ? i18n.t('有 {0} 项需要处理', [pendingCount])
      : !healthy
        ? i18n.t('有事项需要处理')
        : i18n.t('机器人运行正常')

  const statusPillClass = !hostAvailable
    ? 'border-danger/25 bg-danger-bg text-danger'
    : healthy && pendingCount === 0
      ? 'border-ok/25 bg-ok-bg text-ok'
      : 'border-warn/25 bg-warn-bg text-warn'

  const statusDotClass = !hostAvailable
    ? 'bg-danger'
    : healthy && pendingCount === 0
      ? 'bg-ok'
      : 'bg-warn'

  if (loading) {
    return (
      <PageShell className="console-dashboard console-overview-page">
        <StatusState
          kind="loading"
          title={i18n.t('正在加载工作台')}
          onRetry={refreshAll}
          placeholder={
            <div className="space-y-6">
              <Skeleton className="h-12 rounded-[var(--console-card-radius)]" />
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(420px,1fr)]">
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Skeleton className="h-36 rounded-[var(--console-card-radius)]" />
                    <Skeleton className="h-36 rounded-[var(--console-card-radius)]" />
                    <Skeleton className="h-36 rounded-[var(--console-card-radius)]" />
                    <Skeleton className="h-36 rounded-[var(--console-card-radius)]" />
                  </div>
                  <Skeleton className="h-20 rounded-[var(--console-card-radius)]" />
                  <Skeleton className="h-44 rounded-[var(--console-card-radius)]" />
                </div>
                <div className="space-y-4">
                  <Skeleton className="h-44 rounded-[var(--console-card-radius)]" />
                  <Skeleton className="h-44 rounded-[var(--console-card-radius)]" />
                  <Skeleton className="h-32 rounded-[var(--console-card-radius)]" />
                </div>
              </div>
            </div>
          }
        />
      </PageShell>
    )
  }

  return (
    <PageShell className="console-dashboard console-overview-page">
      {/* Aurora Frosted Glass Header Bar */}
      <header
        className="console-overview-hero"
        aria-labelledby="dashboard-title"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1
            id="dashboard-title"
            className="console-page-title"
          >
            {i18n.t('总览')}
          </h1>
          <span
            className={cn(
              'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium tabular-nums',
              statusPillClass,
            )}
            role="status"
          >
            <span
              className={cn('console-overview-status-dot h-2 w-2 shrink-0 rounded-full', statusDotClass)}
              aria-hidden="true"
            />
            <span>
              {statusHeadline}
              {uptimeText ? ` · ${uptimeText}` : ''}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshAll}
            disabled={refreshing}
            aria-label={hostAvailable ? i18n.t('刷新工作台') : i18n.t('重新连接')}
          >
            <RefreshCw className={refreshing ? 'animate-spin' : undefined} aria-hidden="true" />
            {hostAvailable ? i18n.t('刷新') : i18n.t('重新连接')}
          </Button>

          {(canRestart || canReinstall) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={restarting}
                  aria-label={i18n.t('运维操作')}
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{i18n.t('运维操作')}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canRestart ? (
                  <DropdownMenuItem disabled={restarting} onSelect={() => { void confirmRestart() }}>
                    <RotateCw className={cn('h-4 w-4', restarting && 'animate-spin')} aria-hidden="true" />
                    <span>{i18n.t('重启')}</span>
                  </DropdownMenuItem>
                ) : null}
                {canReinstall ? (
                  <DropdownMenuItem
                    disabled={restarting}
                    onSelect={() => { void confirmReinstall() }}
                    title={i18n.t('按当前 package.json 重新安装依赖，然后重启')}
                  >
                    <PackageOpen className="h-4 w-4" aria-hidden="true" />
                    <span>{i18n.t('重载依赖')}</span>
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </header>

      <RestartProgress onRestarted={refreshAll} />

      {pendingCount > 0 ? (
        <Banner
          tone="warn"
          icon={<AlertTriangle aria-hidden="true" />}
          action={
            <Button variant="white" size="sm" onClick={() => setAttentionDrawerOpen(true)}>
              {i18n.t('去处理')}
            </Button>
          }
        >
          {i18n.t('有 {0} 项需要处理', [pendingCount])}
        </Banner>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {stats ? i18n.t('部分状态未能更新') : i18n.t('运行状态当前不可用')}：{error}
            {lastUpdatedAt
              ? i18n.t(' · 上次更新 {0}', [
                  new Date(lastUpdatedAt).toLocaleTimeString(i18n.locale),
                ])
              : ''}
          </AlertDescription>
        </Alert>
      ) : null}

      {!hostAvailable ? (
        <Card role="status" className="px-5 py-4">
          <div className="flex items-start gap-3">
            <Tile tone="danger" size="sm" className="mt-0.5 shrink-0">
              <ServerOff className="h-4 w-4" />
            </Tile>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-foreground">{i18n.t('Host 暂时不可达')}</p>
              <p className="text-xs text-muted-foreground">{i18n.t('控制面仍可继续使用')}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {i18n.t('导航与配置仍可用，重连后自动恢复运行状态。')}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Dismissible First-Run Onboarding Checklist */}
      {hostAvailable ? (
        <FirstRunChecklist
          endpoints={accounts.endpoints}
          endpointsLoaded={accounts.loaded}
          endpointsUnavailable={Boolean(accounts.error) && !accounts.loaded}
          bindings={optional.bindings}
        />
      ) : null}

      {/* Asymmetric 2-Column Command Grid (1.25fr / 1fr) */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(420px,1fr)]">
        {/* Left Column: Quick Launch + Online Bot Accounts + Recent Activity */}
        <div className="min-w-0 space-y-5">
          <nav aria-label={i18n.t('快捷入口')} className="flex flex-wrap gap-2.5">
            {quickLaunchItems.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className="console-quick-launch-card group flex min-w-fit flex-1 items-center gap-2 px-3 py-2.5 text-foreground no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Tile
                    tone={item.tone}
                    size="sm"
                    className="shrink-0 transition-transform duration-200 group-hover:scale-105"
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </Tile>
                  <span className="whitespace-nowrap text-xs font-medium text-foreground">
                    {item.title}
                  </span>
                  <ArrowRight
                    className="ml-auto h-3 w-3 shrink-0 text-muted-foreground/60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </Link>
              )
            })}
          </nav>

          {accounts.allowed ? (
            <section aria-labelledby="accounts-title" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="accounts-title"
                  className="text-[15px] font-semibold tracking-tight text-foreground"
                >
                  {i18n.t('Bot 账号')}
                </h2>
              </div>

              {accountAction ? (
                <StartAccount
                  key={accountAction.attempt}
                  adapter={accountAction.adapter}
                  endpoint={accountAction.endpoint}
                  mode={accountAction.mode}
                  refresh={accounts.refresh}
                  onBusyChange={setAccountActionBusy}
                  decision={accountAction.decision}
                  onDecide={(decision) => setAccountAction((previous) => (previous ? { ...previous, decision } : null))}
                />
              ) : null}

              {accountRows.length > 0 ? (
                <div className={accountRows.length === 1 ? 'grid grid-cols-1 gap-4' : 'grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]'}>
                  {accountRows.map((endpoint) => {
                    const tone = endpointStatusTone(endpoint, accounts.tasks)
                    const fallbackLabel = endpointStatusLabel(endpoint, i18n.t, accounts.tasks)
                    const hasTask = accounts.tasks.some(
                      (task) => task.adapter === endpoint.adapter && task.endpointKey === endpoint.name,
                    )
                    const cardEndpoint: BotAccountCardEndpoint = {
                      ...endpoint,
                      status: tone === 'ok' ? 'online' : 'offline',
                      pendingLogin: tone === 'warn',
                    }
                    const verifyHref =
                      tone === 'warn' && hasCustomAdapterWorkbench(routes, endpoint.adapter)
                        ? adapterManageHref(endpoint.adapter)
                        : undefined
                    return (
                      <BotAccountCard
                        key={`${endpoint.adapter}/${endpoint.name}`}
                        variant="dashboard"
                        endpoint={cardEndpoint}
                        hasPendingLoginTask={hasTask}
                        verifyHref={verifyHref}
                        editHref={adapterManageHref(endpoint.adapter, endpoint.name)}
                        onStart={canManageAccounts ? () => triggerAccountAction(endpoint.adapter, endpoint.name, 'start') : undefined}
                        onRetry={canManageAccounts ? () => triggerAccountAction(endpoint.adapter, endpoint.name, 'restart') : undefined}
                        startDisabled={accountActionBusy}
                        statusLabelOverride={
                          tone === 'ok' || tone === 'warn' || tone === 'progress' || cardEndpoint.lastError || cardEndpoint.startFailure
                            ? undefined
                            : fallbackLabel === i18n.t('离线')
                              ? undefined
                              : fallbackLabel
                        }
                      />
                    )
                  })}
                </div>
              ) : accounts.error && !accounts.loaded ? (
                <Card className="p-4">
                  <StatusState compact error={accounts.error} onRetry={accounts.refresh} />
                </Card>
              ) : accounts.loaded ? (
                <Card className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <Tile tone={1} size="md" className="shrink-0">
                      <Radio className="h-5 w-5" />
                    </Tile>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground">
                        {i18n.t('还没有连接渠道')}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {i18n.t('去插件中心安装适配器，接入 QQ、Telegram 等平台。')}
                      </p>
                    </div>
                  </div>
                  <Button asChild variant="secondary" size="sm" className="shrink-0">
                    <Link to="/plugins">
                      {i18n.t('安装适配器')}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </Card>
              ) : (
                <div
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                  aria-label={i18n.t('正在读取聊天账号')}
                >
                  <Skeleton className="h-28 rounded-[var(--console-card-radius)]" />
                  <Skeleton className="h-28 rounded-[var(--console-card-radius)]" />
                </div>
              )}
            </section>
          ) : null}

          {/* Compact 5-row Live Recent Activity Card */}
          <section
            aria-labelledby="recent-activity-title"
            className="console-glass-card p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="recent-activity-title"
                className="text-sm font-semibold text-foreground"
              >
                {i18n.t('最近运行动态')}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={recentLogsErrorsOnly}
                  onClick={() => setRecentLogsErrorsOnly((prev) => !prev)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
                    recentLogsErrorsOnly
                      ? 'border-danger/30 bg-danger-bg text-danger'
                      : 'border-border bg-transparent text-muted-foreground hover:bg-sunken hover:text-foreground',
                  )}
                >
                  <span>{i18n.t('仅错误')}</span>
                  {recentErrorCount > 0 ? (
                    <span className="tabular-nums opacity-80">{recentErrorCount}</span>
                  ) : null}
                </button>
                <Link
                  to="/logs"
                  className="inline-flex items-center gap-1 rounded-md text-xs font-medium text-muted-foreground no-underline transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  {i18n.t('查看全部日志')}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {!recentLogs || recentLogs.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                {recentActivityNotice(recentLogs, optional.logReadError, (text) => i18n.t(text))}
              </p>
            ) : !visibleRecentLogs || visibleRecentLogs.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                {i18n.t('最近动态中没有警告或错误日志')}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {visibleRecentLogs.map((entry) => {
                  const style = getRecentLogStyle(entry.level)
                  return (
                    <li key={entry.id}>
                      <Link
                        to={recentLogHref(entry)}
                        className="console-recent-log-row -mx-2 flex items-center gap-2.5 px-2 py-2 first:pt-1 last:pb-1 text-inherit no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                      >
                        <span
                          className={cn('h-1.5 w-1.5 shrink-0 rounded-full', style.dot)}
                          aria-hidden="true"
                        />
                        <span
                          className={cn(
                            'shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium uppercase leading-none',
                            style.pill,
                          )}
                        >
                          {entry.level}
                        </span>
                        {entry.source ? (
                          <span
                            className="max-w-[104px] shrink-0 truncate rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground"
                            title={entry.source}
                          >
                            {entry.source}
                          </span>
                        ) : null}
                        <span
                          className="min-w-0 flex-1 truncate text-xs text-foreground/90"
                          title={entry.message}
                        >
                          {entry.message}
                        </span>
                        <time
                          dateTime={entry.timestamp}
                          className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
                        >
                          {formatLogTime(entry.timestamp)}
                        </time>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right Column: System Running Posture & Telemetry */}
        {systemStatus ? (
          <section aria-labelledby="system-resources-title" className="min-w-0 space-y-3">
            <h2
              id="system-resources-title"
              className="text-[15px] font-semibold tracking-tight text-foreground"
            >
              {i18n.t('系统运行态势')}
            </h2>
            <SystemRingGauges
              status={systemStatus}
              onlineSummary={stats ? `${stats.endpoints.online}/${stats.endpoints.total}` : undefined}
              pluginSummary={stats ? `${stats.plugins.active}/${stats.plugins.total}` : undefined}
              commandCount={stats?.commands ?? null}
              uptimeText={uptimeText}
              history={telemetryHistory}
            />
          </section>
        ) : null}
      </div>

      {/* Sleek Compact AI Control Switch Bar */}
      {hostAvailable && !readOnly && controlState?.available ? (
        <section
          aria-label={i18n.t('AI 运行控制开关')}
          className="console-glass-card console-dashboard-control-strip rounded-[var(--console-card-radius)]"
        >
          <div className="console-dashboard-control-head">
            <span className="text-xs font-semibold text-foreground">
              {i18n.t('AI 运行控制开关')}
            </span>
          </div>
          <div className="console-control-bar">
            <div className="console-control-switches">
              {controlSwitches.map((item) => {
                const Icon = item.icon
                const active = Boolean(controlState.instance?.[item.key])
                const busy = controlUpdating === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={active}
                    disabled={controlUpdating !== null}
                    onClick={() => { void handleToggleControl(item.key) }}
                    className={cn(
                      'console-control-switch',
                      active && 'is-active',
                      active && item.danger && 'is-danger',
                      busy && 'opacity-60',
                    )}
                  >
                    <span className="console-control-switch-icon"><Icon /></span>
                    <span className="console-control-switch-label">{item.label}</span>
                    <span className="console-control-switch-track" aria-hidden="true">
                      <span className="console-control-switch-thumb" />
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </section>
      ) : null}

      {/* Collapsible Frosted Glass System Metrics & Runtime Environment Drawer */}
      <section
        className="console-glass-card overflow-hidden rounded-[var(--console-card-radius)]"
        aria-labelledby="resource-title"
      >
        <button
          id="system-details-trigger"
          type="button"
          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
          aria-expanded={detailsExpanded}
          aria-controls="system-details-panel"
          onClick={() => setDetailsExpanded((previous) => !previous)}
        >
          <span id="resource-title" className="flex items-center gap-2 text-sm font-medium text-foreground">
            {detailsExpanded ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            )}
            {i18n.t('系统指标与运行环境')}
          </span>
          {!detailsExpanded && systemStatus ? (
            <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">
              {formatMemory(systemStatus.memory.rss)} RSS · {systemStatus.platform} · Node{' '}
              {systemStatus.nodeVersion}
            </span>
          ) : null}
        </button>

        {detailsExpanded ? (
          <div
            id="system-details-panel"
            className="space-y-4 border-t border-border px-5 py-4"
          >
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-sm bg-sunken p-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MemoryStick className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('RSS 内存')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {systemStatus ? formatMemory(systemStatus.memory.rss) : '—'}
                </div>
              </div>

              <div className="rounded-sm bg-sunken p-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MemoryStick className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('Heap 内存')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {systemStatus
                    ? `${formatMemory(systemStatus.memory.heapUsed)} / ${formatMemory(systemStatus.memory.heapTotal)}`
                    : '—'}
                </div>
              </div>

              <div className="rounded-sm bg-sunken p-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('CPU 时间')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {systemStatus?.cpu ? formatCpuTime(systemStatus.cpu) : '—'}
                </div>
              </div>

              <div
                className="rounded-sm bg-sunken p-3"
                title={stats ? i18n.t("{0} 个正在运行", [stats.plugins.active]) : undefined}
              >
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Blocks className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('运行子插件')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {stats ? `${stats.plugins.active}/${stats.plugins.total}` : '—'}
                </div>
              </div>

              <div className="rounded-sm bg-sunken p-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Command className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('可用命令')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {stats?.commands ?? '—'}
                </div>
              </div>

              <div className="rounded-sm bg-sunken p-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Brain className="h-3.5 w-3.5" aria-hidden="true" />
                  Agent
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {optional.agentStatus === 'unavailable'
                    ? i18n.t('未装配')
                    : (optional.agents ?? '—')}
                </div>
              </div>

              <div className="rounded-sm bg-sunken p-3">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('工具数量')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {optional.tools ?? '—'}
                </div>
              </div>

              <div
                className="rounded-sm bg-sunken p-3"
                title={optional.mcp ? mcpDashboardDetail(optional.mcp, i18n.locale) : undefined}
              >
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Server className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('MCP 服务')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {optional.mcp
                    ? `${optional.mcp.connected}/${optional.mcp.total}`
                    : '—'}
                </div>
              </div>
            </div>

            <dl className="console-kv-list empty:hidden">
              <VersionHintRow enabled={canViewStatus} />
            </dl>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
              <Button variant="ghost" size="sm" onClick={() => navigate('/logs')}>
                <FileText className="h-3.5 w-3.5" />
                {i18n.t('查看运行日志')}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => navigate('/introspection')}>
                <Server className="h-3.5 w-3.5" />
                {i18n.t('打开能力目录')}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Right-hand Pending / Attention SlideOverDrawer */}
      <SlideOverDrawer
        open={attentionDrawerOpen}
        onOpenChange={setAttentionDrawerOpen}
        title={i18n.t('待处理')}
        description={
          !attention.allowed
            ? undefined
            : pendingCount > 0
              ? i18n.t('当前有 {0} 项需要关注的运行事项。', [pendingCount])
              : i18n.t('当前没有待处理事项，所有核心服务运行平稳')
        }
        footer={
          attention.allowed && (attention.active.length > 0 || hiddenAttentionCount > 0) ? (
            <Button asChild variant="secondary" size="sm" onClick={() => setAttentionDrawerOpen(false)}>
              <Link to={ATTENTION_PATH}>{i18n.t("查看全部 ({0})", [attention.active.length])}</Link>
            </Button>
          ) : undefined
        }
      >
        {!attention.allowed ? (
          <StatusState kind="forbidden" compact permissions={['status.view']} />
        ) : attention.instanceNotReady ? (
          (() => {
            const notice = attentionInstanceNotice(attention.state.data?.instance, i18n.locale)
            const Icon = notice.starting ? Loader2 : ServerOff
            return (
              <div
                className="flex flex-col items-center justify-center rounded-[var(--console-card-radius)] bg-[hsl(var(--console-sunken))] px-6 py-8 text-center"
                role="status"
                aria-live="polite"
              >
                <Icon className={cn('h-7 w-7 text-muted-foreground', notice.starting && 'animate-spin')} aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-foreground">{notice.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{notice.detail}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" size="sm" onClick={attention.refresh} disabled={attention.state.refreshing}>
                    <RefreshCw className={attention.state.refreshing ? 'animate-spin' : undefined} />
                    {i18n.t('重试')}
                  </Button>
                  <Button asChild variant="ghost" size="sm">
                    <Link to="/ops/instance" onClick={() => setAttentionDrawerOpen(false)}>
                      {i18n.t('查看实例')}
                    </Link>
                  </Button>
                </div>
              </div>
            )
          })()
        ) : attention.state.status === 'error' && !attention.state.data ? (
          <StatusState compact error={attention.state.error} onRetry={attention.refresh} />
        ) : attention.state.status === 'loading' && !attention.state.data ? (
          <div className="space-y-3" aria-label={i18n.t('正在读取需要处理的事项…')}>
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : (
          <div className="space-y-4">
            {attention.state.status === 'ready' && attention.state.error ? (
              <StatusState compact error={attention.state.error} onRetry={attention.refresh} />
            ) : null}

            {hasWaitingLogins ? (
              <div className="space-y-2">
                {waitingAccounts.map((endpoint) => (
                  <Link
                    key={`${endpoint.adapter}/${endpoint.name}`}
                    to={accountLoginHref(endpoint.adapter, endpoint.name)}
                    onClick={() => setAttentionDrawerOpen(false)}
                    className="flex items-center justify-between gap-3 rounded-[var(--console-card-radius)] bg-[hsl(var(--console-tint-5))] px-4 py-3 text-foreground no-underline transition-opacity hover:opacity-90"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold">{endpoint.name}</span>
                        <span className="rounded-full border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {endpoint.adapter}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {endpoint.transportLabel || endpointStatusLabel(endpoint, i18n.t, accounts.tasks)}
                      </p>
                    </div>
                    <WaitingLoginBadge endpoint={endpoint} />
                  </Link>
                ))}
                {unmatchedLoginTasks.map((task) => (
                  <Link
                    key={task.id}
                    to={accountLoginHref(task.adapter, task.endpointKey)}
                    onClick={() => setAttentionDrawerOpen(false)}
                    className="flex items-center justify-between gap-3 rounded-[var(--console-card-radius)] bg-[hsl(var(--console-tint-5))] px-4 py-3 text-foreground no-underline transition-opacity hover:opacity-90"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold">{task.endpointKey}</span>
                        <span className="rounded-full border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {task.adapter}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {loginTaskTypeLabel(task.type)}
                      </p>
                    </div>
                    <WaitingLoginBadge />
                  </Link>
                ))}
              </div>
            ) : null}

            {attention.active.length > 0 ? (
              <AttentionSummaryList items={attention.active.slice(0, DASHBOARD_ATTENTION_LIMIT)} />
            ) : !hasDrawerItems ? (
              <div
                className="flex flex-col items-center justify-center rounded-[var(--console-card-radius)] bg-[hsl(var(--console-sunken))] px-6 py-10 text-center"
                role="status"
              >
                <Tile tone={4} size="md">
                  <CheckCircle2 className="h-5 w-5" />
                </Tile>
                <p className="mt-3 text-sm font-semibold text-foreground">
                  {i18n.t('一切运行正常')}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {hiddenAttentionCount > 0
                    ? i18n.t('没有待处理的事项；另有 {0} 项被你推迟或忽略。', [hiddenAttentionCount])
                    : i18n.t('当前没有待处理事项，所有核心服务运行平稳')}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </SlideOverDrawer>

      {ConfirmDialogHost}
    </PageShell>
  )
}
