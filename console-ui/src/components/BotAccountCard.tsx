import type * as React from 'react'
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  AtSign,
  Bot,
  Cable,
  Clock,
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
} from '@zhin.js/ui'
import { adapterManageHref, endpointHref } from '../console-routes.mjs'
import { useI18n } from '../i18n'
import { localizeFailureMessage, readEndpointError } from './endpoint-error-model.mjs'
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
} from './bot-account-card-model.mjs'
import { PlatformGlyph } from './PlatformGlyph'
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
  /** 「启动账号」 is waiting for a start in progress. */
  startDisabled?: boolean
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
  offline: 'warn',
  stopped: 'neutral',
}

function TelemetryStatIcon({ id }: { id: BotAccountTelemetryCell['id'] }): React.ReactElement {
  switch (id) {
    case 'sent':
      return <ArrowUpRight className="console-bot-card-stat-icon" data-dir="sent" aria-hidden="true" />
    case 'received':
      return <ArrowDownLeft className="console-bot-card-stat-icon" data-dir="received" aria-hidden="true" />
    case 'friends':
      return <Users className="console-bot-card-stat-icon" aria-hidden="true" />
    case 'groups':
      return <MessagesSquare className="console-bot-card-stat-icon" aria-hidden="true" />
    case 'channels':
      return <Hash className="console-bot-card-stat-icon" aria-hidden="true" />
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
  startDisabled = false,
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

  const errorMessage = endpointError ? localizeFailureMessage(endpointError.message, i18n.t) : ''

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
            : state === 'offline'
              ? i18n.t('离线')
              : i18n.t('已停用'))

  const statusPillText = state === 'online' && uptime ? `${baseStatusLabel} ${uptime}` : baseStatusLabel

  // An older Host also calls a failed or retrying account's transport stopped; the status above is the truth.
  const contradictsState = state === 'error' && endpoint.transportState === 'stopped'
  const protocolLabel =
    isWorkbench && endpoint.transportLabel?.trim() && !contradictsState
      ? `${endpoint.adapter} · ${endpoint.transportLabel.trim()}`
      : endpoint.adapter

  const detailHref =
    detailHrefProp ??
    hrefProp ??
    endpointHref(endpoint.adapter, endpoint.name)
  const chatHref =
    chatHrefProp ??
    (endpoint.adapter === 'sandbox' ? '/chat' : endpointHref(endpoint.adapter, endpoint.name, 'chat'))
  const verifyHref =
    verifyHrefProp ??
    hrefProp ??
    endpointHref(endpoint.adapter, endpoint.name, 'access')
  // Where a stopped account can be started when the card itself cannot start it.
  const startHref = endpointHref(endpoint.adapter, endpoint.name, 'access')
  const editHref = editHrefProp ?? adapterManageHref(endpoint.adapter, endpoint.name)

  const telemetryCells = state === 'online' ? buildOnlineTelemetryCells(endpoint) : []
  const footerMeta = resolveFooterStatusMeta(state, endpoint, endpointError)
  const footerMetaText = footerMeta.localized ? i18n.t(footerMeta.text) : footerMeta.text
  // 「修改凭据」 only when the credentials are the problem: a kicked QQ or an unreachable address is not.
  const errorEditLabel = endpointError?.category === 'auth' ? i18n.t('修改凭据') : i18n.t('编辑账号')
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
      {/* Main Row: Squircle Halo Avatar (left) + Structured Title & Meta Columns (right) */}
      <div className="console-bot-card-main">
        <div className="console-bot-card-avatar-wrap" data-state={state} data-tone={platformBadge.tone}>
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
              {monogram ?? <Bot className="h-6 w-6" />}
            </div>
          )}

          <span
            aria-hidden="true"
            title={endpoint.adapter}
            data-tone={platformBadge.tone}
            data-code={platformBadge.code}
            className="console-bot-card-platform-badge"
          >
            <PlatformGlyph icon={platformBadge.icon} className="console-bot-card-platform-svg" />
          </span>
        </div>

        <div className="console-bot-card-info">
          {/* Layer 1: Nickname + Status + Lightweight Chat Entry + Overflow Menu */}
          <div className="console-bot-card-head">
            <div className="console-bot-card-title-group">
              <Link
                to={detailHref}
                onClick={onSelect || onInspect ? handleTitleClick : undefined}
                className="console-bot-card-name"
                title={displayName}
              >
                {displayName}
              </Link>
              {state === 'online' && pendingTotal > 0 ? (
                <span className="console-bot-card-pending-chip">
                  {i18n.t('{0} 项待处理', [pendingTotal])}
                </span>
              ) : null}
            </div>

            <div
              className="console-bot-card-head-actions"
              onClick={(e) => e.stopPropagation()}
            >
              <StatusBadge
                status={STATE_TO_STATUS_TONE[state]}
                className="shrink-0 tabular-nums whitespace-nowrap"
              >
                {statusPillText}
              </StatusBadge>

              {state === 'online' ? (
                onOpenChat ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="console-bot-card-chat-link"
                    title={i18n.t('进入聊天')}
                    onClick={onOpenChat}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{i18n.t('进入聊天')}</span>
                  </Button>
                ) : (
                  <Button asChild size="sm" variant="ghost" className="console-bot-card-chat-link">
                    <Link to={chatHref} title={i18n.t('进入聊天')}>
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{i18n.t('进入聊天')}</span>
                    </Link>
                  </Button>
                )
              ) : null}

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

          {/* Layer 2: Structured Meta Columns (Protocol | Account | Uptime) */}
          <div className="console-bot-card-meta">
            <div className="console-bot-card-meta-item">
              <span className="console-bot-card-meta-heading">
                <Cable className="console-bot-card-meta-icon" aria-hidden="true" />
                <span>{i18n.t('协议')}</span>
              </span>
              <span className="console-bot-card-meta-value" title={protocolLabel}>
                {protocolLabel}
              </span>
            </div>

            <div className="console-bot-card-meta-item">
              <span className="console-bot-card-meta-heading">
                <AtSign className="console-bot-card-meta-icon" aria-hidden="true" />
                <span>{i18n.t('账号')}</span>
              </span>
              <span className="console-bot-card-meta-value console-bot-card-meta-mono" title={endpoint.name}>
                {endpoint.name}
              </span>
            </div>

            {uptime ? (
              <div className="console-bot-card-meta-item">
                <span className="console-bot-card-meta-heading">
                  <Clock className="console-bot-card-meta-icon" aria-hidden="true" />
                  <span>{i18n.t('运行时长')}</span>
                </span>
                <span className="console-bot-card-meta-value console-bot-card-meta-mono">
                  {uptime}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Layer 3: Compact Translucent Stats Bar (online) or Single-Focus Action Callout (non-online) */}
      {state === 'online' ? (
        <div
          data-slot="telemetry-strip"
          className={cn('console-bot-card-stats', telemetryGridClass(telemetryCells.length))}
        >
          {telemetryCells.map((cell, index) => (
            <div
              key={cell.id}
              data-dir={cell.id === 'sent' || cell.id === 'received' ? cell.id : undefined}
              data-group-break={index === 2 ? 'true' : undefined}
              className="console-bot-card-stat-cell"
            >
              <TelemetryStatIcon id={cell.id} />
              <span className="console-bot-card-stat-value">
                {formatCompactCount(cell.value, i18n.number)}
              </span>
              <span className="console-bot-card-stat-label">
                {i18n.t(cell.label)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div
          data-slot={
            state === 'error'
              ? 'error-callout'
              : state === 'verify'
                ? 'verify-callout'
                : state === 'connecting'
                  ? 'connecting-strip'
                  : state === 'offline'
                    ? 'offline-note'
                    : 'stopped-note'
          }
          data-tone={
            state === 'error'
              ? 'danger'
              : state === 'verify'
                ? 'warn'
                : state === 'connecting'
                  ? 'progress'
                  : 'neutral'
          }
          role={state === 'stopped' ? undefined : 'status'}
          className="console-bot-card-callout"
          title={state === 'error' && endpointError ? `${footerMetaText}: ${errorMessage}` : undefined}
        >
          <div className="console-bot-card-callout-body">
            {state === 'error' ? (
              <AlertCircle className="console-bot-card-callout-icon" aria-hidden="true" />
            ) : state === 'verify' ? (
              <ShieldAlert className="console-bot-card-callout-icon" aria-hidden="true" />
            ) : state === 'connecting' ? (
              <Loader2 className="console-bot-card-callout-icon animate-spin" aria-hidden="true" />
            ) : null}

            <span className="console-bot-card-callout-text">
              {state === 'error'
                ? (endpointError ? `${footerMetaText} · ${errorMessage}` : i18n.t('连接失败'))
                : state === 'verify'
                  ? (endpoint.loginStep?.title ? i18n.t(endpoint.loginStep.title) : i18n.t('等待安全验证 / 扫码登录'))
                  : state === 'connecting'
                    ? (endpoint.transportLabel?.trim() || i18n.t('正在建立连接…'))
                    : state === 'offline'
                      ? i18n.t('账号没有停用，但现在没连上')
                      : i18n.t('已手动停用，随时可重新启动')}
            </span>
          </div>

          <div className="console-bot-card-callout-actions">
            {state === 'verify' ? (
              onVerify ? (
                <Button type="button" size="sm" variant="secondary" onClick={onVerify}>
                  {i18n.t('立即验证')}
                </Button>
              ) : (
                <Button asChild size="sm" variant="secondary">
                  <Link to={verifyHref}>{i18n.t('立即验证')}</Link>
                </Button>
              )
            ) : state === 'error' ? (
              <>
                {retryHandler ? (
                  <Button type="button" size="sm" variant="secondary" onClick={retryHandler}>
                    {i18n.t('重试')}
                  </Button>
                ) : null}
                {onEdit ? (
                  <Button type="button" size="sm" variant="secondary" onClick={onEdit}>
                    {errorEditLabel}
                  </Button>
                ) : (
                  <Button asChild size="sm" variant="secondary">
                    <Link to={editHref}>{errorEditLabel}</Link>
                  </Button>
                )}
              </>
            ) : state === 'stopped' ? (
              startHandler ? (
                <Button type="button" size="sm" variant="secondary" disabled={startDisabled} onClick={startHandler}>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('启动账号')}
                </Button>
              ) : (
                <Button asChild size="sm" variant="secondary">
                  <Link to={startHref}>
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
        </div>
      )}
    </article>
  )
}
