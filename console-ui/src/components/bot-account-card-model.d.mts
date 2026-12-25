import type { EndpointErrorInfo } from './endpoint-error-model.mjs'

export type BotAccountCardState = 'online' | 'connecting' | 'verify' | 'error' | 'offline' | 'stopped'

export interface BotAccountTelemetryCell {
  id: 'sent' | 'received' | 'friends' | 'groups' | 'channels'
  value: number
  label: string
  prefix?: '↑' | '↓'
}

export interface BotAccountCardEndpointLike {
  name?: string
  adapter?: string
  connected?: boolean
  status?: 'online' | 'offline'
  nickname?: string
  avatarUrl?: string
  connectedAt?: number
  pendingLogin?: boolean
  loginStep?: { index?: number; total?: number; title?: string } | null
  transportState?: string
  transportLabel?: string
  messageStats?: { sent: number; received: number }
  contacts?: { friends?: number; groups?: number; channels?: number; members?: number }
  lastError?: { category: string; message: string; at: number }
  startFailure?: { code: string; at: number }
}

export function resolveBotAccountCardState(
  endpoint: BotAccountCardEndpointLike | null | undefined,
  options?: { hasPendingLoginTask?: boolean },
): BotAccountCardState

export function formatCompactUptime(connectedAt?: number, now?: number): string | null

export function formatCompactCount(value: number, formatNumber?: (n: number) => string): string

export function buildOnlineTelemetryCells(
  endpoint: BotAccountCardEndpointLike | null | undefined,
): BotAccountTelemetryCell[]

export function telemetryGridClass(cellCount: number): 'grid-cols-2' | 'grid-cols-3' | 'grid-cols-4'

export const ERROR_CATEGORY_FOOTER_LABELS: Readonly<Record<string, string>>

export function resolveFooterStatusMeta(
  state: BotAccountCardState,
  endpoint: BotAccountCardEndpointLike | null | undefined,
  endpointError?: EndpointErrorInfo | null,
): { text: string; localized: boolean }

export function sanitizeAvatarUrl(url?: string): string | null

export function monogramOf(label?: string): string | null

export type BotPlatformIconId =
  | 'qq'
  | 'telegram'
  | 'discord'
  | 'slack'
  | 'github'
  | 'feishu'
  | 'dingtalk'
  | 'wechat'
  | 'kook'
  | 'email'
  | 'sandbox'
  | 'generic'

export function resolvePlatformMicroBadge(adapter?: string): {
  code: string
  tone: 1 | 2 | 3 | 4 | 5
  icon: BotPlatformIconId
}
