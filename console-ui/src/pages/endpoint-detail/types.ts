export interface EndpointInfo {
  endpoint: { id: string; adapter: string }
  name: string
  adapter: string
  connected: boolean
  status: 'online' | 'offline'
  /** Per conversation kind (`ConsoleEndpointSummary.kinds`); absent on older Hosts. */
  kinds?: Partial<Record<'private' | 'group' | 'channel', {
    quote?: boolean
    /** `endpoint.recall_message` works here; `timeLimitSeconds`: a plain member's window for own messages. */
    recall?: { timeLimitSeconds?: number }
    /** `endpoint.react_message` works here; `emojis` is the vocabulary (empty: any emoji). */
    reaction?: { emojis?: ReadonlyArray<{ value: string; label?: string }> }
  }>>
  /** Stable capability ids advertised by `endpoint.list` / `endpoint.info`. */
  managementCapabilities?: readonly string[]
  /** Classified reason of the last failed start while offline. */
  lastError?: { category: string; message: string; at: number }
  /** Last failed start (code + timestamp) while offline. */
  startFailure?: { code: string; at: number }
  /** The account's own profile, when the adapter reports it. */
  nickname?: string
  avatarUrl?: string
}

export interface ReqItem {
  id?: number
  platformRequestId: string
  type: string
  sender: { id: string; name?: string; avatar?: string }
  comment: string
  channel: { id: string; type: string }
  timestamp: number
  canAct?: boolean
}

export interface NoticeItem {
  id: number
  noticeType: string
  channel: { id: string; type: string }
  payload: string
  timestamp: number
}

export interface ReceivedMessage {
  /** Original canonical identity from the Host; never synthesize it from display fields. */
  conversation?: DiagnosticConversation
  endpoint?: { id: string; adapter: string }
  messageId?: string
  platformMessageId?: string
  outgoing?: boolean
  directionUnknown?: boolean
  local?: boolean
  /** Sent from this Console: what the send receipt says (chat-workspace-model). */
  delivery?: import('./chat-workspace-model.mjs').DeliveryState
  failure?: string
  /** An unknown send whose text can be put back into the box. */
  restorable?: boolean
  parent?: ChannelParentRef
  threadId?: string
  rendering?: import('./rendering-diagnostics.mjs').RenderingDiagnostic
  renderingError?: string
  id: string
  channelId: string
  channelType: string
  sender: { id: string; name?: string; avatar?: string }
  content: Array<{ type: string; data?: Record<string, unknown> }>
  timestamp: number
}

/** 合并展示用：控制台发出的消息右对齐 */
export type ChatRow = ReceivedMessage & { outgoing?: boolean }

/** Public Console Inbox RPC row, not a database table row. */
export interface InboxMessageRow {
  id: number
  platformMessageId: string
  sender: { id: string; name?: string; avatar?: string }
  content: unknown
  segments?: Array<{ type: string; data?: Record<string, unknown> }>
  raw: unknown
  timestamp: number
  channel: { id: string; type: string; parent?: ChannelParentRef }
  direction?: 'inbound' | 'outbound'
  rendering?: import('./rendering-diagnostics.mjs').RenderingDiagnostic
  renderingError?: string
  conversation?: DiagnosticConversation
  /** Current reactions (Host `inbox.messages`; absent when none or on older Hosts). */
  reactions?: import('./message-reactions-model.mjs').MessageReaction[]
}

export interface DiagnosticConversation {
  endpoint: { id: string; adapter: string }
  kind: 'private' | 'group' | 'channel'
  id: string
  parent?: { kind: 'private' | 'group' | 'channel'; id: string }
  threadId?: string
}

export interface InboxRequestRow {
  id: number
  platform_request_id: string
  type: string
  sub_type: string | null
  channel_id: string
  channel_type: string
  sender_id: string
  sender_name: string | null
  comment: string | null
  created_at: number
  resolved: number
  resolved_at: number | null
}

export interface InboxNoticeRow {
  id: number
  platform_notice_id: string
  type: string
  sub_type: string | null
  channel_id: string
  channel_type: string
  operator_id: string | null
  operator_name: string | null
  target_id: string | null
  target_name: string | null
  payload: string
  created_at: number
}

export type SidebarSelection =
  | {
      type: 'channel'
      id: string
      name: string
      channelType: 'private' | 'group' | 'channel'
      parent?: ChannelParentRef
      threadId?: string
    }
  | { type: 'requests' }
  | { type: 'notices' }

export type ConversationChannelType = 'private' | 'group' | 'channel'

/** 与 Host `ConsoleChannelParent` / sendMessage parent 一致 */
export type ChannelParentType = 'group' | 'guild'

export interface ChannelParentRef {
  type: ChannelParentType
  id: string
  name?: string
}

export interface ConversationEntry {
  id: string
  name: string
  channelType: ConversationChannelType
  parent?: ChannelParentRef
  /** Picture the Host listed (friend / group / channel); derived otherwise (chat-avatar-model). */
  avatar?: string
  lastMessagePreview?: string
  lastMessageAt?: number
  /** No preview because the messages could not all be read, not because there are none. */
  previewUnread?: boolean
  unreadCount: number
  /** 置顶 in this browser (conversation-list-prefs). */
  pinned?: boolean
}

export type ConversationSectionId = ConversationChannelType

export interface ConversationSection {
  id: ConversationSectionId
  title: string
  entries: ConversationEntry[]
  emptyHint?: string
  hidden?: boolean
}

export type MemberRow = {
  user_id?: number
  nickname?: string
  card?: string
  role?: string
  id?: string
  name?: string
  [k: string]: unknown
}
