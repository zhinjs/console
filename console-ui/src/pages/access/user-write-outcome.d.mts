import type { IamBinding } from './access-model.mjs'

export declare const USER_WRITE_SETTLE_MS: number

export interface UserWritePlan {
  readonly action: 'create' | 'profile' | 'bindings' | 'password' | 'delete'
  readonly username: string
  /** Every write to an existing user carries its id. */
  readonly id?: string
  readonly displayName?: string
  readonly bindings?: readonly IamBinding[]
  /** `password`: the change time listed before the reset. */
  readonly passwordChangedAt?: number | null
  /** `create`: the username was already listed before it was sent. */
  readonly existed?: boolean
  /** When the request failed (ms, browser clock): the settle wait counts from then. */
  readonly since?: number
}

export declare function userWriteCheck(
  payload: unknown,
  plan: UserWritePlan,
  locale?: string,
  now?: number,
): { applied: boolean; settled: boolean; gone?: boolean; text: string }
