/** Host returns a successful empty introspection envelope plus a note when Agent is absent. */
export function summarizeOptional(logs: unknown, agents: unknown) {
  const stats = logs as { byLevel?: { error?: number; warn?: number }; recentErrors?: { count?: unknown } } | null
  // zhin#64 error-count-windows-differ: newer Hosts count the errors of the attention item's window
  // (24 hours) too; the home page's health follows that window, not the all-time count.
  const recent = stats?.recentErrors?.count
  const bindings = agents as { note?: string } | null
  return {
    errorLogs: stats?.byLevel ? stats.byLevel.error ?? 0 : null,
    warningLogs: stats?.byLevel ? stats.byLevel.warn ?? 0 : null,
    recentErrorLogs: typeof recent === 'number' && Number.isFinite(recent) ? Math.max(0, recent) : null,
    agentStatus: bindings === null ? 'unknown' as const
      : bindings.note?.includes('Agent runtime 未装配') ? 'unavailable' as const : 'available' as const,
  }
}
