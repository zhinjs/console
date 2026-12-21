export interface ScheduleListedJob {
  id: string
  label?: string
  cronExpression?: string
  scheduleKind?: string
  actionKind?: string
  prompt?: string
  template?: string
  tool?: string
  webhook?: { url?: string; method?: string; body?: string; headers?: Record<string, unknown> }
  agent?: string
  tools?: readonly string[]
  toolArgs?: unknown
  context?: { target?: unknown }
  enabled?: boolean
  lastExecutedAt?: number
}

export function scheduleAddApplied(request: Record<string, unknown>, knownIds: readonly string[] | null | undefined, jobs: readonly ScheduleListedJob[] | null | undefined): boolean | undefined
export function scheduleUpdateApplied(request: Record<string, unknown>, before: { cronExpression?: string } | null | undefined, jobs: readonly ScheduleListedJob[] | null | undefined): boolean | undefined
export function scheduleRemoveApplied(id: string, jobs: readonly ScheduleListedJob[] | null | undefined): boolean | undefined
export function scheduleToggleApplied(id: string, enabled: boolean, jobs: readonly ScheduleListedJob[] | null | undefined): boolean | undefined
export function scheduleRunApplied(
  sent: { id: string; knownRunIds?: readonly string[] | null; heartbeat?: boolean },
  current: { runs?: readonly { runId: string; jobId: string; source: string }[] | null },
): boolean | undefined
