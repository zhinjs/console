import type { Scope } from './scope-tree.mjs'

export type ChatBlockLevel = 'global' | 'adapter' | 'endpoint' | 'conversation'
export interface ChatBlockIdentity { readonly adapter: string; readonly userId: string }
export interface ChatBlockView extends ChatBlockIdentity {
  readonly level: ChatBlockLevel
  readonly key: string
  readonly displayName?: string
  readonly blockedBy?: string
  readonly blockedAt?: number
}
export type ChatBlockChange = { type: string; level: ChatBlockLevel; key?: string; adapter: string; userId: string }

export declare const CHAT_BLOCKS_RPC: Readonly<{ LIST: 'chat-blocks.list'; ADD: 'chat-blocks.add'; REMOVE: 'chat-blocks.remove' }>
export declare function blockKey(block: Pick<ChatBlockView, 'key' | 'adapter' | 'userId'>): string
export declare function readBlocks(payloads: readonly unknown[]): ChatBlockView[]
export declare function blocksListRequests(adapters?: readonly string[]): Array<{ type: string; level: string; key?: string }>
export declare function blockRequest(identity: ChatBlockIdentity, level: 'global' | 'adapter'): ChatBlockChange
export declare function unblockRequest(block: ChatBlockView): ChatBlockChange
export declare function blocksOfIdentity(blocks: readonly ChatBlockView[], identity: ChatBlockIdentity, person?: { readonly identities: readonly ChatBlockIdentity[] }): ChatBlockView[]
export declare function filterBlocks(blocks: readonly ChatBlockView[], query: string): readonly ChatBlockView[]
export declare function blockScope(block: ChatBlockView): Scope | null
export declare function blockRefusal(error: unknown): string | null
