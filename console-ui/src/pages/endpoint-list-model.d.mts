export interface EndpointListItem {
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
  contacts?: { friends?: number; groups?: number; channels?: number; members?: number }
}

export function readEndpointList(payload: unknown, locale?: 'zh-CN' | 'en'): EndpointListItem[]
