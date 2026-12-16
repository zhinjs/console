import type * as React from 'react'
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  Bot,
  ExternalLink,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCw,
  Settings2,
  ShieldAlert,
  Trash2,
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
      {/* Top Atmosphere Banner with single frosted StatusBadge + quick controls */}
      <div className="console-bot-card-banner" data-state={state} data-tone={platformBadge.tone}>
        <div
          className="console-bot-card-banner-actions"
          onClick={(e) => e.stopPropagation()}
        >
          {state === 'online' && pendingTotal > 0 ? (
            <span className="console-bot-card-pending-chip">
              {i18n.t('{0} 项待处理', [pendingTotal])}
            </span>
          ) : null}

          <span className="console-bot-card-status-wrap">
            <StatusBadge
              status={STATE_TO_STATUS_TONE[state]}
              className="border-0 bg-transparent p-0 shadow-none shrink-0 tabular-nums whitespace-nowrap"
            >
              {statusPillText}
            </StatusBadge>
          </span>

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

      {/* Profile Header: Overlapping Circular Avatar + Clean Name & Subtitle */}
      <div className="console-bot-card-profile">
        <div className="console-bot-card-avatar-wrap">
          {showAvatar ? (
            <img
              src={safeAvatarUrl}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="console-bot-card-avatar-img rounded-full ring-4 ring-[var(--console-surface-raised)]"
            />
          ) : (
            <div
              aria-hidden="true"
              data-tone={platformBadge.tone}
              className="console-bot-card-avatar-fallback rounded-full ring-4 ring-[var(--console-surface-raised)]"
            >
              {monogram ?? <Bot className="h-6 w-6" />}
            </div>
          )}

          <span
            aria-hidden="true"
            title={endpoint.adapter}
            data-tone={platformBadge.tone}
            data-code={platformBadge.code}
            className="console-bot-card-platform-badge rounded-full ring-2 ring-[var(--console-surface-raised)]"
          >
            <PlatformGlyph icon={platformBadge.icon} className="console-bot-card-platform-svg" />
          </span>
        </div>

        <div className="console-bot-card-title-col">
          <Link
            to={detailHref}
            onClick={onSelect || onInspect ? handleTitleClick : undefined}
            className="console-bot-card-name"
            title={displayName}
          >
            {displayName}
          </Link>
          <p className="console-bot-card-sub" title={monoSubtitle}>
            {monoSubtitle}
          </p>
        </div>
      </div>

      {/* Bottom Row: Open Borderless Telemetry / Inline Status (left) + Rounded Pill CTA (right) */}
      <footer className="console-bot-card-bottom">
        <div className="console-bot-card-bottom-main">
          {state === 'online' ? (
            <div
              data-slot="telemetry-strip"
              className={cn('console-bot-card-telemetry', telemetryGridClass(telemetryCells.length))}
            >
              {telemetryCells.map((cell) => (
                <div
                  key={cell.id}
                  data-dir={cell.id === 'sent' || cell.id === 'received' ? cell.id : undefined}
                  className="console-bot-card-telemetry-cell"
                >
                  <span className="console-bot-card-telemetry-value">
                    {formatCompactCount(cell.value, i18n.number)}
                  </span>
                  <span className="console-bot-card-telemetry-label">
                    {i18n.t(cell.label)}
                  </span>
                </div>
              ))}
            </div>
          ) : state === 'error' ? (
            <div
              data-slot="error-callout"
              data-tone="danger"
              role="status"
              className="console-bot-card-inline-status"
              title={endpointError ? `${footerMetaText}: ${endpointError.message}` : footerMetaText}
            >
              <AlertCircle className="console-bot-card-inline-icon" aria-hidden="true" />
              <span className="console-bot-card-inline-text">
                {endpointError ? `${footerMetaText} · ${endpointError.message}` : i18n.t('连接失败')}
              </span>
            </div>
          ) : state === 'verify' ? (
            <div
              data-slot="verify-callout"
              data-tone="warn"
              role="status"
              className="console-bot-card-inline-status"
            >
              <ShieldAlert className="console-bot-card-inline-icon" aria-hidden="true" />
              <span className="console-bot-card-inline-text">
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
              className="console-bot-card-inline-status"
            >
              <Loader2 className="console-bot-card-inline-icon animate-spin" aria-hidden="true" />
              <span className="console-bot-card-inline-text">
                {endpoint.transportLabel?.trim() || i18n.t('正在建立连接…')}
              </span>
            </div>
          ) : (
            <div
              data-slot="stopped-note"
              data-tone="neutral"
              className="console-bot-card-inline-status"
            >
              <span className="console-bot-card-inline-text">
                {i18n.t('已手动停用，随时可重新启动')}
              </span>
            </div>
          )}
        </div>

        <div className="console-bot-card-actions">
          {state === 'online' ? (
            onOpenChat ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                className="console-bot-card-chat-btn rounded-full bg-foreground px-4 text-background hover:bg-foreground/90"
                onClick={onOpenChat}
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{i18n.t('进入聊天')}</span>
                <ArrowRight className="console-bot-card-chat-arrow h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                asChild
                size="sm"
                variant="primary"
                className="console-bot-card-chat-btn rounded-full bg-foreground px-4 text-background hover:bg-foreground/90"
              >
                <Link to={chatHref}>
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{i18n.t('进入聊天')}</span>
                  <ArrowRight className="console-bot-card-chat-arrow h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            )
          ) : state === 'verify' ? (
            onVerify ? (
              <Button type="button" size="sm" variant="secondary" className="rounded-full px-4" onClick={onVerify}>
                {i18n.t('立即验证')}
              </Button>
            ) : (
              <Button asChild size="sm" variant="secondary" className="rounded-full px-4">
                <Link to={verifyHref}>{i18n.t('立即验证')}</Link>
              </Button>
            )
          ) : state === 'error' ? (
            <>
              {retryHandler ? (
                <Button type="button" size="sm" variant="secondary" className="rounded-full px-3.5" onClick={retryHandler}>
                  {i18n.t('重试')}
                </Button>
              ) : null}
              {onEdit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  className="rounded-full bg-foreground px-4 text-background hover:bg-foreground/90"
                  onClick={onEdit}
                >
                  {i18n.t('修改凭据')}
                </Button>
              ) : (
                <Button
                  asChild
                  size="sm"
                  variant="primary"
                  className="rounded-full bg-foreground px-4 text-background hover:bg-foreground/90"
                >
                  <Link to={editHref}>{i18n.t('修改凭据')}</Link>
                </Button>
              )}
            </>
          ) : state === 'stopped' ? (
            startHandler ? (
              <Button type="button" size="sm" variant="secondary" className="rounded-full px-4" onClick={startHandler}>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {i18n.t('启动账号')}
              </Button>
            ) : (
              <Button asChild size="sm" variant="secondary" className="rounded-full px-4">
                <Link to={detailHref}>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {i18n.t('启动账号')}
                </Link>
              </Button>
            )
          ) : (
            <Button asChild size="sm" variant="ghost" className="rounded-full px-3.5">
              <Link to={detailHref}>{i18n.t('详情')}</Link>
            </Button>
          )}
        </div>
      </footer>
    </article>
  )
}
