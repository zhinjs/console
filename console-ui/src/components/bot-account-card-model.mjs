import { readEndpointError } from './endpoint-error-model.mjs'

/**
 * Pure presentation model for the universal `<BotAccountCard>` v2 component.
 * Covers the 6 canonical states (`online`, `connecting`, `verify`, `error`, `offline`, `stopped`),
 * adaptive 2/3/4-cell telemetry strip, compact uptime formatting, and platform micro-badges.
 */

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Resolve the single canonical visual state for an account card.
 * Priority: verify (pending login / challenge) > online > error > connecting > offline > stopped.
 * An account still retrying shows why the last attempt failed. `stopped` means switched off: the Host
 * says so, or the caller has no runtime state; any other unconnected account is `offline`.
 */
export function resolveBotAccountCardState(endpoint, options = {}) {
  if (!endpoint || typeof endpoint !== 'object') return 'stopped'
  const hasPendingTask = Boolean(options.hasPendingLoginTask)
  const hasLoginStep = endpoint.loginStep != null && typeof endpoint.loginStep === 'object'
  const isConnectedOnline = endpoint.connected === true || endpoint.status === 'online'

  if (endpoint.pendingLogin === true) return 'verify'
  if (!isConnectedOnline && (hasPendingTask || hasLoginStep)) return 'verify'
  if (isConnectedOnline) return 'online'
  // Before `stopped`: a Host may still call an account stopped while it waits for its next start attempt.
  if (readEndpointError(endpoint) !== null) return 'error'
  if (endpoint.transportState === 'stopped') return 'stopped'
  if (endpoint.transportState === 'connecting' || endpoint.transportState === 'reconnecting') {
    return 'connecting'
  }
  return endpoint.transportState ? 'offline' : 'stopped'
}

/**
 * Compact universal duration for the online status pill: `2h 4m`, `3d 5h`, `12m`, or `null`.
 */
export function formatCompactUptime(connectedAt, now = Date.now()) {
  if (typeof connectedAt !== 'number' || !Number.isFinite(connectedAt) || connectedAt <= 0) {
    return null
  }
  const ms = Math.max(0, now - connectedAt)
  const totalMinutes = Math.floor(ms / 60_000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  return `${Math.max(minutes, 1)}m`
}

export function formatCompactCount(value, formatNumber = (n) => String(n)) {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value >= 100_000) return `${(value / 1_000).toFixed(0)}k`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`
  return formatNumber(value)
}

/**
 * Build the adaptive 2-to-4-cell telemetry strip for an online account.
 * Always includes `sent` and `received`; appends `friends` (when available) and
 * `groups` (or `channels` when `groups` is absent). Never emits empty `—` cells.
 */
export function buildOnlineTelemetryCells(endpoint) {
  const sent = isNonNegativeNumber(endpoint?.messageStats?.sent) ? endpoint.messageStats.sent : 0
  const received = isNonNegativeNumber(endpoint?.messageStats?.received)
    ? endpoint.messageStats.received
    : 0

  const cells = [
    { id: 'sent', value: sent, label: '发送', prefix: '↑' },
    { id: 'received', value: received, label: '接收', prefix: '↓' },
  ]

  const contacts = endpoint?.contacts
  if (contacts && typeof contacts === 'object') {
    if (isNonNegativeNumber(contacts.friends)) {
      cells.push({ id: 'friends', value: contacts.friends, label: '好友' })
    }
    if (isNonNegativeNumber(contacts.groups)) {
      cells.push({ id: 'groups', value: contacts.groups, label: '群聊' })
    } else if (isNonNegativeNumber(contacts.channels)) {
      cells.push({ id: 'channels', value: contacts.channels, label: '频道' })
    }
  }

  return cells
}

export function telemetryGridClass(cellCount) {
  if (cellCount >= 4) return 'grid-cols-4'
  if (cellCount === 3) return 'grid-cols-3'
  return 'grid-cols-2'
}

export const ERROR_CATEGORY_FOOTER_LABELS = Object.freeze({
  auth: '凭据错误',
  config: '配置错误',
  network: '网络错误',
  timeout: '连接超时',
  process_exit: '进程异常',
  unknown: '连接失败',
})

/**
 * Crisp 1-line footer status metadata (left side of footer bar).
 */
export function resolveFooterStatusMeta(state, endpoint, endpointError = null) {
  if (state === 'online') {
    const transport = typeof endpoint?.transportLabel === 'string' ? endpoint.transportLabel.trim() : ''
    return { text: transport || '连接正常', localized: !transport }
  }
  if (state === 'verify') {
    return { text: '等待验证', localized: true }
  }
  if (state === 'connecting') {
    const transport = typeof endpoint?.transportLabel === 'string' ? endpoint.transportLabel.trim() : ''
    return { text: transport || '连接中', localized: !transport }
  }
  if (state === 'error') {
    const category = endpointError?.category ?? 'unknown'
    return {
      text: ERROR_CATEGORY_FOOTER_LABELS[category] ?? ERROR_CATEGORY_FOOTER_LABELS.unknown,
      localized: true,
    }
  }
  if (state === 'offline') return { text: '离线', localized: true }
  return { text: '已停用', localized: true }
}

export function sanitizeAvatarUrl(url) {
  if (typeof url !== 'string' || !url) return null
  const trimmed = url.trim()
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('https://') || lower.startsWith('http://')) return trimmed
  if (lower.startsWith('data:image/') && !lower.startsWith('data:image/svg+xml')) return trimmed
  return null
}

export function monogramOf(label) {
  if (typeof label !== 'string') return null
  const trimmed = label.trim()
  if (!trimmed) return null
  const first = Array.from(trimmed)[0]
  if (!first) return null
  return /[\p{L}\p{N}]/u.test(first) ? first.toUpperCase() : null
}

/**
 * Platform micro-badge metadata (code, category tint 1..5, and vector icon id).
 * Uses the 5 soft-card category tints (`tone: 1..5`, ADR 0063 D34).
 */
export function resolvePlatformMicroBadge(adapter) {
  const key = String(adapter ?? '').trim().toLowerCase()
  if (key.includes('icqq') || key === 'qq' || key.includes('qq-') || key.includes('onebot') || key.includes('napcat')) {
    return { code: 'QQ', tone: 1, icon: 'qq' }
  }
  if (key.includes('telegram') || key === 'tg') {
    return { code: 'TG', tone: 4, icon: 'telegram' }
  }
  if (key.includes('discord')) {
    return { code: 'DC', tone: 2, icon: 'discord' }
  }
  if (key.includes('slack')) {
    return { code: 'SL', tone: 2, icon: 'slack' }
  }
  if (key.includes('github')) {
    return { code: 'GH', tone: 1, icon: 'github' }
  }
  if (key.includes('lark') || key.includes('feishu')) {
    return { code: 'FS', tone: 4, icon: 'feishu' }
  }
  if (key.includes('dingtalk')) {
    return { code: 'DT', tone: 4, icon: 'dingtalk' }
  }
  if (key.includes('kook')) {
    return { code: 'KK', tone: 3, icon: 'kook' }
  }
  if (key.includes('wecom') || key.includes('wechat') || key.includes('weixin')) {
    return { code: 'WX', tone: 3, icon: 'wechat' }
  }
  if (key.includes('email') || key.includes('mail')) {
    return { code: '@', tone: 5, icon: 'email' }
  }
  if (key.includes('sandbox')) {
    return { code: 'SB', tone: 4, icon: 'sandbox' }
  }
  const letters = key.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'IM'
  return { code: letters, tone: 1, icon: 'generic' }
}
