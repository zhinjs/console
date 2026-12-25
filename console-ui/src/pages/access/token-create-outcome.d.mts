export declare const TOKEN_CREATE_SETTLE_MS: number

export interface TokenCreateAuthFailure {
  readonly status: number
  readonly code: string
  readonly message?: string
  readonly requestOutcome?: 'unknown' | 'not-dispatched'
}

export declare function authFailureAsError(failure: TokenCreateAuthFailure | null | undefined): {
  message: string
  details: { transport?: string; serverCode?: string; httpStatus?: number; requestOutcome?: 'unknown' | 'not-dispatched' }
}

export declare function tokenCreateUnknown(error: unknown): boolean

export declare function tokenCreateMissingSecret(message: string): Error & { details: { transport: 'invalid-response' } }

export declare function tokenListOf(payload: unknown): unknown[] | null

export interface TokenCreatePlan {
  readonly name: string
  readonly userId?: string
  /** When the request was sent (ms). */
  readonly since?: number
  /** Wording: `issue` 签发 (default) or `create` 创建. */
  readonly action?: 'issue' | 'create'
  /** Ids of that user's tokens listed before the attempt (a namesake among them is not this one). */
  readonly knownIds?: readonly string[] | null
}

export declare function tokenCreateCheck(
  tokens: unknown,
  plan: TokenCreatePlan,
  locale?: string,
  now?: number,
): { issued: boolean; settled: boolean; ids: string[]; text: string }

export declare function receiptWriteCheck(
  applied: boolean,
  since?: number,
  locale?: string,
  now?: number,
): { applied?: boolean; message?: string }
