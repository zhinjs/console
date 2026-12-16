export interface ReactionOption {
  /** Goes into `endpoint.react_message`'s `emoji` (a QQ face id, a Unicode emoji, …). */
  value: string
  label?: string
}
export const DEFAULT_REACTIONS: readonly ReactionOption[]
export function recallFacts(kinds: unknown, channelType: unknown): { timeLimitSeconds?: number } | null
export function reactionOptions(kinds: unknown, channelType: unknown): ReactionOption[] | null
export function messagePlatformId(row: { local?: boolean; messageId?: string; platformMessageId?: string } | null | undefined): string
export type ChatRole = 'owner' | 'admin' | 'member' | 'unknown' | undefined
export function canRecallMessage(input: {
  own: boolean
  timestamp: number
  now: number
  channelType: 'private' | 'group' | 'channel'
  selfRole: ChatRole
  senderRole: ChatRole
  timeLimitSeconds?: number
}): boolean
