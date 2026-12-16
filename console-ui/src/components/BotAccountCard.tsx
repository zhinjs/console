import type * as React from 'react'
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bot,
  ExternalLink,
  Hash,
  Loader2,
  MessageSquare,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCw,
  Settings2,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react'
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  StatusBadge,
  Switch,
  type StatusTone,
} from '@zhin.js/console-ui'
import { adapterManageHref, endpointHref } from '../console-routes.mjs'
import { useI18n } from '../i18n'
import { readEndpointError } from './endpoint-error-model.mjs'
import {
  buildOnlineTelemetryCells,
  formatCompactCount,
  formatCompactUptime,
  monogramOf,
  resolveBotAccountCardState,
  resolveFooterStatusMeta,
  resolvePlatformMicroBadge,
  sanitizeAvatarUrl,
  telemetryGridClass,
  type BotAccountCardState,
  type BotAccountTelemetryCell,
  type BotPlatformIconId,
} from './bot-account-card-model.mjs'
import './bot-account-card.css'

export interface BotAccountCardEndpoint {
  name: string
  adapter: string
  connected: boolean
  status: 'online' | 'offline'
  nickname?: string
  avatarUrl?: string
  connectedAt?: number
  pendingLogin?: boolean
  loginStep?: { index?: number; total?: number; title?: string } | null
  transportState?: string
  transportLabel?: string
  pendingRequestCount?: number
  pendingNoticeCount?: number
  messageStats?: { sent: number; received: number }
  contacts?: { friends?: number; groups?: number; channels?: number; members?: number }
  lastError?: { category: string; message: string; at: number }
  startFailure?: { code: string; at: number }
}

export interface BotAccountCardToggleControl {
  checked: boolean
  disabled?: boolean
  busy?: boolean
  label?: string
  onChange: (checked: boolean) => void
}

export type BotAccountCardVariant = 'workbench' | 'dashboard'

/** One entry of the card's 「更多」 menu: a link (`href`) or an action (`onSelect`). */
export interface BotAccountCardMenuItem {
  key: string
  label: string
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>
  href?: string
  onSelect?: () => void
  danger?: boolean
  disabled?: boolean
  /** Starts a new group (a separator above). */
  separated?: boolean
}

export interface BotAccountCardProps {
  endpoint: BotAccountCardEndpoint
  variant?: BotAccountCardVariant
  compact?: boolean
  selected?: boolean
  href?: string
  chatHref?: string
  verifyHref?: string
  editHref?: string
  detailHref?: string
  statusLabelOverride?: string
  hasPendingLoginTask?: boolean
  toggle?: BotAccountCardToggleControl
  onEdit?: () => void
  onRestart?: () => void
  onRetry?: () => void
  onStart?: () => void
  onVerify?: () => void
  onOpenChat?: () => void
  onDelete?: () => void
  onSelect?: () => void
  onInspect?: (e: React.MouseEvent) => void
  /** The account's settings, in the 「更多」 menu instead of the default entries. */
  menu?: readonly BotAccountCardMenuItem[]
  className?: string
}

const STATE_TO_STATUS_TONE: Record<BotAccountCardState, StatusTone> = {
  online: 'ok',
  connecting: 'progress',
  verify: 'warn',
  error: 'danger',
  stopped: 'neutral',
}

function PlatformGlyph({ icon }: { icon: BotPlatformIconId }): React.ReactElement {
  switch (icon) {
    case 'qq':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M8 1.5c-2.6 0-4.2 1.9-4.3 4.6 0 .3 0 .6.1.9-.9.8-1.5 2-1.5 3.1 0 .7.3 1 .7.9.4-.1.7-.6 1-1.2.2.8.7 1.5 1.3 2-.5.2-1 .6-1 1 0 .5.8.7 2.1.7.7 0 1.2-.1 1.6-.3.4.2.9.3 1.6.3 1.3 0 2.1-.2 2.1-.7 0-.4-.5-.8-1-1 .6-.5 1.1-1.2 1.3-2 .3.6.6 1.1 1 1.2.4.1.7-.2.7-.9 0-1.1-.6-2.3-1.5-3.1.1-.3.1-.6.1-.9C12.2 3.4 10.6 1.5 8 1.5z" />
        </svg>
      )
    case 'telegram':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M14.4 2.4L1.7 7.3c-.9.3-.9.9-.2 1.1l3.2 1 1.2 3.7c.1.4.3.5.7.5.3 0 .5-.2.7-.4l1.6-1.5 3.2 2.4c.6.3 1 .2 1.2-.6l2.1-10c.2-.9-.3-1.3-1-1.1zm-2.4 2.5L6.5 9.8l-.2 2.2-.8-2.5 6.5-4.6z" />
        </svg>
      )
    case 'discord':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M13.2 3.4A12 12 0 0 0 10.3 2.5l-.3.7a10.6 10.6 0 0 0-4 0l-.3-.7a12 12 0 0 0-2.9.9C1 6.1.5 8.8.8 11.4a12 12 0 0 0 3.6 1.8l.8-1.3a7.6 7.6 0 0 1-1.2-.6l.3-.2a8.5 8.5 0 0 0 7.4 0l.3.2c-.4.2-.8.4-1.2.6l.8 1.3a12 12 0 0 0 3.6-1.8c.4-3-.5-5.7-2-8zM5.6 9.8c-.7 0-1.2-.6-1.2-1.4s.5-1.4 1.2-1.4 1.3.6 1.2 1.4c0 .8-.5 1.4-1.2 1.4zm4.8 0c-.7 0-1.2-.6-1.2-1.4s.5-1.4 1.2-1.4 1.3.6 1.2 1.4c0 .8-.5 1.4-1.2 1.4z" />
        </svg>
      )
    case 'slack':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M5.5 2a1.3 1.3 0 1 0 0 2.6h1.3V3.3A1.3 1.3 0 0 0 5.5 2zm0 3.5H2.3a1.3 1.3 0 1 0 0 2.6h3.2a1.3 1.3 0 1 0 0-2.6zm8.2 0h-1.3v1.3a1.3 1.3 0 1 0 1.3-1.3zm-3.2-3.5a1.3 1.3 0 0 0-1.3 1.3v3.2a1.3 1.3 0 1 0 2.6 0V3.3A1.3 1.3 0 0 0 10.5 2zm0 8.5h3.2a1.3 1.3 0 1 0 0-2.6h-3.2a1.3 1.3 0 1 0 0 2.6zm0 1a1.3 1.3 0 0 0-1.3 1.3v1.2a1.3 1.3 0 1 0 2.6 0v-1.2a1.3 1.3 0 0 0-1.3-1.3zm-5-1a1.3 1.3 0 0 0 1.3-1.3V8.2a1.3 1.3 0 1 0-2.6 0v1a1.3 1.3 0 0 0 1.3 1.3zm-3.2-1a1.3 1.3 0 1 0 1.3 1.3V9.5H2.3z" />
        </svg>
      )
    case 'github':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M8 1.4a6.6 6.6 0 0 0-2.1 12.9c.3.1.4-.1.4-.3v-1.2c-1.8.4-2.2-.8-2.2-.8-.3-.7-.7-.9-.7-.9-.6-.4 0-.4 0-.4.7 0 1 .7 1 .7.6 1 1.6.7 2 .5.1-.4.2-.7.4-.9-1.4-.2-2.9-.7-2.9-3.2 0-.7.3-1.3.7-1.7-.1-.2-.3-.8.1-1.7 0 0 .6-.2 1.8.7a6.3 6.3 0 0 1 3.3 0c1.2-.9 1.8-.7 1.8-.7.4.9.1 1.5.1 1.7.4.4.7 1 .7 1.7 0 2.5-1.5 3-2.9 3.2.2.2.4.6.4 1.2v1.8c0 .2.1.4.4.3A6.6 6.6 0 0 0 8 1.4z" />
        </svg>
      )
    case 'feishu':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M2.2 3.2l5.9 2.4 5.7-2.8-3.8 8.9-4.5-1.8-3.3 2.9 2.2-5.4-2.2-4.2z" />
        </svg>
      )
    case 'dingtalk':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M3 2.6c2.6.9 6.6 2.1 9.5 3.6.7.4.8 1.2.3 1.9l-2 2.4 1.4.4-4 3.4.8-2.8-2.1-.6c-1.8-.5-3-2-3.4-3.9L3 2.6z" />
        </svg>
      )
    case 'wechat':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M6.4 2.5C3.5 2.5 1.3 4.4 1.3 6.8c0 1.3.7 2.5 1.8 3.3l-.5 1.6 1.7-.9c.7.2 1.4.3 2.1.3h.4a4 4 0 0 1-.2-1.2c0-2.1 2-3.8 4.4-3.8h.5C11 4 8.9 2.5 6.4 2.5zm4.6 4.6c-2 0-3.6 1.3-3.6 3s1.6 3 3.6 3c.5 0 1-.1 1.4-.3l1.3.7-.3-1.2c.8-.6 1.3-1.4 1.3-2.2 0-1.7-1.6-3-3.7-3z" />
        </svg>
      )
    case 'kook':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M3 2.5h2.6v4.3L9.9 2.5h3.1L8.4 7.4l4.9 6.1h-3.1L6.6 9l-1 1v3.5H3V2.5z" />
        </svg>
      )
    case 'email':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="console-bot-card-platform-svg">
          <rect x="2" y="3.5" width="12" height="9" rx="1.6" />
          <path d="M2.6 4.4L8 8.6l5.4-4.2" />
        </svg>
      )
    case 'sandbox':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="console-bot-card-platform-svg">
          <path d="M8 2L13.5 5.1v5.8L8 14 2.5 10.9V5.1L8 2z" />
          <path d="M8 8v6M8 8l5.5-2.9M8 8L2.5 5.1" />
        </svg>
      )
    default:
      return <Bot className="console-bot-card-platform-svg" aria-hidden="true" />
  }
}

function TelemetryCellIcon({ id }: { id: BotAccountTelemetryCell['id'] }): React.ReactElement {
  switch (id) {
    case 'sent':
      return <ArrowUpRight className="console-bot-card-telemetry-icon" data-dir="sent" aria-hidden="true" />
    case 'received':
      return <ArrowDownLeft className="console-bot-card-telemetry-icon" data-dir="received" aria-hidden="true" />
    case 'friends':
      return <Users className="console-bot-card-telemetry-icon" aria-hidden="true" />
    case 'groups':
      return <MessagesSquare className="console-bot-card-telemetry-icon" aria-hidden="true" />
    case 'channels':
      return <Hash className="console-bot-card-telemetry-icon" aria-hidden="true" />
  }
}

export function BotAccountCard({
  endpoint,
  variant: variantProp,
  compact = false,
  selected = false,
  href: hrefProp,
  chatHref: chatHrefProp,
  verifyHref: verifyHrefProp,
  editHref: editHrefProp,
  detailHref: detailHrefProp,
  statusLabelOverride,
  hasPendingLoginTask = false,
  toggle,
  onEdit,
  onRestart,
  onRetry,
  onStart,
  onVerify,
  onOpenChat,
  onDelete,
  onSelect,
  onInspect,
  menu,
  className,
}: BotAccountCardProps): React.ReactElement {
  const i18n = useI18n()
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [endpoint.avatarUrl])

  const variant: BotAccountCardVariant = variantProp ?? (compact ? 'dashboard' : 'dashboard')
  const isWorkbench = variant === 'workbench'

  const state = resolveBotAccountCardState(endpoint, { hasPendingLoginTask })
  const endpointError = state === 'error' ? readEndpointError(endpoint) : null

  const displayName = endpoint.nickname?.trim() || endpoint.name
  const safeAvatarUrl = sanitizeAvatarUrl(endpoint.avatarUrl)
  const showAvatar = safeAvatarUrl !== null && !imgFailed
  const monogram = monogramOf(displayName)
  const platformBadge = resolvePlatformMicroBadge(endpoint.adapter)

  const uptime = state === 'online' ? formatCompactUptime(endpoint.connectedAt) : null
  const baseStatusLabel =
    statusLabelOverride ??
    (state === 'online'
      ? i18n.t('在线')
      : state === 'connecting'
        ? i18n.t('连接中')
        : state === 'verify'
          ? i18n.t('需验证')
          : state === 'error'
            ? i18n.t('连接失败')
            : i18n.t('已停用'))

  const statusPillText = state === 'online' && uptime ? `${baseStatusLabel} ${uptime}` : baseStatusLabel

  const monoSubtitle =
    isWorkbench && endpoint.transportLabel?.trim() && displayName === endpoint.name
      ? `${endpoint.adapter} · ${endpoint.transportLabel.trim()}`
      : `${endpoint.adapter} · ${endpoint.name}`

  const detailHref =
    detailHrefProp ??
    hrefProp ??
    (endpoint.adapter === 'sandbox' ? '/chat' : endpointHref(endpoint.adapter, endpoint.name))
  const chatHref =
    chatHrefProp ??
    (endpoint.adapter === 'sandbox' ? '/chat' : endpointHref(endpoint.adapter, endpoint.name, 'chat'))
  const verifyHref =
    verifyHrefProp ??
    hrefProp ??
    endpointHref(endpoint.adapter, endpoint.name, 'access')
  const editHref = editHrefProp ?? adapterManageHref(endpoint.adapter, endpoint.name)

  const telemetryCells = state === 'online' ? buildOnlineTelemetryCells(endpoint) : []
  const footerMeta = resolveFooterStatusMeta(state, endpoint, endpointError)
  const footerMetaText = footerMeta.localized ? i18n.t(footerMeta.text) : footerMeta.text
  const pendingTotal = (endpoint.pendingRequestCount ?? 0) + (endpoint.pendingNoticeCount ?? 0)

  const retryHandler = onRetry ?? onRestart
  const startHandler = onStart ?? (toggle ? () => toggle.onChange(true) : undefined)
  const hasOverflowMenu = Boolean(menu?.length || onEdit || onRestart || onDelete || onInspect || detailHref)

  const handleTitleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onInspect) onInspect(e)
    if (onSelect) {
      e.preventDefault()
      onSelect()
    }
  }

  return (
    <article
      data-slot="bot-account-card"
      data-variant={variant}
      data-state={state}
      data-tone={platformBadge.tone}
      data-selected={selected ? 'true' : undefined}
      aria-label={`${displayName} · ${endpoint.adapter} · ${baseStatusLabel}`}
      aria-current={selected ? 'true' : undefined}
      className={cn('console-bot-card', className)}
    >
      <div className="console-bot-card-body">
        {/* Top Row: Avatar + Identity (left) | StatusBadge + Quick Controls (right) */}
        <div className="console-bot-card-head">
          <div className="console-bot-card-identity">
            <div className="console-bot-card-avatar-wrap">
              {showAvatar ? (
                <img
                  src={safeAvatarUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="console-bot-card-avatar-img"
                />
              ) : (
                <div
                  aria-hidden="true"
                  data-tone={platformBadge.tone}
                  className="console-bot-card-avatar-fallback"
                >
                  {monogram ?? <Bot className="h-5 w-5" />}
                </div>
              )}

              <span
                aria-hidden="true"
                data-state={state}
                className="console-bot-card-status-dot"
              />

              <span
                aria-hidden="true"
                title={endpoint.adapter}
                data-tone={platformBadge.tone}
                data-code={platformBadge.code}
                className="console-bot-card-platform-badge"
              >
                <PlatformGlyph icon={platformBadge.icon} />
              </span>
            </div>

            <div className="console-bot-card-title-col">
              <div className="console-bot-card-title-row">
                <Link
                  to={detailHref}
                  onClick={onSelect || onInspect ? handleTitleClick : undefined}
                  className="console-bot-card-name"
                  title={displayName}
                >
                  {displayName}
                </Link>
              </div>

              <div className="console-bot-card-sub-row">
                <span
                  data-tone={platformBadge.tone}
                  className="console-bot-card-platform-chip"
                >
                  {platformBadge.code}
                </span>
                <p className="console-bot-card-sub" title={monoSubtitle}>
                  {monoSubtitle}
                </p>
              </div>
            </div>
          </div>

          <div
            className="console-bot-card-head-right"
            onClick={(e) => e.stopPropagation()}
          >
            <StatusBadge
              status={STATE_TO_STATUS_TONE[state]}
              className="console-bot-card-status-badge shrink-0 tabular-nums whitespace-nowrap"
            >
              {statusPillText}
            </StatusBadge>

            <div className="console-bot-card-controls">
              {toggle ? (
                <Switch
                  checked={toggle.checked}
                  disabled={toggle.disabled}
                  aria-busy={toggle.busy || undefined}
                  aria-label={toggle.label ?? i18n.t('启停账号 {0}', [displayName])}
                  onCheckedChange={toggle.onChange}
                />
              ) : null}

              {hasOverflowMenu ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={i18n.t('更多操作')}
                      className="console-bot-card-more-btn"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {menu?.length ? menu.map((item, index) => {
                      const Icon = item.icon
                      const body = <>{Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}{item.label}</>
                      return (
                        <Fragment key={item.key}>
                          {item.separated && index > 0 ? <DropdownMenuSeparator /> : null}
                          {item.href && !item.disabled ? (
                            <DropdownMenuItem asChild variant={item.danger ? 'danger' : undefined}>
                              <Link to={item.href}>{body}</Link>
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem disabled={item.disabled} variant={item.danger ? 'danger' : undefined} onSelect={item.onSelect}>{body}</DropdownMenuItem>
                          )}
                        </Fragment>
                      )
                    }) : null}
                    {menu?.length ? null : onEdit ? (
                      <DropdownMenuItem onSelect={onEdit}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        {i18n.t('编辑凭据')}
                      </DropdownMenuItem>
                    ) : null}
                    {!menu?.length && onRestart ? (
                      <DropdownMenuItem onSelect={onRestart}>
                        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                        {i18n.t('重启')}
                      </DropdownMenuItem>
                    ) : null}
                    {!menu?.length && state === 'online' ? (
                      <DropdownMenuItem asChild>
                        <Link to={chatHref}>
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          {i18n.t('进入聊天')}
                        </Link>
                      </DropdownMenuItem>
                    ) : null}
                    {menu?.length ? null : (
                      <DropdownMenuItem asChild>
                        <Link to={detailHref} onClick={onInspect}>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          {i18n.t('详情')}
                        </Link>
                      </DropdownMenuItem>
                    )}
                    {!menu?.length && !onEdit && endpoint.adapter !== 'sandbox' ? (
                      <DropdownMenuItem asChild>
                        <Link to={editHref}>
                          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {i18n.t('连接管理')}
                        </Link>
                      </DropdownMenuItem>
                    ) : null}
                    {!menu?.length && onDelete ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={onDelete}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {i18n.t('删除')}
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>
        </div>

        {/* Middle Body: Modern Ops Telemetry Grid or Single-Focus Status Callout */}
        {state === 'online' ? (
          <div
            data-slot="telemetry-strip"
            className={cn('console-bot-card-telemetry', telemetryGridClass(telemetryCells.length))}
          >
            {telemetryCells.map((cell) => (
              <div key={cell.id} className="console-bot-card-telemetry-cell">
                <span className="console-bot-card-telemetry-value">
                  {cell.prefix ? (
                    <span
                      aria-hidden="true"
                      data-dir={cell.id}
                      className="console-bot-card-telemetry-prefix"
                    >
                      {cell.prefix}
                    </span>
                  ) : null}
                  {formatCompactCount(cell.value, i18n.number)}
                </span>
                <span className="console-bot-card-telemetry-label">
                  <TelemetryCellIcon id={cell.id} />
                  <span>{i18n.t(cell.label)}</span>
                </span>
              </div>
            ))}
          </div>
        ) : state === 'error' ? (
          <div
            data-slot="error-callout"
            data-tone="danger"
            role="status"
            className="console-bot-card-callout"
            title={endpointError?.message}
          >
            <span className="console-bot-card-callout-icon" aria-hidden="true">
              <AlertTriangle />
            </span>
            <p className="console-bot-card-callout-text line-clamp-2">
              {endpointError ? endpointError.message : i18n.t('连接失败')}
            </p>
          </div>
        ) : state === 'verify' ? (
          <div
            data-slot="verify-callout"
            data-tone="warn"
            role="status"
            className="console-bot-card-callout"
          >
            <span className="console-bot-card-callout-icon" aria-hidden="true">
              <ShieldAlert />
            </span>
            <span className="console-bot-card-callout-text truncate">
              {endpoint.loginStep?.title
                ? i18n.t(endpoint.loginStep.title)
                : i18n.t('等待安全验证 / 扫码登录')}
            </span>
          </div>
        ) : state === 'connecting' ? (
          <div
            data-slot="connecting-strip"
            data-tone="progress"
            role="status"
            className="console-bot-card-callout"
          >
            <span className="console-bot-card-callout-icon" aria-hidden="true">
              <Loader2 className="animate-spin" />
            </span>
            <span className="console-bot-card-callout-text truncate">
              {endpoint.transportLabel?.trim() || i18n.t('正在建立连接…')}
            </span>
          </div>
        ) : (
          <div
            data-slot="stopped-note"
            data-tone="neutral"
            className="console-bot-card-callout"
          >
            <span className="console-bot-card-callout-text truncate">
              {i18n.t('已手动停用，随时可重新启动')}
            </span>
          </div>
        )}
      </div>

      {/* Footer Bar: Live indicator + 1-line status metadata + lightweight contextual actions */}
      <footer className="console-bot-card-footer">
        <div className="console-bot-card-footer-meta">
          <span
            aria-hidden="true"
            data-state={state}
            className="console-bot-card-footer-dot"
          />
          <span className="console-bot-card-meta-text" title={footerMetaText}>
            {footerMetaText}
          </span>
          {state === 'online' && pendingTotal > 0 ? (
            <span className="console-bot-card-pending-chip">
              {i18n.t('{0} 项待处理', [pendingTotal])}
            </span>
          ) : null}
        </div>

        <div className="console-bot-card-actions">
          {state === 'online' ? (
            <>
              <Button asChild size="sm" variant="ghost" className="console-bot-card-detail-btn">
                <Link to={detailHref} onClick={onInspect}>
                  {i18n.t('详情')}
                </Link>
              </Button>
              {onOpenChat ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="console-bot-card-chat-btn"
                  onClick={onOpenChat}
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{i18n.t('进入聊天')}</span>
                  <ArrowRight className="console-bot-card-chat-arrow h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : (
                <Button asChild size="sm" variant="secondary" className="console-bot-card-chat-btn">
                  <Link to={chatHref}>
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{i18n.t('进入聊天')}</span>
                    <ArrowRight className="console-bot-card-chat-arrow h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              )}
            </>
          ) : state === 'verify' ? (
            onVerify ? (
              <Button type="button" size="sm" variant="primary" onClick={onVerify}>
                {i18n.t('立即验证')}
              </Button>
            ) : (
              <Button asChild size="sm" variant="primary">
                <Link to={verifyHref}>{i18n.t('立即验证')}</Link>
              </Button>
            )
          ) : state === 'error' ? (
            <>
              {retryHandler ? (
                <Button type="button" size="sm" variant="secondary" onClick={retryHandler}>
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('重试')}
                </Button>
              ) : null}
              {onEdit ? (
                <Button type="button" size="sm" variant="primary" onClick={onEdit}>
                  {i18n.t('修改凭据')}
                </Button>
              ) : (
                <Button asChild size="sm" variant="primary">
                  <Link to={editHref}>{i18n.t('修改凭据')}</Link>
                </Button>
              )}
            </>
          ) : state === 'stopped' ? (
            startHandler ? (
              <Button type="button" size="sm" variant="secondary" onClick={startHandler}>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {i18n.t('启动账号')}
              </Button>
            ) : (
              <Button asChild size="sm" variant="secondary">
                <Link to={detailHref}>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('启动账号')}
                </Link>
              </Button>
            )
          ) : (
            <Button asChild size="sm" variant="ghost">
              <Link to={detailHref}>{i18n.t('详情')}</Link>
            </Button>
          )}
        </div>
      </footer>
    </article>
  )
}
