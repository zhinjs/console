import type * as React from 'react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Bot } from 'lucide-react'
import { cn } from '@zhin.js/console-ui'
import { useI18n } from '../i18n'
import { endpointLifecycleLabel } from '../pages/endpoint-presentation.mjs'
import { readEndpointError } from './endpoint-error-model.mjs'

export interface BotAccountCardEndpoint {
  name: string
  adapter: string
  connected: boolean
  status: 'online' | 'offline'
  nickname?: string
  avatarUrl?: string
  connectedAt?: number
  pendingLogin?: boolean
  transportState?: string
  transportLabel?: string
  pendingRequestCount?: number
  pendingNoticeCount?: number
  messageStats?: { sent: number; received: number }
  contacts?: { friends?: number; groups?: number; members?: number }
  lastError?: { category: string; message: string; at: number }
  startFailure?: { code: string; at: number }
}

export interface BotAccountCardProps {
  endpoint: BotAccountCardEndpoint
  compact?: boolean
  selected?: boolean
  href?: string
  statusLabelOverride?: string
  onSelect?: () => void
  onInspect?: (e: React.MouseEvent) => void
}

interface CardPalette {
  barColor: string
  lightBgClass: string
  darkBgClass: string
  borderAccentClass: string
  avatarGradient: string
}

const CARD_PALETTES = {
  cyan: {
    barColor: '#06B6D4',
    lightBgClass: 'bg-[linear-gradient(135deg,#FFFFFF_45%,#ECFEFF_100%)]',
    darkBgClass: 'dark:bg-[linear-gradient(135deg,#111922_45%,rgba(6,182,212,0.12)_100%)]',
    borderAccentClass: 'border-[#06B6D4]/25 dark:border-[#22D3EE]/22',
    avatarGradient: 'from-[#06B6D4] via-[#0891B2] to-[#0E7490]',
  },
  emerald: {
    barColor: '#10B981',
    lightBgClass: 'bg-[linear-gradient(135deg,#FFFFFF_45%,#ECFDF5_100%)]',
    darkBgClass: 'dark:bg-[linear-gradient(135deg,#111922_45%,rgba(16,185,129,0.12)_100%)]',
    borderAccentClass: 'border-[#10B981]/25 dark:border-[#34D399]/22',
    avatarGradient: 'from-[#10B981] via-[#059669] to-[#0D9488]',
  },
  teal: {
    barColor: '#0D9488',
    lightBgClass: 'bg-[linear-gradient(135deg,#FFFFFF_45%,#F0FDFA_100%)]',
    darkBgClass: 'dark:bg-[linear-gradient(135deg,#111922_45%,rgba(13,148,136,0.12)_100%)]',
    borderAccentClass: 'border-[#0D9488]/25 dark:border-[#2DD4BF]/22',
    avatarGradient: 'from-[#14B8A6] via-[#0D9488] to-[#0F766E]',
  },
  rose: {
    barColor: '#F43F5E',
    lightBgClass: 'bg-[linear-gradient(135deg,#FFFFFF_45%,#FFF1F2_100%)]',
    darkBgClass: 'dark:bg-[linear-gradient(135deg,#111922_45%,rgba(244,63,94,0.12)_100%)]',
    borderAccentClass: 'border-[#F43F5E]/22 dark:border-[#FB7185]/22',
    avatarGradient: 'from-[#FB7185] via-[#F43F5E] to-[#E11D48]',
  },
  amber: {
    barColor: '#F59E0B',
    lightBgClass: 'bg-[linear-gradient(135deg,#FFFFFF_45%,#FFFBEB_100%)]',
    darkBgClass: 'dark:bg-[linear-gradient(135deg,#111922_45%,rgba(245,158,11,0.12)_100%)]',
    borderAccentClass: 'border-[#F59E0B]/25 dark:border-[#FBBF24]/22',
    avatarGradient: 'from-[#FBBF24] via-[#F59E0B] to-[#D97706]',
  },
} as const satisfies Record<string, CardPalette>

const FALLBACK_PALETTES: readonly CardPalette[] = [
  CARD_PALETTES.cyan,
  CARD_PALETTES.emerald,
  CARD_PALETTES.teal,
  CARD_PALETTES.rose,
  CARD_PALETTES.amber,
]

function resolveCardPalette(adapter: string, name: string): CardPalette {
  const key = adapter.toLowerCase()
  if (key.includes('kook') || key.includes('wechat') || key.includes('wecom')) {
    return CARD_PALETTES.emerald
  }
  if (key.includes('napcat') || key.includes('onebot') || key === 'qq' || key.includes('qq-')) {
    return CARD_PALETTES.cyan
  }
  if (key.includes('sandbox')) return CARD_PALETTES.teal
  if (key.includes('icqq') || key.includes('discord')) return CARD_PALETTES.rose
  if (key.includes('telegram') || key.includes('feishu') || key.includes('dingtalk')) {
    return CARD_PALETTES.amber
  }
  let hash = 0
  const seed = `${adapter}:${name}`
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  return FALLBACK_PALETTES[Math.abs(hash) % FALLBACK_PALETTES.length]
}

function sanitizeAvatarUrl(url?: string): string | null {
  if (!url) return null
  const trimmed = url.trim()
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('https://') || lower.startsWith('http://')) return trimmed
  if (lower.startsWith('data:image/') && !lower.startsWith('data:image/svg+xml')) return trimmed
  return null
}

function formatDurationMs(
  ms: number,
  t: (message: string, values?: readonly unknown[]) => string,
): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const totalSeconds = Math.floor(ms / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  if (days > 0) return t('{0} 天 {1} 小时', [days, hours])
  if (hours > 0) return t('{0} 小时 {1} 分钟', [hours, minutes])
  return t('{0} 分钟', [Math.max(minutes, 1)])
}

function formatCompactCount(
  value: number,
  formatNumber: (n: number) => string,
): string {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value >= 100_000) return `${(value / 1_000).toFixed(0)}k`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`
  return formatNumber(value)
}

function monogramOf(label: string): string | null {
  const trimmed = label.trim()
  if (!trimmed) return null
  const first = Array.from(trimmed)[0]
  if (!first) return null
  return /[\p{L}\p{N}]/u.test(first) ? first.toUpperCase() : null
}

export function BotAccountCard({
  endpoint,
  compact = false,
  selected = false,
  href: hrefProp,
  statusLabelOverride,
  onSelect,
  onInspect,
}: BotAccountCardProps): React.ReactElement {
  const i18n = useI18n()
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [endpoint.avatarUrl])

  const displayName = endpoint.nickname?.trim() || endpoint.name
  const showSecondaryId = Boolean(
    endpoint.nickname?.trim() && endpoint.nickname.trim() !== endpoint.name,
  )
  const safeAvatarUrl = sanitizeAvatarUrl(endpoint.avatarUrl)
  const showAvatar = safeAvatarUrl !== null && !imgFailed
  const monogram = monogramOf(displayName)

  const palette = resolveCardPalette(endpoint.adapter, endpoint.name)
  const isPendingLogin = Boolean(endpoint.pendingLogin)
  const isOnline = !isPendingLogin && endpoint.status === 'online'
  const isConnecting =
    !isPendingLogin &&
    !isOnline &&
    (endpoint.transportState === 'connecting' || endpoint.transportState === 'reconnecting')
  const endpointError = !isPendingLogin && !isOnline ? readEndpointError(endpoint) : null
  const barColor = endpoint.pendingLogin ? '#D97706' : endpointError ? '#EF4444' : palette.barColor

  const statusLabel = statusLabelOverride
    ?? (isPendingLogin
      ? i18n.t('等待登录')
      : isOnline
        ? i18n.t('在线')
        : isConnecting
          ? i18n.t('连接中')
          : endpointError
            ? i18n.t('异常')
            : i18n.t('离线'))

  const dotClass = isPendingLogin
    ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.65)]'
    : isOnline
      ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]'
      : isConnecting
        ? 'bg-cyan-500 animate-pulse shadow-[0_0_8px_rgba(6,182,212,0.55)]'
        : endpointError
          ? 'bg-destructive shadow-[0_0_8px_rgba(239,68,68,0.55)]'
          : 'bg-muted-foreground/45'

  const connectionLabel =
    endpoint.transportLabel?.trim() || i18n.t(endpointLifecycleLabel(endpoint))

  const onlineDuration =
    endpoint.status === 'online' &&
    typeof endpoint.connectedAt === 'number' &&
    Number.isFinite(endpoint.connectedAt) &&
    endpoint.connectedAt > 0
      ? formatDurationMs(Math.max(0, Date.now() - endpoint.connectedAt), i18n.t)
      : null

  const pendingTotal =
    (endpoint.pendingRequestCount ?? 0) + (endpoint.pendingNoticeCount ?? 0)

  const contactParts: string[] = []
  if (
    typeof endpoint.contacts?.friends === 'number' &&
    Number.isFinite(endpoint.contacts.friends) &&
    endpoint.contacts.friends >= 0
  ) {
    contactParts.push(
      i18n.t('好友 {0}', [formatCompactCount(endpoint.contacts.friends, i18n.number)]),
    )
  }
  if (
    typeof endpoint.contacts?.groups === 'number' &&
    Number.isFinite(endpoint.contacts.groups) &&
    endpoint.contacts.groups >= 0
  ) {
    contactParts.push(
      i18n.t('群组 {0}', [formatCompactCount(endpoint.contacts.groups, i18n.number)]),
    )
  }
  if (
    typeof endpoint.contacts?.members === 'number' &&
    Number.isFinite(endpoint.contacts.members) &&
    endpoint.contacts.members >= 0
  ) {
    contactParts.push(
      i18n.t('成员 {0}', [formatCompactCount(endpoint.contacts.members, i18n.number)]),
    )
  }
  const contactsSummary = contactParts.length > 0 ? contactParts.join(' · ') : null

  const statusBadgeText = isPendingLogin
    ? statusLabel
    : isOnline
      ? onlineDuration
        ? `${statusLabel} ${onlineDuration}`
        : statusLabel
      : statusLabel

  const statusBadgeClass = isPendingLogin
    ? 'border-amber-500/25 bg-amber-500/15 text-amber-700 dark:text-amber-300'
    : isOnline
      ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
      : isConnecting
        ? 'border-cyan-500/25 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
        : endpointError
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-foreground/10 bg-foreground/[0.04] text-muted-foreground dark:border-white/10 dark:bg-white/[0.05]'

  const transportText = i18n.t('传输：{0}', [connectionLabel])
  const fallbackStatusSummary = isPendingLogin
    ? statusLabel
    : isOnline
      ? i18n.t('连接正常')
      : statusLabelOverride ?? i18n.t('当前离线')

  const href = hrefProp ?? (endpoint.adapter === 'sandbox'
    ? '/chat'
    : `/${encodeURIComponent(endpoint.adapter)}/${encodeURIComponent(endpoint.name)}`)

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onInspect) {
      onInspect(e)
    }
    if (onSelect) {
      e.preventDefault()
      onSelect()
    }
  }

  return (
    <Link
      to={href}
      onClick={onSelect || onInspect ? handleClick : undefined}
      aria-label={`${displayName} · ${endpoint.adapter} · ${statusLabel}`}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'console-glass-card group relative block overflow-hidden rounded-[14px] text-foreground no-underline transition-all duration-200 hover:-translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
        endpoint.pendingLogin
          ? 'bg-[linear-gradient(135deg,#FFFFFF_45%,#FFFBEB_100%)] dark:bg-[linear-gradient(135deg,#111922_45%,rgba(245,158,11,0.14)_100%)] border-amber-500/35 dark:border-amber-400/25'
          : endpoint.status === 'online'
            ? cn(palette.lightBgClass, palette.darkBgClass, palette.borderAccentClass)
            : endpointError
              ? 'bg-white dark:bg-[#111922] border-destructive/35 dark:border-destructive/30'
              : 'bg-white dark:bg-[#111922] border-[#E2EBF0] dark:border-white/[0.08]',
        compact ? 'p-3 pt-[14px]' : 'p-3.5 pt-[16px]',
        selected && 'ring-2 ring-primary/60',
      )}
    >
      {/* Crisp 2px semantic top accent bar — muted neutral when offline without error */}
      {endpoint.status === 'online' || endpoint.pendingLogin || endpointError ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          style={{ backgroundColor: barColor }}
        />
      ) : null}

      <div className="relative z-10 flex flex-col">
        {/* Top row: 40x40 rounded avatar + name/ID + platform & status pills */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative h-10 w-10 shrink-0">
            {showAvatar ? (
              <img
                src={safeAvatarUrl}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-10 w-10 rounded-xl border border-white/80 object-cover shadow-sm dark:border-white/15"
              />
            ) : (
              <div
                aria-hidden="true"
                className={cn(
                  'flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-semibold text-white shadow-sm ring-1 ring-white/40',
                  endpoint.pendingLogin
                    ? 'from-amber-400 via-amber-500 to-orange-500'
                    : palette.avatarGradient,
                )}
              >
                {monogram ?? <Bot className="h-4 w-4 text-white/95" />}
              </div>
            )}
            <span
              aria-hidden="true"
              className={cn(
                'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white/95 dark:ring-zinc-900',
                dotClass,
              )}
            />
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <span
                className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-snug tracking-tight text-foreground"
                title={displayName}
              >
                {displayName}
              </span>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-tight tabular-nums whitespace-nowrap',
                  statusBadgeClass,
                )}
                title={statusBadgeText}
              >
                {statusBadgeText}
              </span>
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="inline-flex shrink-0 items-center rounded-full border border-foreground/10 bg-background/70 px-1.5 py-[1px] font-mono text-[10px] font-medium leading-tight text-muted-foreground backdrop-blur-sm dark:border-white/10 dark:bg-white/[0.06]"
                title={endpoint.adapter}
              >
                {endpoint.adapter}
              </span>
              {showSecondaryId ? (
                <span
                  className="min-w-0 truncate font-mono text-[11px] text-muted-foreground"
                  title={endpoint.name}
                >
                  {endpoint.name}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Compact bottom telemetry & metadata strip */}
        <div className="mt-2.5 space-y-1 border-t border-foreground/[0.07] pt-2 text-[11px] leading-tight tabular-nums dark:border-white/[0.08]">
          {/* Row 1: Transport state + Message stats */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span
              className="min-w-0 truncate text-muted-foreground"
              title={transportText}
            >
              {transportText}
            </span>

            {endpoint.messageStats ? (
              <div className="flex shrink-0 items-center gap-2.5">
                <span className="inline-flex items-center gap-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                  <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {i18n.t('{0} 发', [
                    formatCompactCount(endpoint.messageStats.sent, i18n.number),
                  ])}
                </span>
                <span className="inline-flex items-center gap-0.5 font-medium text-cyan-700 dark:text-cyan-300">
                  <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {i18n.t('{0} 收', [
                    formatCompactCount(endpoint.messageStats.received, i18n.number),
                  ])}
                </span>
              </div>
            ) : null}
          </div>

          {/* Row 2: Error reason, or Contacts summary (or fallback status/pending) + Pending badge */}
          {endpointError ? (
            <p
              className="line-clamp-2 text-[11px] leading-snug text-destructive"
              title={`${i18n.t(endpointError.categoryLabel)}：${endpointError.message}`}
            >
              <span className="font-medium">{i18n.t('{0}：', [i18n.t(endpointError.categoryLabel)])}</span>
              {endpointError.message}
            </p>
          ) : (
            <div className="flex items-center justify-between gap-2 min-w-0">
              {contactsSummary ? (
                <span
                  className="min-w-0 truncate text-muted-foreground"
                  title={contactsSummary}
                >
                  {contactsSummary}
                </span>
              ) : pendingTotal > 0 ? (
                <span className="truncate font-medium text-amber-700 dark:text-amber-300">
                  {i18n.t('{0} 项待处理', [pendingTotal])}
                </span>
              ) : (
                <span className="min-w-0 truncate text-muted-foreground/85">
                  {fallbackStatusSummary}
                </span>
              )}

              {contactsSummary && pendingTotal > 0 ? (
                <span className="inline-flex shrink-0 items-center rounded-full border border-amber-500/20 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-700 dark:text-amber-300">
                  {i18n.t('{0} 项待处理', [pendingTotal])}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </Link>
  )
}
