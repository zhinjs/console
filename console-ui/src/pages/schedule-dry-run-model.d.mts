import type { Locale } from '../i18n/locale.mjs'

export interface ScheduleDryRunResult {
  text: string
  tools: string[]
  unattendedApproval: string[]
  skipped: boolean
  reason?: string
  durationMs?: number
}

export type ScheduleDryRunParseResult =
  | { ok: true; result: ScheduleDryRunResult }
  | { ok: false; unsupported: boolean; error: string }

export function buildScheduleDryRunRequest(id: string): { type: 'schedule:run'; id: string; dryRun: true }

export function readScheduleDryRunResult(data: unknown, locale?: Locale): ScheduleDryRunParseResult

export function explainScheduleDryRunError(error: unknown, locale?: Locale): string
