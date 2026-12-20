import type { ReceivedMessage } from './types'

export const MAX_LOCAL_ATTACHMENT_BYTES: number

export type LocalAttachmentKind = 'image' | 'video' | 'audio' | 'file'

export function classifyFileAttachmentType(file: { type?: string; name?: string } | null | undefined): LocalAttachmentKind
export function isAttachmentTooLarge(file: { size?: number } | null | undefined, maxBytes?: number): boolean
export function formatFileSize(bytes: number | undefined): string
export function formatRecordingDuration(seconds: number): string

export interface ActiveMentionQuery {
  start: number
  end: number
  query: string
}

export function findActiveMentionQuery(text: string, cursorPos?: number): ActiveMentionQuery | null

export interface MentionCandidate {
  uid: string
  name: string
  role: string
  isAll: boolean
}

export function filterMentionCandidates(
  members: ReadonlyArray<{ uid?: string; user_id?: number | string; id?: string; name?: string; nickname?: string; card?: string; role?: string }>,
  query: string,
  options?: { includeAll?: boolean; allLabel?: string; limit?: number },
): MentionCandidate[]

export interface ComposerMention {
  target: string
  name: string
}

export function buildTextAndMentionSegments(
  text: string,
  pendingMentions: ReadonlyArray<ComposerMention> | undefined,
  parseBase: (chunk: string) => Array<{ type: string; data?: Record<string, unknown> }>,
): Array<{ type: string; data?: Record<string, unknown> }>

export function extractReplyMessageId(data: Record<string, unknown> | undefined): string | null

export interface ResolvedReplyReference {
  messageId: string | null
  rowId: string | null
  found: boolean
  senderName: string
  summary: string
  thumbnailUrl: string | null
}

export function resolveReplyReference(
  data: Record<string, unknown> | undefined,
  messages: ReadonlyArray<ReceivedMessage> | undefined,
  locale?: 'zh-CN' | 'en',
  summarize?: (content: ReceivedMessage['content']) => string,
): ResolvedReplyReference

export function buildMemberNameMap(
  members: ReadonlyArray<{ uid?: string; user_id?: number | string; id?: string; name?: string; nickname?: string; card?: string }> | undefined,
  messages: ReadonlyArray<ReceivedMessage> | undefined,
): Map<string, string>

export function buildMemberRoleMap(
  members: ReadonlyArray<{ uid?: string; user_id?: number | string; id?: string; role?: string }> | undefined,
): Map<string, 'owner' | 'admin'>

export function resolveMentionName(
  target: string,
  explicitName: string | undefined,
  memberNameMap: ReadonlyMap<string, string> | null | undefined,
): string

export function isImageOnlyContent(content: ReceivedMessage['content'] | undefined): boolean

export function safeExternalUrl(raw: unknown): string | null

export interface CardField {
  label: string
  value: string
}

export interface CardMeta {
  title: string
  subtitle: string
  description: string
  image: string | null
  url: string | null
  source: string
  fields: CardField[]
  /** Host of `url` without `www.`, `''` when there is none. */
  domain: string
  music: MusicMeta | null
}

export interface MusicMeta {
  artist: string
  audio: string | null
  /** The music service as listeners know it (「QQ音乐」), or the link's host. */
  platform: string
}

export function extractCardMeta(data: Record<string, unknown> | undefined): CardMeta
export function extractMusicMeta(data: Record<string, unknown> | undefined, url?: string | null, musicSegment?: boolean): MusicMeta | null
export function urlDomain(url: unknown): string
export function formatSegmentFileSize(value: unknown): string
export function fileTypeBadge(name: unknown): { label: string; tone: 'red' | 'blue' | 'green' | 'orange' | 'violet' | 'pink' | 'teal' | 'gray' }
/** One share / card / forward / file / link and nothing else: drawn without a bubble around it. */
export function isStandaloneCardContent(content: readonly { type: string; data?: unknown }[] | undefined): boolean

export type TextLinkToken =
  | { type: 'text'; value: string }
  | { type: 'link'; href: string; label: string }

export function tokenizeTextLinks(text: string): TextLinkToken[]

export const BUTTON_GROUP_SEGMENT_TYPES: ReadonlySet<string>

export function isButtonSegmentType(type: string): boolean

export type NormalizedButtonVariant = 'primary' | 'secondary' | 'danger' | 'link'

export interface NormalizedButton {
  id: string
  label: string
  variant: NormalizedButtonVariant
  url: string | null
  callbackData: string | null
  disabled: boolean
}

export function normalizeButtonItem(raw: unknown): NormalizedButton | null

export function extractButtonRows(seg: { type: string; data?: Record<string, unknown> } | null | undefined): NormalizedButton[][]

export function summarizeButtonSegment(
  seg: { type: string; data?: Record<string, unknown> } | null | undefined,
  locale?: 'zh-CN' | 'en',
): string
