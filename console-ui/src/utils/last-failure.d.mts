export interface LastFailure {
  readonly category: string | null
  readonly message: string
  readonly at: number | null
}
export function readLastFailure(row: unknown): LastFailure | null
export const FAILURE_CATEGORY_LABELS: Readonly<Record<string, string>>
export function lastFailureText(failure: LastFailure | null | undefined, locale?: 'zh-CN' | 'en'): string
