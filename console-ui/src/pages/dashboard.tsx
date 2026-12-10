import { translate } from '../i18n/locale.mjs'
import { useI18n } from '../i18n'
import { readErrorSummary } from '../utils/read-error.mjs'
import { logPayloadAvailability } from './logs/read-state.mjs'
import { summarizeOptional } from './dashboard-health'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Blocks,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Command,
  Cpu,
  FileText,
  MemoryStick,
  MessageSquare,
  Package,
  Radio,
  RefreshCw,
  RotateCw,
  Server,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { apiFetch } from '../utils/auth'
import { CONSOLE_REST, CONSOLE_RPC, ENDPOINT_RPC } from '../contracts/zhin-console'
import { requestConsole } from '../utils/console-rpc'
import { isDemoMode } from '../utils/demo-mode'
import { useToast } from '../components/toast'
import { FirstRunChecklist } from '../components/FirstRunChecklist'
import { SystemRingGauges, type TelemetrySample } from '../components/SystemRingGauges'
import { BotAccountCard, type BotAccountCardEndpoint } from '../components/BotAccountCard'
import { readEndpointList } from './endpoint-list-model.mjs'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { Button } from '../components/ui/button'
import { Alert, AlertDescription } from '../components/ui/alert'
import { Skeleton } from '../components/ui/skeleton'
import { SlideOverDrawer } from '../components/ui/drawer'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'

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
  cpu: { user: number; system: number }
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
  warningLogs: number | null
  agentStatus: 'unknown' | 'unavailable' | 'available'
  tools: number | null
  agents: number | null
  mcpServices: number | null
  connectedMcp: number | null
}

interface IntrospectionEnvelope {
  total?: number
  items?: Array<Record<string, unknown>>
}

interface AttentionItem {
  title: string
  detail: string
  path: string
  tone: 'warning' | 'danger' | 'neutral'
}

interface QuickLaunchItem {
  title: string
  path: string
  icon: typeof MessageSquare
  accentClass: string
}

interface RecentLogEntry {
  id: string
  level: string
  source: string
  message: string
  timestamp: string
}

const EMPTY_OPTIONAL: OptionalOverview = {
  logReadError: null,
  errorLogs: null,
  warningLogs: null,
  agentStatus: 'unknown',
  tools: null,
  agents: null,
  mcpServices: null,
  connectedMcp: null,
}

const DASHBOARD_REQUEST_TIMEOUT_MS = 8_000
const MAX_TELEMETRY_SAMPLES = 20
const RECENT_LOGS_LIMIT = 6
const ACK_LOG_ALERTS_KEY = 'zhin.console.dashboard.ack-log-alerts'

interface AckLogSnapshot {
  errorCount: number
  warningCount: number
}

function readAckLogSnapshot(): AckLogSnapshot | null {
  try {
    if (typeof window === 'undefined') return null
    const raw = window.localStorage.getItem(ACK_LOG_ALERTS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as AckLogSnapshot).errorCount === 'number' &&
      typeof (parsed as AckLogSnapshot).warningCount === 'number'
    ) {
      return {
        errorCount: (parsed as AckLogSnapshot).errorCount,
        warningCount: (parsed as AckLogSnapshot).warningCount,
      }
    }
    return null
  } catch {
    return null
  }
}

function writeAckLogSnapshot(snapshot: AckLogSnapshot | null): void {
  try {
    if (typeof window === 'undefined') return
    if (snapshot) window.localStorage.setItem(ACK_LOG_ALERTS_KEY, JSON.stringify(snapshot))
    else window.localStorage.removeItem(ACK_LOG_ALERTS_KEY)
  } catch {
    // Storage may be unavailable in private browsing mode.
  }
}

async function fetchOptionalData(path: string, signal: AbortSignal): Promise<unknown | null> {
  try {
    const response = await apiFetch(path, { signal })
    if (!response.ok) return null
    const body = await response.json()
    return body?.success === false ? null : body?.data ?? null
  } catch {
    return null
  }
}

async function fetchOptionalEndpoints(
  locale: 'zh-CN' | 'en' = 'zh-CN',
): Promise<BotAccountCardEndpoint[]> {
  try {
    const data = await requestConsole<{ endpoints: BotAccountCardEndpoint[] }>({
      type: ENDPOINT_RPC.LIST,
    })
    return readEndpointList(data, locale)
  } catch {
    return []
  }
}

async function fetchLogOverview(
  signal: AbortSignal,
  locale: 'zh-CN' | 'en' = 'zh-CN',
): Promise<{ data: unknown | null; error: string | null }> {
  try {
    const response = await apiFetch(CONSOLE_REST.LOGS_STATS, { signal })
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
): Promise<RecentLogEntry[]> {
  try {
    const response = await apiFetch(
      `${CONSOLE_REST.LOGS}?page=1&pageSize=${RECENT_LOGS_LIMIT}`,
      { signal },
    )
    if (!response.ok) return []
    const body = await response.json()
    if (body?.success !== true || !Array.isArray(body.data)) return []
    if (!logPayloadAvailability(body, locale).available) return []
    const entries: RecentLogEntry[] = []
    for (let index = 0; index < body.data.length && entries.length < RECENT_LOGS_LIMIT; index++) {
      const row = body.data[index]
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
    return []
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
        dot: 'bg-rose-500',
        pill: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
      }
    case 'warn':
    case 'warning':
      return {
        dot: 'bg-amber-500',
        pill: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
      }
    case 'info':
      return {
        dot: 'bg-teal-600 dark:bg-teal-400',
        pill: 'bg-teal-500/12 text-teal-700 dark:text-teal-300',
      }
    default:
      return {
        dot: 'bg-slate-400 dark:bg-slate-500',
        pill: 'bg-foreground/[0.06] text-muted-foreground dark:bg-white/[0.08]',
      }
  }
}

function readTotal(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null
  const total = (value as IntrospectionEnvelope).total
  return typeof total === 'number' ? total : null
}

function readMcpSummary(value: unknown): { total: number | null; connected: number | null } {
  if (!value || typeof value !== 'object') return { total: null, connected: null }
  const envelope = value as IntrospectionEnvelope
  const rows = Array.isArray(envelope.items) ? envelope.items : []
  return {
    total: typeof envelope.total === 'number' ? envelope.total : null,
    connected: rows.length ? rows.filter((row) => row.connected === true).length : 0,
  }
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

export default function HomePage() {
  const i18n = useI18n()
  const navigate = useNavigate()
  const scope = useInboxCacheScope()
  const [developerMode] = useDeveloperMode()
  const [stats, setStats] = useState<Stats | null>(null)
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null)
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>([])
  const [endpoints, setEndpoints] = useState<BotAccountCardEndpoint[]>([])
  const [recentLogs, setRecentLogs] = useState<RecentLogEntry[]>([])
  const [optional, setOptional] = useState<OptionalOverview>(EMPTY_OPTIONAL)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null)
  const [restartDialogOpen, setRestartDialogOpen] = useState(false)
  const [attentionDrawerOpen, setAttentionDrawerOpen] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [detailsExpanded, setDetailsExpanded] = useState(developerMode)
  const [showAllEndpoints, setShowAllEndpoints] = useState(false)
  const [ackLogSnapshot, setAckLogSnapshot] = useState<AckLogSnapshot | null>(readAckLogSnapshot)
  const requestRef = useRef(0)
  const requestAbortRef = useRef<AbortController | null>(null)
  const readOnly = isDemoMode()
  const { success, error: toastError } = useToast()

  useEffect(() => {
    setDetailsExpanded(developerMode)
  }, [developerMode])

  const fetchDashboard = useCallback(async (background = false) => {
    requestAbortRef.current?.abort()
    const controller = new AbortController()
    requestAbortRef.current = controller
    const requestId = ++requestRef.current
    if (background) setRefreshing(true)
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(DASHBOARD_REQUEST_TIMEOUT_MS),
      ])
      const [statsResponse, statusResponse, logs, recentLogEntries, tools, agents, mcp, endpointList] = await Promise.all([
        apiFetch(CONSOLE_REST.STATS, { signal }),
        apiFetch(CONSOLE_REST.SYSTEM_STATUS, { signal }),
        fetchLogOverview(signal, i18n.locale),
        fetchRecentLogs(signal, i18n.locale),
        fetchOptionalData(`${CONSOLE_REST.INTROSPECTION}/tools?page=1&pageSize=1`, signal),
        fetchOptionalData(`${CONSOLE_REST.INTROSPECTION}/bindings?page=1&pageSize=1`, signal),
        fetchOptionalData(`${CONSOLE_REST.INTROSPECTION}/mcp?page=1&pageSize=100`, signal),
        fetchOptionalEndpoints(i18n.locale),
      ])
      if (requestId !== requestRef.current) return
      if (!statsResponse.ok || !statusResponse.ok) throw new Error(i18n.t('无法读取 Host 状态'))

      const [statsBody, statusBody] = await Promise.all([
        statsResponse.json(),
        statusResponse.json(),
      ])
      if (requestId !== requestRef.current) return
      if (!statsBody.success || !statusBody.success) throw new Error(i18n.t('Host 返回了无效状态'))

      const nextStatus: SystemStatus = statusBody.data
      setStats(statsBody.data)
      setSystemStatus(nextStatus)
      setEndpoints(endpointList)
      setRecentLogs(recentLogEntries)
      setError(null)

      if (nextStatus?.memory) {
        const rssMb = Number.isFinite(nextStatus.memory.rss)
          ? Math.max(0, Math.round(nextStatus.memory.rss / (1024 * 1024)))
          : 0
        const heapMb = Number.isFinite(nextStatus.memory.heapUsed)
          ? Math.max(0, Math.round(nextStatus.memory.heapUsed / (1024 * 1024)))
          : 0
        const sample: TelemetrySample = {
          rssMb,
          heapMb,
          time: formatSampleTime(new Date()),
        }
        setTelemetryHistory((previous) => [...previous.slice(-(MAX_TELEMETRY_SAMPLES - 1)), sample])
      }

      const optionalSummary = summarizeOptional(logs.data, agents)
      const mcpSummary = readMcpSummary(mcp)
      setOptional({
        ...optionalSummary,
        logReadError: logs.error,
        tools: readTotal(tools),
        agents: readTotal(agents),
        mcpServices: mcpSummary.total,
        connectedMcp: mcpSummary.connected,
      })
      setLastUpdatedAt(Date.now())
    } catch (caught) {
      if (requestId !== requestRef.current || controller.signal.aborted) return
      const reason = caught as Error
      setStats(null)
      setSystemStatus(null)
      setEndpoints([])
      setRecentLogs([])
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
  }, [i18n])

  useEffect(() => {
    requestAbortRef.current?.abort()
    setStats(null)
    setSystemStatus(null)
    setTelemetryHistory([])
    setEndpoints([])
    setRecentLogs([])
    setOptional(EMPTY_OPTIONAL)
    setError(null)
    setLastUpdatedAt(null)
    setLoading(true)
    void fetchDashboard()
    const interval = window.setInterval(() => void fetchDashboard(), 10000)
    return () => {
      requestRef.current += 1
      requestAbortRef.current?.abort()
      window.clearInterval(interval)
    }
  }, [fetchDashboard, scope])

  useEffect(() => {
    if (!ackLogSnapshot || optional.errorLogs === null || optional.warningLogs === null) return
    if (
      optional.errorLogs < ackLogSnapshot.errorCount ||
      optional.warningLogs < ackLogSnapshot.warningCount
    ) {
      const next: AckLogSnapshot = {
        errorCount: Math.min(ackLogSnapshot.errorCount, optional.errorLogs),
        warningCount: Math.min(ackLogSnapshot.warningCount, optional.warningLogs),
      }
      setAckLogSnapshot(next)
      writeAckLogSnapshot(next)
    }
  }, [ackLogSnapshot, optional.errorLogs, optional.warningLogs])

  const handleAcknowledgeLogs = useCallback(() => {
    const next: AckLogSnapshot = {
      errorCount: optional.errorLogs ?? 0,
      warningCount: optional.warningLogs ?? 0,
    }
    setAckLogSnapshot(next)
    writeAckLogSnapshot(next)
  }, [optional.errorLogs, optional.warningLogs])

  const offlineEndpoints = Math.max(
    0,
    (stats?.endpoints.total ?? 0) - (stats?.endpoints.online ?? 0),
  )
  const hostAvailable = stats !== null && systemStatus !== null
  const disconnectedMcp = Math.max(0, (optional.mcpServices ?? 0) - (optional.connectedMcp ?? 0))
  const hasUnackErrors =
    optional.errorLogs !== null &&
    optional.errorLogs > 0 &&
    (!ackLogSnapshot || optional.errorLogs > ackLogSnapshot.errorCount)
  const hasUnackWarnings =
    optional.warningLogs !== null &&
    optional.warningLogs > 0 &&
    (!ackLogSnapshot || optional.warningLogs > ackLogSnapshot.warningCount)
  const healthy =
    hostAvailable &&
    offlineEndpoints === 0 &&
    disconnectedMcp === 0 &&
    optional.errorLogs !== null &&
    !hasUnackErrors

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = []
    if (!stats && error) {
      return [
        {
          title: i18n.t('Host 暂时不可达'),
          detail: i18n.t('控制面仍可继续使用；恢复连接后会自动刷新运行状态。'),
          path: '/logs',
          tone: 'danger',
        },
      ]
    }
    if ((stats?.endpoints.total ?? 0) === 0) {
      items.push({
        title: i18n.t('还没有连接渠道'),
        detail: i18n.t('先用 Sandbox 验证，再接入真实平台。'),
        path: '/plugins?tab=marketplace',
        tone: 'neutral',
      })
    } else if (offlineEndpoints > 0) {
      const firstOffline = endpoints.find((endpoint) => endpoint.status !== 'online' && !endpoint.connected)
      items.push({
        title: i18n.t('{0} 个渠道离线', [offlineEndpoints]),
        detail: i18n.t('检查凭据、网络和适配器日志。'),
        path: firstOffline
          ? firstOffline.adapter === 'sandbox'
            ? '/chat'
            : `/${encodeURIComponent(firstOffline.adapter)}/${encodeURIComponent(firstOffline.name)}`
          : '/plugins',
        tone: 'warning',
      })
    }
    if (disconnectedMcp > 0) {
      items.push({
        title: i18n.t('{0} 个 MCP 服务未连接', [disconnectedMcp]),
        detail: i18n.t('Agent 暂时无法调用这些服务提供的工具。'),
        path: '/introspection?tab=mcp',
        tone: 'warning',
      })
    }
    if (hasUnackErrors) {
      items.push({
        title: i18n.t('历史错误 {0} 条', [optional.errorLogs]),
        detail: i18n.t('打开错误日志排查异常原因。'),
        path: '/logs?level=error',
        tone: 'danger',
      })
    }
    if (hasUnackWarnings) {
      items.push({
        title: i18n.t('历史警告 {0} 条', [optional.warningLogs]),
        detail: i18n.t('打开警告日志查看运行提示。'),
        path: '/logs?level=warn',
        tone: 'warning',
      })
    }
    if (optional.errorLogs === null) {
      items.push({
        title: i18n.t('日志状态暂时不可读'),
        detail:
          optional.logReadError ??
          i18n.t('尚无法确认是否有运行错误，请打开日志页检查读取详情。'),
        path: '/logs',
        tone: 'warning',
      })
    }
    return items.slice(0, 5)
  }, [error, offlineEndpoints, disconnectedMcp, endpoints, hasUnackErrors, hasUnackWarnings, optional, stats, i18n])

  const quickLaunchItems = useMemo<QuickLaunchItem[]>(
    () => [
      {
        title: i18n.t('开始会话'),
        path: '/chat',
        icon: MessageSquare,
        accentClass: 'bg-[#ECFEFF] text-[#0891B2] dark:bg-[#0891B2]/20 dark:text-cyan-300',
      },
      {
        title: i18n.t('配置 AI 能力'),
        path: '/ai',
        icon: Sparkles,
        accentClass: 'bg-[#ECFDF5] text-[#059669] dark:bg-emerald-500/20 dark:text-emerald-300',
      },
      {
        title: i18n.t('插件中心'),
        path: '/plugins',
        icon: Package,
        accentClass: 'bg-[#F0FDFA] text-[#0D9488] dark:bg-teal-500/20 dark:text-teal-300',
      },
      {
        title: i18n.t('定时任务'),
        path: '/schedules',
        icon: Clock,
        accentClass: 'bg-[#FFFBEB] text-[#D97706] dark:bg-amber-500/20 dark:text-amber-300',
      },
    ],
    [i18n],
  )

  const handleRestart = async () => {
    setRestarting(true)
    try {
      await requestConsole({ type: CONSOLE_RPC.SYSTEM_RESTART })
      success(i18n.t('重启请求已发送，连接将在服务恢复后自动重连'))
      window.setTimeout(() => window.location.reload(), 3000)
    } catch {
      toastError(i18n.t('重启请求未能发送'))
      setRestarting(false)
    }
  }

  const uptimeText = systemStatus ? formatUptime(systemStatus.uptime, i18n.locale) : null

  const statusHeadline = !hostAvailable
    ? i18n.t('连接异常')
    : attentionItems.length > 0
      ? i18n.t('有 {0} 项需要处理', [attentionItems.length])
      : i18n.t('机器人运行正常')

  const statusPillClass = !hostAvailable
    ? 'border-rose-500/25 bg-rose-500/12 text-rose-700 dark:text-rose-300'
    : healthy && attentionItems.length === 0
      ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
      : 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300'

  const statusDotClass = !hostAvailable
    ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.6)]'
    : healthy && attentionItems.length === 0
      ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]'
      : 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.6)]'

  if (loading) {
    return (
      <div
        className="console-dashboard console-overview-page space-y-6"
        aria-label={i18n.t('正在加载工作台')}
      >
        <Skeleton className="h-12 rounded-2xl" />
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Skeleton className="h-36 rounded-2xl" />
              <Skeleton className="h-36 rounded-2xl" />
              <Skeleton className="h-36 rounded-2xl" />
              <Skeleton className="h-36 rounded-2xl" />
            </div>
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-44 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
            <Skeleton className="h-32 rounded-2xl" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="console-dashboard console-overview-page mx-auto w-full max-w-[1260px] space-y-6">
      {/* Top airy header bar */}
      <header
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        aria-labelledby="dashboard-title"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1
            id="dashboard-title"
            className="text-2xl font-semibold tracking-tight text-foreground"
          >
            {i18n.t('总览')}
          </h1>
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium tabular-nums backdrop-blur-sm ${statusPillClass}`}
            role="status"
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`} aria-hidden="true" />
            <span>
              {statusHeadline}
              {uptimeText ? ` · ${uptimeText}` : ''}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAttentionDrawerOpen(true)}
            aria-label={i18n.t('打开待处理事项')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-all hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              attentionItems.length > 0
                ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-300'
                : 'border-[#E2EBF0] bg-white text-[#047857] dark:border-white/[0.08] dark:bg-[#111922] dark:text-emerald-300'
            }`}
          >
            {attentionItems.length > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{i18n.t('待处理')}</span>
            <span
              className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                attentionItems.length > 0
                  ? 'bg-[#F59E0B]/20 text-[#B45309] dark:bg-amber-400/25 dark:text-amber-200'
                  : 'bg-[#ECFDF5] text-[#047857] dark:bg-emerald-500/20 dark:text-emerald-300'
              }`}
            >
              {attentionItems.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void fetchDashboard(true)}
            disabled={refreshing}
            aria-label={i18n.t('刷新工作台')}
            className="console-glass-card inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-foreground transition-all hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {i18n.t('刷新')}
          </button>
          {!readOnly ? (
            <button
              type="button"
              onClick={() => setRestartDialogOpen(true)}
              aria-label={i18n.t('重启服务')}
              className="console-glass-card inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-foreground transition-all hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              {i18n.t('重启')}
            </button>
          ) : null}
        </div>
      </header>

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

      {/* Dismissible First-Run Onboarding Checklist */}
      {hostAvailable ? (
        <FirstRunChecklist
          hasOnlineEndpoint={endpoints.some(
            (endpoint) =>
              endpoint.adapter !== 'sandbox' &&
              (endpoint.status === 'online' || endpoint.connected),
          )}
          hasAiReady={optional.agentStatus === 'available' && (optional.agents ?? 0) > 0}
          hasPlugins={(stats?.plugins.active ?? 0) > 0}
        />
      ) : null}

      {/* Asymmetric 2-Column Command Grid */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(420px,1fr)]">
        {/* Left Column: Quick Launch + Online Bot Accounts + Recent Activity */}
        <div className="min-w-0 space-y-5">
          {/* Quick Launch Strip */}
          <nav aria-label={i18n.t('快捷入口')} className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {quickLaunchItems.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className="group flex min-w-0 items-center gap-2.5 rounded-2xl border border-[#E2EBF0] bg-white px-3.5 py-2.5 text-foreground no-underline transition-all hover:border-[#0891B2]/40 hover:bg-[#F7FCFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 dark:border-white/[0.08] dark:bg-[#111922] dark:hover:border-cyan-400/30 dark:hover:bg-[#15202B]"
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${item.accentClass}`}
                    aria-hidden="true"
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                    {item.title}
                  </span>
                  <ArrowRight
                    className="h-3 w-3 shrink-0 text-muted-foreground/60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#0891B2]"
                    aria-hidden="true"
                  />
                </Link>
              )
            })}
          </nav>

          <section aria-labelledby="bot-accounts-title" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="bot-accounts-title"
                className="text-[15px] font-semibold tracking-tight text-foreground"
              >
                {i18n.t('在线 Bot 账号')}
              </h2>
              {endpoints.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAllEndpoints((prev) => !prev)}
                  aria-expanded={showAllEndpoints}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  {showAllEndpoints
                    ? i18n.t('收起')
                    : i18n.t('展开全部 ({0})', [endpoints.length])}
                </button>
              ) : null}
            </div>

            {endpoints.length > 0 ? (
              <div className={endpoints.length === 1 ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 sm:grid-cols-2'}>
                {(showAllEndpoints ? endpoints : endpoints.slice(0, 6)).map((endpoint, index) => (
                  <BotAccountCard
                    key={`${endpoint.adapter}-${endpoint.name}-${index}`}
                    endpoint={endpoint}
                  />
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#E2EBF0] bg-white p-6 sm:flex-row sm:items-center dark:border-white/[0.08] dark:bg-[#111922]">
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ECFEFF] text-[#0891B2] dark:bg-[#0891B2]/20 dark:text-cyan-300"
                    aria-hidden="true"
                  >
                    <Radio className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-foreground">
                      {i18n.t('还没有连接渠道')}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {i18n.t('前往插件中心安装适配器，接入 QQ、Telegram、Discord 等聊天平台。')}
                    </p>
                  </div>
                </div>
                <Link
                  to="/plugins"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#0891B2]/25 bg-[#ECFEFF] px-3.5 py-1.5 text-xs font-medium text-[#0E7490] no-underline transition-colors hover:bg-[#CFFAFE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 dark:border-cyan-400/25 dark:bg-[#0891B2]/20 dark:text-cyan-200 dark:hover:bg-[#0891B2]/30"
                >
                  {i18n.t('安装适配器')}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </section>

          {/* Live Recent Activity Card */}
          <section
            aria-labelledby="recent-activity-title"
            className="rounded-2xl border border-[#E2EBF0] bg-white p-5 dark:border-white/[0.08] dark:bg-[#111922]"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="recent-activity-title"
                className="text-sm font-semibold text-foreground"
              >
                {i18n.t('最近运行动态')}
              </h2>
              <Link
                to="/logs"
                className="inline-flex items-center gap-1 rounded-md text-xs font-medium text-muted-foreground no-underline transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                {i18n.t('查看全部日志')}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {recentLogs.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                {i18n.t('暂无近期运行记录')}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-foreground/[0.06] dark:divide-white/[0.06]">
                {recentLogs.map((entry) => {
                  const style = getRecentLogStyle(entry.level)
                  return (
                    <li
                      key={entry.id}
                      className="flex items-center gap-2.5 py-2 first:pt-0.5 last:pb-0.5"
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`}
                        aria-hidden="true"
                      />
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium uppercase leading-none ${style.pill}`}
                      >
                        {entry.level}
                      </span>
                      {entry.source ? (
                        <span
                          className="max-w-[104px] shrink-0 truncate rounded bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground dark:bg-white/[0.07]"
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

      {/* Collapsible Frosted Glass System Metrics & Runtime Environment Drawer */}
      <section
        className="console-glass-card overflow-hidden rounded-2xl"
        aria-labelledby="system-details-trigger"
      >
        <button
          id="system-details-trigger"
          type="button"
          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
          aria-expanded={detailsExpanded}
          aria-controls="system-details-panel"
          onClick={() => setDetailsExpanded((previous) => !previous)}
        >
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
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
            className="space-y-4 border-t border-foreground/[0.07] px-5 py-4 dark:border-white/[0.07]"
          >
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MemoryStick className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('RSS 内存')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {systemStatus ? formatMemory(systemStatus.memory.rss) : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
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

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('CPU 时间')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {systemStatus ? formatCpuTime(systemStatus.cpu) : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Blocks className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('运行子插件')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {stats ? `${stats.plugins.active}/${stats.plugins.total}` : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Command className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('可用命令')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {stats?.commands ?? '—'}
                </div>
              </div>

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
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

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('工具数量')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {optional.tools ?? '—'}
                </div>
              </div>

              <div className="rounded-xl border border-foreground/[0.06] bg-background/45 p-3 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Server className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('MCP 服务')}
                </div>
                <div className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
                  {optional.mcpServices !== null
                    ? `${optional.connectedMcp ?? 0}/${optional.mcpServices}`
                    : '—'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-foreground/[0.07] pt-3 dark:border-white/[0.07]">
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

      <SlideOverDrawer
        open={attentionDrawerOpen}
        onOpenChange={setAttentionDrawerOpen}
        title={i18n.t('待处理')}
        description={
          attentionItems.length > 0
            ? i18n.t('当前有 {0} 项需要关注的运行事项。', [attentionItems.length])
            : i18n.t('当前没有待处理事项，所有核心服务运行平稳')
        }
        footer={
          hasUnackErrors || hasUnackWarnings ? (
            <Button variant="outline" size="sm" onClick={handleAcknowledgeLogs}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {i18n.t('标记日志已读')}
            </Button>
          ) : undefined
        }
      >
        {attentionItems.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center rounded-2xl border border-[#E2EBF0] bg-[#F7FCFA] px-6 py-10 text-center dark:border-white/[0.08] dark:bg-emerald-500/[0.06]"
            role="status"
          >
            <span
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#059669] dark:bg-emerald-500/20 dark:text-emerald-300"
              aria-hidden="true"
            >
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-semibold text-foreground">
              {i18n.t('一切运行正常')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {i18n.t('当前没有待处理事项，所有核心服务运行平稳')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {attentionItems.map((item) => {
              const toneStyle =
                item.tone === 'danger'
                  ? {
                      card: 'border-rose-200/80 bg-rose-50/40 dark:border-rose-500/20 dark:bg-rose-500/[0.07]',
                      icon: 'bg-rose-500/12 text-rose-600 dark:text-rose-300',
                    }
                  : item.tone === 'warning'
                    ? {
                        card: 'border-amber-200/80 bg-[#FFFBEB]/70 dark:border-amber-400/20 dark:bg-amber-500/[0.07]',
                        icon: 'bg-amber-500/15 text-[#B45309] dark:text-amber-300',
                      }
                    : {
                        card: 'border-[#E2EBF0] bg-white dark:border-white/[0.08] dark:bg-[#111922]',
                        icon: 'bg-[#ECFEFF] text-[#0891B2] dark:bg-[#0891B2]/20 dark:text-cyan-300',
                      }
              return (
                <div
                  key={item.title}
                  className={`flex flex-col gap-3 rounded-2xl border p-4 ${toneStyle.card}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${toneStyle.icon}`}
                      aria-hidden="true"
                    >
                      {item.tone === 'neutral' ? (
                        <Sparkles className="h-4 w-4" />
                      ) : (
                        <AlertTriangle className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setAttentionDrawerOpen(false)
                        navigate(item.path)
                      }}
                    >
                      {i18n.t('去处理')}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </SlideOverDrawer>

      {!readOnly ? (
        <Dialog open={restartDialogOpen} onOpenChange={setRestartDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{i18n.t('重启 Zhin 服务')}</DialogTitle>
              <DialogDescription>
                {i18n.t(
                  '所有连接将断开，进行中的对话可能被中止。通过 zhin runtime start 启动的前台和 daemon 服务会自动重新启动；--once 模式不会自动恢复。若使用自定义启动器，请确认其重启机制。',
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">{i18n.t('取消')}</Button>
              </DialogClose>
              <Button
                variant="destructive"
                onClick={() => {
                  setRestartDialogOpen(false)
                  void handleRestart()
                }}
                disabled={restarting}
              >
                {restarting ? <RotateCw className="animate-spin" /> : <RotateCw />}
                {restarting ? i18n.t('正在重启') : i18n.t('确认重启')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
