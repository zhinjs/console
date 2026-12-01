export declare const ROLE_WRITE_SETTLE_MS: number

export declare function roleWriteUnknown(error: unknown): boolean

export interface RoleWritePlan {
  readonly action: 'create' | 'update' | 'delete'
  readonly name: string
  readonly id?: string
  readonly description?: string
  readonly permissions?: readonly string[]
  /** When the request was sent (ms, browser clock). */
  readonly since?: number
}

export declare function roleWriteCheck(
  payload: unknown,
  plan: RoleWritePlan,
  locale?: string,
  now?: number,
): { applied: boolean; settled: boolean; text: string }
