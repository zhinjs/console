export declare class IamRequestError extends Error {
  constructor(message: string, options?: { status?: number; code?: string; hostMessage?: string; retryAfter?: number; requestOutcome?: unknown })
  readonly status: number
  readonly code: string
  readonly hostMessage: string
  readonly retryAfter?: number
  /** Present when the Host said whether an instance-backed write ran. */
  readonly details?: { readonly requestOutcome: 'unknown' | 'not-dispatched' }
}
export type IamErrorKind = 'unsupported' | 'last_owner' | 'forbidden' | 'database_busy' | 'unavailable' | 'failed'
export function iamErrorKind(error: unknown): IamErrorKind
export function readIamReply(status: number, json: unknown, t: (message: string, values?: readonly unknown[]) => string, retryAfterHeader?: string | null): unknown
export function iamAnswered(json: unknown): boolean
export function iamUnanswered(message: string): Error
export function iamListReadable(type: string, data: unknown): boolean
