import type { Locale } from '../i18n/locale.mjs'

export const SPEND_METHOD: 'ai-spend'
export const SPEND_RANGES: ReadonlyArray<{ readonly value: string; readonly label: string }>
export const SPEND_WARN_RATIO: number

export interface SpendTotals {
  cost: number; tokens: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; images: number
  calls: number; estimatedCalls: number; unpricedCalls: number
}
export interface SpendModelRow extends SpendTotals { service: string; model: string }
export interface SpendUse { cost: number; tokens: number; maxCost?: number; maxTokens?: number }
export interface SpendCustomer extends SpendTotals { id: string; name: string; configured: boolean; current: SpendUse; models: SpendModelRow[] }
export interface SpendReport {
  enabled: true
  currency: string
  timeZone: string
  period: 'day' | 'month'
  currentPeriod: { from: string; to: string }
  current: SpendUse
  range: { from: string; to: string }
  total: SpendTotals
  customers: SpendCustomer[]
  unassigned: SpendTotals & { models: SpendModelRow[]; sources: Array<SpendTotals & { source: string }> }
}
export interface SpendRow extends SpendTotals { key: string; id: string; name: string; configured?: boolean; current: SpendUse | null; models: SpendModelRow[] }
export interface SpendLimitUse { kind: 'cost' | 'tokens'; used: number; limit: number; ratio: number; tone: 'primary' | 'warning' | 'danger' }

export function validateSpendReport(data: unknown, locale?: Locale): SpendReport | { enabled: false }
export function spendRangeInput(value: string, today: string): { from?: string; to?: string }
export function formatMoney(value: number, currency: string, locale?: Locale): string
export function spendLimitUse(current: SpendUse): SpendLimitUse | null
export function spendRows(report: SpendReport): SpendRow[]
export function spendCsv(report: SpendReport, locale?: Locale): string
