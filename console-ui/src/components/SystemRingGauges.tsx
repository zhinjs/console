import type * as React from 'react'
import { useId } from 'react'
import { Blocks, Clock, Cpu, HardDrive, Monitor, Terminal } from 'lucide-react'
import { cn } from '@zhin.js/console-ui'
import { useI18n } from '../i18n'

export interface SystemRingStatus {
  uptime?: number
  memory?: { rss?: number; heapUsed?: number; heapTotal?: number; external?: number }
  osMemory?: { freeMem: number; totalMem: number }
  cpu?: { user: number; system: number }
  platform?: string
  arch?: string
  pid?: number
  nodeVersion?: string
  hostname?: string
  cpuCount?: number
  cpuModel?: string
  loadavg?: readonly [number, number, number]
  disk?: { totalBytes: number; freeBytes: number; usedBytes: number; mount?: string }
}

export interface TelemetrySample {
  rssMb: number
  heapMb: number
  time: string
}

export interface SystemRingGaugesProps {
  status: SystemRingStatus | null
  onlineSummary?: string
  pluginSummary?: string
  commandCount?: number | null
  uptimeText?: string | null
  history?: ReadonlyArray<TelemetrySample>
  telemetryHistory?: ReadonlyArray<{ rssMb: number; heapMb: number; label: string }>
}

const SURFACE_CARD =
  'rounded-2xl border border-[color:var(--console-border-subtle)] bg-[hsl(var(--console-surface))]'

const RING_SIZE = 86
const RING_CENTER = RING_SIZE / 2
const RING_RADIUS = 34
const RING_STROKE = 7
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const MINI_RING_SIZE = 54
const MINI_RING_CENTER = MINI_RING_SIZE / 2
const MINI_RING_RADIUS = 21
const MINI_RING_STROKE = 5.5
const MINI_RING_CIRCUMFERENCE = 2 * Math.PI * MINI_RING_RADIUS

const CHART_W = 340
const CHART_H = 108
const CHART_PAD_X = 6
const CHART_PAD_TOP = 12
const CHART_PAD_BOTTOM = 6

type RingPaletteKey = 'cpu' | 'ram' | 'node'

const RING_GRADIENTS: Record<RingPaletteKey, readonly [string, string]> = {
  cpu: ['hsl(var(--console-chart-1))', 'hsl(var(--console-primary))'],
  ram: ['hsl(var(--console-chart-5))', 'hsl(var(--console-danger))'],
  node: ['hsl(var(--console-chart-2))', 'hsl(var(--console-ok))'],
}

function resolveRingGradient(
  percent: number | null,
  palette: RingPaletteKey,
): readonly [string, string] {
  if (palette !== 'node' && percent !== null && percent >= 96) {
    return ['hsl(var(--console-chart-5))', 'hsl(var(--console-danger))']
  }
  return RING_GRADIENTS[palette]
}

function resolveDiskGradient(percent: number): readonly [string, string] {
  if (percent >= 92) return ['hsl(var(--console-chart-5))', 'hsl(var(--console-danger))']
  if (percent >= 80) return ['hsl(var(--console-chart-4))', 'hsl(var(--console-warn))']
  return ['hsl(var(--console-chart-1))', 'hsl(var(--console-chart-2))']
}

function formatPlatformLabel(platform?: string, arch?: string): string {
  const map: Record<string, string> = {
    darwin: 'macOS',
    linux: 'Linux',
    win32: 'Windows',
    freebsd: 'FreeBSD',
  }
  const osName = platform ? (map[platform] ?? platform) : null
  return [osName, arch || null].filter(Boolean).join(' · ') || '—'
}

function formatGiB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  const gib = bytes / (1024 * 1024 * 1024)
  return `${gib >= 10 ? gib.toFixed(1) : gib.toFixed(2)} GB`
}

function formatMiB(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

function formatCpuTime(cpu: { user: number; system: number }): string {
  const totalMs = (cpu.user + cpu.system) / 1000
  if (!Number.isFinite(totalMs) || totalMs < 0) return '—'
  if (totalMs >= 1000) return `${(totalMs / 1000).toFixed(1)} s`
  return `${Math.round(totalMs)} ms`
}

function formatShortUptime(seconds: number | undefined, t: (key: string, params?: unknown[]) => string): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return t('{0} 天 {1} 小时', [days, hours])
  if (hours > 0) return t('{0} 小时 {1} 分钟', [hours, minutes])
  return t('{0} 分钟', [Math.max(minutes, 1)])
}

function shortenCpuModel(raw?: string): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw
    .replace(/\(R\)|\(TM\)|\(C\)|®|™/gi, '')
    .replace(/\bCPU\s*@.*$/i, '')
    .replace(/\s*@\s*[\d.]+\s*[GM]Hz.*$/i, '')
    .replace(/\b\d+-Core\s+Processor\b/i, '')
    .replace(/\bProcessor\b/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || null
}

interface Point {
  x: number
  y: number
}

function buildSmoothLinePath(points: readonly Point[]): string {
  if (points.length === 0) return ''
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

function buildSmoothAreaPath(points: readonly Point[], baselineY: number): string {
  if (points.length < 2) return ''
  const line = buildSmoothLinePath(points)
  const first = points[0]
  const last = points[points.length - 1]
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`
}

interface RingCardProps {
  idPrefix: string
  palette: RingPaletteKey
  title: string
  badge?: string | null
  ariaLabel: string
  percent: number | null
  primaryLine: string
  secondaryLine?: string | null
  tooltip?: string
}

function RingMetricCard({
  idPrefix,
  palette,
  title,
  badge,
  ariaLabel,
  percent,
  primaryLine,
  secondaryLine,
  tooltip,
}: RingCardProps): React.ReactElement {
  const clamped = percent === null ? 0 : Math.min(100, Math.max(0, percent))
  const dashOffset = RING_CIRCUMFERENCE * (1 - clamped / 100)
  const [fromColor, toColor] = resolveRingGradient(percent, palette)
  const gradientId = `${idPrefix}-ring-${palette}`

  const badgeClass =
    palette === 'cpu'
      ? 'bg-[hsl(var(--console-primary-soft))] text-[hsl(var(--console-brand-text))]'
      : palette === 'ram'
        ? 'bg-[hsl(var(--console-danger-bg))] text-[hsl(var(--console-danger))]'
        : 'bg-[hsl(var(--console-ok-bg))] text-[hsl(var(--console-ok))]'

  return (
    <div
      className={cn(SURFACE_CARD, 'flex min-w-0 flex-col justify-between p-3.5')}
      title={tooltip ?? primaryLine}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
        <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-foreground">{title}</span>
        {badge ? (
          <span
            className={cn(
              'min-w-0 max-w-full truncate rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums leading-none',
              badgeClass,
            )}
          >
            {badge}
          </span>
        ) : null}
      </div>

      <div className="my-3 flex items-center justify-center">
        <div
          role="img"
          aria-label={ariaLabel}
          className="relative flex h-[86px] w-[86px] shrink-0 items-center justify-center"
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={fromColor} />
                <stop offset="100%" stopColor={toColor} />
              </linearGradient>
            </defs>
            <circle
              cx={RING_CENTER}
              cy={RING_CENTER}
              r={RING_RADIUS}
              fill="none"
              stroke="currentColor"
              strokeWidth={RING_STROKE}
              className="text-foreground/[0.07] dark:text-white/[0.08]"
            />
            {percent !== null ? (
              <circle
                cx={RING_CENTER}
                cy={RING_CENTER}
                r={RING_RADIUS}
                fill="none"
                stroke={`url(#${gradientId})`}
                strokeWidth={RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            ) : null}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="text-lg font-semibold tracking-tight tabular-nums text-foreground">
              {percent !== null ? `${percent}%` : '—'}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-0.5 border-t border-[color:var(--console-border-subtle)] pt-2.5 text-center">
        <div className="truncate text-[11px] font-medium tabular-nums text-foreground/90">
          {primaryLine}
        </div>
        {secondaryLine ? (
          <div className="truncate font-mono text-[10px] tabular-nums text-muted-foreground">
            {secondaryLine}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function SystemRingGauges({
  status,
  onlineSummary,
  pluginSummary,
  commandCount,
  uptimeText,
  history,
  telemetryHistory,
}: SystemRingGaugesProps): React.ReactElement | null {
  const i18n = useI18n()
  const idPrefix = useId().replace(/:/g, '')

  if (!status) return null

  // 1. Top 4 Compact Environment & Capability Micro-Cards
  const platformDisplay = formatPlatformLabel(status.platform, status.arch)
  const hostname = status.hostname?.trim() || null
  const nodeVersionText = status.nodeVersion
    ? status.nodeVersion.startsWith('v')
      ? `${status.nodeVersion}`
      : `v${status.nodeVersion}`
    : 'Node.js'
  const runtimeSubtext =
    typeof status.pid === 'number' && Number.isFinite(status.pid)
      ? `PID ${status.pid}`
      : typeof status.cpuCount === 'number' && status.cpuCount > 0
        ? i18n.t('{0} 核处理器', [status.cpuCount])
        : status.platform || '—'
  const formattedUptime = uptimeText || formatShortUptime(status.uptime, i18n.t)
  const pluginHeadline = pluginSummary ? i18n.t('{0} 插件', [pluginSummary]) : '—'
  const capabilitySubtext = [
    typeof commandCount === 'number' ? i18n.t('{0} 指令', [commandCount]) : null,
    onlineSummary ? i18n.t('{0} 账号', [onlineSummary]) : null,
  ]
    .filter(Boolean)
    .join(' · ') || '—'

  // 2. Ring 1: CPU
  const isWindowsStubLoad =
    status.platform === 'win32' &&
    Array.isArray(status.loadavg) &&
    status.loadavg[0] === 0 &&
    status.loadavg[1] === 0 &&
    status.loadavg[2] === 0

  const hasLoadCpu =
    !isWindowsStubLoad &&
    Array.isArray(status.loadavg) &&
    Number.isFinite(status.loadavg[0]) &&
    status.loadavg[0] >= 0 &&
    typeof status.cpuCount === 'number' &&
    Number.isFinite(status.cpuCount) &&
    status.cpuCount > 0

  const cpuPercent = hasLoadCpu
    ? Math.min(100, Math.max(0, Math.round((status.loadavg![0] / status.cpuCount!) * 100)))
    : null

  const loadAverageTriplet =
    hasLoadCpu &&
    Array.isArray(status.loadavg) &&
    status.loadavg.length >= 3 &&
    Number.isFinite(status.loadavg[0]) &&
    Number.isFinite(status.loadavg[1]) &&
    Number.isFinite(status.loadavg[2])
      ? ([status.loadavg[0], status.loadavg[1], status.loadavg[2]] as const)
      : null

  const shortCpuModel = shortenCpuModel(status.cpuModel)
  const cpuBadge =
    typeof status.cpuCount === 'number' && Number.isFinite(status.cpuCount) && status.cpuCount > 0
      ? i18n.t('{0} 核', [status.cpuCount])
      : null

  const cpuPrimary =
    shortCpuModel ??
    (status.cpu ? formatCpuTime(status.cpu) : cpuBadge ?? '—')

  const cpuSecondary = loadAverageTriplet
    ? `${loadAverageTriplet[0].toFixed(2)} / ${loadAverageTriplet[1].toFixed(2)} / ${loadAverageTriplet[2].toFixed(2)}`
    : status.cpu
      ? `${i18n.t('CPU 时间')} ${formatCpuTime(status.cpu)}`
      : null

  const cpuTooltip = [
    cpuBadge,
    loadAverageTriplet
      ? `${i18n.t('系统负载 (1m / 5m / 15m)')}: ${loadAverageTriplet[0].toFixed(2)} / ${loadAverageTriplet[1].toFixed(2)} / ${loadAverageTriplet[2].toFixed(2)}`
      : status.cpu
        ? `${i18n.t('CPU 时间')} ${formatCpuTime(status.cpu)}`
        : null,
    status.cpuModel?.trim() || null,
  ]
    .filter(Boolean)
    .join(' · ')

  // Ring 2: RAM (OS memory)
  const hasOsMemory =
    Boolean(status.osMemory) &&
    Number.isFinite(status.osMemory!.totalMem) &&
    status.osMemory!.totalMem > 0 &&
    Number.isFinite(status.osMemory!.freeMem)

  const usedOsMem = hasOsMemory
    ? Math.max(0, status.osMemory!.totalMem - status.osMemory!.freeMem)
    : 0
  const freeOsMem = hasOsMemory ? Math.max(0, status.osMemory!.freeMem) : 0
  const ramPercent = hasOsMemory
    ? Math.min(100, Math.max(0, Math.round((usedOsMem / status.osMemory!.totalMem) * 100)))
    : null
  const ramBadge = hasOsMemory ? formatGiB(status.osMemory!.totalMem) : null
  const ramPrimary = hasOsMemory
    ? `${formatGiB(usedOsMem)} / ${formatGiB(status.osMemory!.totalMem)}`
    : i18n.t('主机内存未上报')
  const ramSecondary = hasOsMemory ? i18n.t('可用 {0}', [formatGiB(freeOsMem)]) : null
  const ramTooltip = hasOsMemory ? `${ramPrimary} · ${ramSecondary}` : ramPrimary

  // Ring 3: Node.js
  const hasNodeHeap =
    typeof status.memory?.heapUsed === 'number' &&
    Number.isFinite(status.memory.heapUsed) &&
    typeof status.memory?.heapTotal === 'number' &&
    Number.isFinite(status.memory.heapTotal) &&
    status.memory.heapTotal > 0

  const nodePercent = hasNodeHeap
    ? Math.min(
        100,
        Math.max(0, Math.round((status.memory!.heapUsed! / status.memory!.heapTotal!) * 100)),
      )
    : null

  const hasRss = typeof status.memory?.rss === 'number' && Number.isFinite(status.memory.rss)
  const nodeBadge = hasRss ? `RSS ${formatMiB(status.memory!.rss)}` : null
  const nodePrimary = hasRss
    ? `RSS ${formatMiB(status.memory!.rss)}`
    : hasNodeHeap
      ? `Heap ${formatMiB(status.memory?.heapUsed)}`
      : '—'
  const nodeSecondary = hasNodeHeap
    ? `Heap ${formatMiB(status.memory?.heapUsed)} / ${formatMiB(status.memory?.heapTotal)}`
    : null

  const nodeTooltip = [
    hasRss ? `RSS ${formatMiB(status.memory!.rss)}` : null,
    nodeSecondary,
    status.nodeVersion ? `Node ${status.nodeVersion}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  // 3. Disk Storage Card
  const hasDisk =
    Boolean(status.disk) &&
    Number.isFinite(status.disk!.totalBytes) &&
    status.disk!.totalBytes > 0 &&
    Number.isFinite(status.disk!.usedBytes) &&
    status.disk!.usedBytes >= 0

  const diskUsedBytes = hasDisk ? Math.max(0, status.disk!.usedBytes) : 0
  const diskTotalBytes = hasDisk ? status.disk!.totalBytes : 0
  const diskFreeBytes =
    hasDisk && Number.isFinite(status.disk!.freeBytes)
      ? Math.max(0, status.disk!.freeBytes)
      : Math.max(0, diskTotalBytes - diskUsedBytes)
  const diskPercent = hasDisk
    ? Math.min(100, Math.max(0, Math.round((diskUsedBytes / diskTotalBytes) * 100)))
    : 0
  const diskMount = status.disk?.mount?.trim() || '/'
  const diskSummaryText = hasDisk
    ? `${formatGiB(diskUsedBytes)} / ${formatGiB(diskTotalBytes)}`
    : ''
  const [diskGradFrom, diskGradTo] = resolveDiskGradient(diskPercent)
  const diskRingGradientId = `${idPrefix}-disk-ring`
  const diskDashOffset = MINI_RING_CIRCUMFERENCE * (1 - diskPercent / 100)

  // 4. Rolling Memory & Load Spline Card
  const normalizedHistory: TelemetrySample[] =
    history && history.length > 0
      ? [...history]
      : telemetryHistory && telemetryHistory.length > 0
        ? telemetryHistory.map((item) => ({
            rssMb: item.rssMb,
            heapMb: item.heapMb,
            time: item.label,
          }))
        : []

  const currentRssMb =
    typeof status.memory?.rss === 'number' && Number.isFinite(status.memory.rss)
      ? Math.max(0, Math.round(status.memory.rss / (1024 * 1024)))
      : 0
  const currentHeapMb =
    typeof status.memory?.heapUsed === 'number' && Number.isFinite(status.memory.heapUsed)
      ? Math.max(0, Math.round(status.memory.heapUsed / (1024 * 1024)))
      : 0

  const hasLiveHistory = normalizedHistory.length >= 2
  const chartSamples: TelemetrySample[] = hasLiveHistory
    ? normalizedHistory
    : [
        { rssMb: currentRssMb * 0.94, heapMb: currentHeapMb * 0.91, time: '' },
        { rssMb: currentRssMb * 0.98, heapMb: currentHeapMb * 0.96, time: '' },
        { rssMb: currentRssMb * 0.95, heapMb: currentHeapMb * 0.93, time: '' },
        { rssMb: currentRssMb * 1.01, heapMb: currentHeapMb * 0.99, time: '' },
        { rssMb: currentRssMb, heapMb: currentHeapMb, time: '' },
      ]

  const peakRssMb = Math.round(
    chartSamples.reduce((max, sample) => Math.max(max, sample.rssMb), currentRssMb),
  )
  const peakHeapMb = Math.round(
    chartSamples.reduce((max, sample) => Math.max(max, sample.heapMb), currentHeapMb),
  )
  const maxMemoryMb = Math.max(peakRssMb, peakHeapMb)
  const yMax = Math.max(32, Math.ceil(maxMemoryMb * 1.25))
  const plotW = CHART_W - CHART_PAD_X * 2
  const plotH = CHART_H - CHART_PAD_TOP - CHART_PAD_BOTTOM
  const baselineY = CHART_H - CHART_PAD_BOTTOM

  const toPoints = (selector: (s: TelemetrySample) => number): Point[] =>
    chartSamples.map((sample, index) => {
      const ratioX = chartSamples.length > 1 ? index / (chartSamples.length - 1) : 0
      const clampedVal = Math.max(0, selector(sample))
      const ratioY = Math.min(1, clampedVal / yMax)
      return {
        x: CHART_PAD_X + ratioX * plotW,
        y: CHART_PAD_TOP + (1 - ratioY) * plotH,
      }
    })

  const rssPoints = toPoints((s) => s.rssMb)
  const heapPoints = toPoints((s) => s.heapMb)
  const rssLinePath = buildSmoothLinePath(rssPoints)
  const rssAreaPath = buildSmoothAreaPath(rssPoints, baselineY)
  const heapLinePath = buildSmoothLinePath(heapPoints)
  const heapAreaPath = buildSmoothAreaPath(heapPoints, baselineY)
  const lastRssPoint = rssPoints[rssPoints.length - 1]
  const lastHeapPoint = heapPoints[heapPoints.length - 1]

  const rssFillId = `${idPrefix}-rss-fill`
  const heapFillId = `${idPrefix}-heap-fill`

  const startLabel = hasLiveHistory ? normalizedHistory[0].time : i18n.t('采样中')
  const midLabel =
    hasLiveHistory && normalizedHistory.length >= 3
      ? normalizedHistory[Math.floor(normalizedHistory.length / 2)].time
      : ''

  return (
    <div aria-label={i18n.t('系统资源概览')} className="space-y-3">
      {/* Block 1: 4 Compact Environment & Capability Micro-Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div
          className={cn(SURFACE_CARD, 'min-w-0 px-3 py-2.5')}
          title={hostname ? `${platformDisplay} · ${hostname}` : platformDisplay}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Monitor className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--console-primary))]" aria-hidden="true" />
            <span className="truncate">{i18n.t('系统')}</span>
          </div>
          <div className="mt-1.5 truncate text-xs font-semibold tabular-nums text-foreground">
            {platformDisplay}
          </div>
          <div
            className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground"
            title={hostname ?? undefined}
          >
            {hostname ?? i18n.t('本机节点')}
          </div>
        </div>

        <div
          className={cn(SURFACE_CARD, 'min-w-0 px-3 py-2.5')}
          title={`${nodeVersionText} · ${runtimeSubtext}`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--console-ok))]" aria-hidden="true" />
            <span className="truncate">{i18n.t('运行环境')}</span>
          </div>
          <div className="mt-1.5 truncate text-xs font-semibold tabular-nums text-foreground">
            {nodeVersionText}
          </div>
          <div className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-muted-foreground">
            {runtimeSubtext}
          </div>
        </div>

        <div
          className={cn(SURFACE_CARD, 'min-w-0 px-3 py-2.5')}
          title={`${i18n.t('运行时长')}: ${formattedUptime}`}
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--console-chart-6))]" aria-hidden="true" />
              <span className="truncate">{i18n.t('运行时长')}</span>
            </span>
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.55)]"
              aria-hidden="true"
            />
          </div>
          <div className="mt-1.5 truncate text-xs font-semibold tabular-nums text-foreground">
            {formattedUptime}
          </div>
          <div className="mt-0.5 truncate text-[10px] text-emerald-700 dark:text-emerald-400">
            {i18n.t('在线运行')}
          </div>
        </div>

        <div
          className={cn(SURFACE_CARD, 'min-w-0 px-3 py-2.5')}
          title={`${pluginHeadline} · ${capabilitySubtext}`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Blocks className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--console-primary))]" aria-hidden="true" />
            <span className="truncate">{i18n.t('核心能力')}</span>
          </div>
          <div className="mt-1.5 truncate text-xs font-semibold tabular-nums text-foreground">
            {pluginHeadline}
          </div>
          <div className="mt-0.5 truncate text-[10px] tabular-nums text-muted-foreground">
            {capabilitySubtext}
          </div>
        </div>
      </div>

      {/* Block 2: 3 Standalone Circular Ring Metric Cards (CPU / RAM / Node.js) */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <RingMetricCard
          idPrefix={idPrefix}
          palette="cpu"
          title="CPU"
          badge={cpuBadge}
          ariaLabel={
            cpuPercent !== null
              ? i18n.t('CPU 负载 {0}%', [cpuPercent])
              : i18n.t('CPU 负载暂不可用')
          }
          percent={cpuPercent}
          primaryLine={cpuPrimary}
          secondaryLine={cpuSecondary}
          tooltip={cpuTooltip || undefined}
        />
        <RingMetricCard
          idPrefix={idPrefix}
          palette="ram"
          title={i18n.t('内存')}
          badge={ramBadge}
          ariaLabel={
            ramPercent !== null
              ? i18n.t('系统内存使用 {0}%', [ramPercent])
              : i18n.t('系统内存暂不可用')
          }
          percent={ramPercent}
          primaryLine={ramPrimary}
          secondaryLine={ramSecondary}
          tooltip={ramTooltip}
        />
        <RingMetricCard
          idPrefix={idPrefix}
          palette="node"
          title="Node.js"
          badge={nodeBadge}
          ariaLabel={
            nodePercent !== null
              ? i18n.t('Node.js 堆内存使用 {0}%', [nodePercent])
              : i18n.t('Node.js 堆内存暂不可用')
          }
          percent={nodePercent}
          primaryLine={nodePrimary}
          secondaryLine={nodeSecondary}
          tooltip={nodeTooltip || undefined}
        />
      </div>

      {/* Block 3: Disk Storage Card */}
      {hasDisk ? (
        <div
          className={cn(SURFACE_CARD, 'flex items-center gap-4 px-4 py-3.5')}
          title={`${diskSummaryText} (${diskPercent}%) · ${i18n.t('剩余可用 {0}', [formatGiB(diskFreeBytes)])}`}
        >
          <div
            role="img"
            aria-label={i18n.t('磁盘使用率 {0}%', [diskPercent])}
            className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center"
          >
            <svg
              width={MINI_RING_SIZE}
              height={MINI_RING_SIZE}
              viewBox={`0 0 ${MINI_RING_SIZE} ${MINI_RING_SIZE}`}
              className="-rotate-90"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={diskRingGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={diskGradFrom} />
                  <stop offset="100%" stopColor={diskGradTo} />
                </linearGradient>
              </defs>
              <circle
                cx={MINI_RING_CENTER}
                cy={MINI_RING_CENTER}
                r={MINI_RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth={MINI_RING_STROKE}
                className="text-foreground/[0.07] dark:text-white/[0.08]"
              />
              <circle
                cx={MINI_RING_CENTER}
                cy={MINI_RING_CENTER}
                r={MINI_RING_RADIUS}
                fill="none"
                stroke={`url(#${diskRingGradientId})`}
                strokeWidth={MINI_RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={MINI_RING_CIRCUMFERENCE}
                strokeDashoffset={diskDashOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="text-xs font-semibold tabular-nums text-foreground">
                {diskPercent}%
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--console-primary))]" aria-hidden="true" />
                <span className="shrink-0 text-xs font-semibold text-foreground">
                  {i18n.t('磁盘存储')}
                </span>
                <span className="truncate rounded-md border border-[color:var(--console-border-subtle)] bg-[hsl(var(--console-sunken))] px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                  {diskMount}
                </span>
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
                {diskSummaryText}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label={i18n.t('磁盘存储')}
              aria-valuenow={diskPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuetext={`${diskSummaryText} (${diskPercent}%)`}
              className="h-2 w-full overflow-hidden rounded-full bg-[hsl(var(--console-sunken))]"
            >
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-500 ease-out',
                  diskPercent >= 92
                    ? 'bg-gradient-to-r from-[hsl(var(--console-danger))] to-[hsl(var(--console-chart-5))]'
                    : diskPercent >= 80
                      ? 'bg-gradient-to-r from-[hsl(var(--console-warn))] to-[hsl(var(--console-chart-4))]'
                      : 'bg-gradient-to-r from-[hsl(var(--console-chart-1))] to-[hsl(var(--console-chart-2))]',
                )}
                style={{ width: `${diskPercent}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
              <span>{i18n.t('已用 {0}', [formatGiB(diskUsedBytes)])}</span>
              <span>{i18n.t('剩余可用 {0}', [formatGiB(diskFreeBytes)])}</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Block 4: Rolling Memory & Load Spline Chart Card */}
      <div className={cn(SURFACE_CARD, 'p-4')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-[hsl(var(--console-chart-1))]" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">
              {i18n.t('内存与负载趋势')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
            <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--console-tint-1))] px-2 py-0.5 font-medium text-[hsl(var(--console-accent-1))]">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--console-chart-1))]" aria-hidden="true" />
              RSS {currentRssMb} MB
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--console-ok-bg))] px-2 py-0.5 font-medium text-[hsl(var(--console-ok))]">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--console-chart-2))]" aria-hidden="true" />
              Heap {currentHeapMb} MB
            </span>
          </div>
        </div>

        <div className="mt-3">
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="h-[108px] w-full overflow-visible"
            role="img"
            aria-label={`${i18n.t('内存与负载趋势')} · RSS ${currentRssMb} MB · Heap ${currentHeapMb} MB`}
          >
            <defs>
              <linearGradient id={rssFillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--console-chart-1))" stopOpacity="0.22" />
                <stop offset="100%" stopColor="hsl(var(--console-chart-1))" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id={heapFillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--console-chart-2))" stopOpacity="0.22" />
                <stop offset="100%" stopColor="hsl(var(--console-chart-2))" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal reference grid lines */}
            {[0, 0.33, 0.66, 1].map((ratio) => {
              const y = CHART_PAD_TOP + ratio * plotH
              return (
                <line
                  key={ratio}
                  x1={CHART_PAD_X}
                  x2={CHART_W - CHART_PAD_X}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray={ratio === 1 ? undefined : '3 3'}
                  className="text-foreground/[0.07] dark:text-white/[0.07]"
                />
              )
            })}

            {/* Area fills */}
            <path d={rssAreaPath} fill={`url(#${rssFillId})`} />
            <path d={heapAreaPath} fill={`url(#${heapFillId})`} />

            {/* Smooth spline strokes */}
            <path
              d={rssLinePath}
              fill="none"
              stroke="hsl(var(--console-chart-1))"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={heapLinePath}
              fill="none"
              stroke="hsl(var(--console-chart-2))"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Terminal live sample indicators */}
            {lastRssPoint ? (
              <circle
                cx={lastRssPoint.x}
                cy={lastRssPoint.y}
                r="3"
                fill="hsl(var(--console-chart-1))"
                stroke="hsl(var(--console-surface))"
                strokeWidth="1.5"
              />
            ) : null}
            {lastHeapPoint ? (
              <circle
                cx={lastHeapPoint.x}
                cy={lastHeapPoint.y}
                r="3"
                fill="hsl(var(--console-chart-2))"
                stroke="hsl(var(--console-surface))"
                strokeWidth="1.5"
              />
            ) : null}
          </svg>

          <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
            <span>{startLabel}</span>
            {midLabel ? <span>{midLabel}</span> : <span />}
            <span>{i18n.t('现在')}</span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--console-border-subtle)] pt-2.5 text-[11px] tabular-nums text-muted-foreground">
            <span>
              {i18n.t('峰值 RSS {0} MB · 峰值 Heap {1} MB', [peakRssMb, peakHeapMb])}
            </span>
            <span>
              {i18n.t('当前 {0} / {1} MB', [currentHeapMb, currentRssMb])}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
