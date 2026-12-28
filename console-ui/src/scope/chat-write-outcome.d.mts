import type { ChatIdentityView, ChatPrincipalView, PrincipalsListPlan } from './chat-identity-model.mjs'
import type { ChatBlockView } from './chat-blocks-model.mjs'

export declare const CHAT_WRITE_SETTLE_MS: number
export declare function chatWriteUnknown(error: unknown): boolean

/** `since`: when the request failed (ms, browser clock); the settle wait counts from then. */
interface Since { readonly since: number }
export type MemberWritePlan = Since & { readonly principal: ChatPrincipalView } & (
  | { readonly kind: 'rename'; readonly name: string }
  | { readonly kind: 'split'; readonly identity: ChatIdentityView }
  | { readonly kind: 'merge'; readonly from: ChatPrincipalView })
export interface BlockWritePlan extends Since {
  readonly kind: 'block' | 'unblock'
  readonly block: Pick<ChatBlockView, 'key' | 'adapter' | 'userId'>
  /** Who, as shown to the user. */
  readonly label: string
}
export interface OwnerWritePlan extends Since { readonly principalId: string; readonly name: string }
export interface ChatWriteCheck { readonly applied: boolean; readonly settled: boolean; readonly text: string; readonly incomplete?: boolean }

export declare function memberWriteCheck(listPlan: PrincipalsListPlan, results: readonly PromiseSettledResult<unknown>[], plan: MemberWritePlan, locale?: string, now?: number): ChatWriteCheck
export declare function blockWriteCheck(requests: readonly { key?: string }[], results: readonly PromiseSettledResult<unknown>[], adapters: readonly string[], plan: BlockWritePlan, locale?: string, now?: number): ChatWriteCheck
export declare function ownerWriteCheck(payload: unknown, plan: OwnerWritePlan, locale?: string, now?: number): ChatWriteCheck
