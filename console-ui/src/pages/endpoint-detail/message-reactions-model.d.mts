export interface MessageReactionActor { id: string; name?: string }
export interface MessageReaction { emoji: string; count: number; actors: MessageReactionActor[] }
export interface MessageReactionChange {
  reaction: string
  operation: 'added' | 'removed'
  actor?: MessageReactionActor
}
export interface MessageReactionChip { emoji: string; count: number; mine: boolean; names: string[] }
export interface MessageReactionPush extends MessageReactionChange {
  adapter: string
  endpointKey: string
  channelType: string
  channelId: string
  messageId: string
  parent?: { kind: string; id: string }
}
export function readMessageReactions(value: unknown): MessageReaction[]
export function applyReactionChange(list: readonly MessageReaction[] | undefined, change: MessageReactionChange): MessageReaction[]
export function reactionChips(list: readonly MessageReaction[] | undefined, selfId: string | number | null | undefined): MessageReactionChip[]
export function readReactionPush(data: unknown): MessageReactionPush | null
export function reactionText(value: unknown): string
