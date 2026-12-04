export declare const ROLE_WRITE_SETTLE_MS: number

export declare function roleWriteUnknown(error: unknown): boolean

export interface RoleWritePlan {
  readonly action: 'create' | 'update' | 'delete'
  readonly name: string
  readonly id?: string
  readonly description?: string
  readonly permissions?: readonly string[]
  /** When the request failed (ms, browser clock): the settle wait counts from then. */
  readonly since?: number
}

export declare function roleWriteCheck(
  payload: unknown,
  plan: RoleWritePlan,
  locale?: string,
  now?: number,
): { applied: boolean; settled: boolean; gone?: boolean; text: string }
