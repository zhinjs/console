/**
 * Read-only checks for the schedule page's writes (Console 重构规范 §8 ActionReceipt).
 *
 * When a write's outcome is unknown (timeout, disconnect, unreadable reply) the receipt only offers
 * 「核对当前状态」: these functions compare a fresh `schedule:list` (and, for 立即执行, the job's
 * execution records) with what was sent. They answer `true` (it is there), `false` (it certainly is
 * not) or `undefined` (cannot tell yet: the receipt stays 结果未知). They never write.
 */

const text = value => (typeof value === 'string' ? value.trim() : '')

/** What a job does, as `schedule:list` shows it and as a `schedule:add` / `schedule:update` request sends it. */
function actionOf(record) {
  const kind = text(record?.actionKind) || 'agent'
  if (kind === 'template') return { kind, value: text(record.template) }
  if (kind === 'tool') return { kind, value: text(record.tool) }
  if (kind === 'webhook') {
    const method = text(record.webhook?.method).toUpperCase()
    return { kind, value: text(record.webhook?.url), ...(method ? { method } : {}) }
  }
  return { kind, value: text(record?.prompt) }
}

function sameAction(job, request) {
  const stored = actionOf(job)
  const sent = actionOf(request)
  if (stored.kind !== sent.kind || stored.value !== sent.value) return false
  // A Host that does not list the method keeps what was sent; only a listed, different one disagrees.
  return !(stored.method && sent.method && stored.method !== sent.method)
}

const scheduleKindOf = record => text(record?.scheduleKind) || 'solar'

/**
 * `schedule:add`: a job that was not listed before (`knownIds`) and does what was sent, under the
 * label that was sent (the Host lists an unlabelled job under its id). The Host may rewrite a
 * calendar cron (`normalizeCronForCalendarKind`), so the expression is compared for solar jobs only.
 */
export function scheduleAddApplied(request, knownIds, jobs) {
  if (!Array.isArray(jobs)) return undefined
  const known = new Set(Array.isArray(knownIds) ? knownIds : [])
  const label = text(request?.label)
  const kind = scheduleKindOf(request)
  return jobs.some(job => job && !known.has(job.id)
    && sameAction(job, request)
    && scheduleKindOf(job) === kind
    && (kind !== 'solar' || text(job.cronExpression) === text(request?.cronExpression))
    && (label ? text(job.label) === label : !text(job.label) || job.label === job.id))
}

/**
 * `schedule:update`: the job now holds every field that was sent. `before` is the job as listed
 * when the edit was saved: for a calendar job (cron rewritten by the Host) a changed cron counts
 * when the stored one moved away from the old one.
 */
export function scheduleUpdateApplied(request, before, jobs) {
  if (!Array.isArray(jobs)) return undefined
  const id = text(request?.id)
  const job = jobs.find(item => item?.id === id)
  if (!job) return false
  if (!sameAction(job, request)) return false
  if (scheduleKindOf(job) !== scheduleKindOf(request)) return false
  if ('label' in (request ?? {})) {
    const label = text(request.label)
    if (label ? text(job.label) !== label : text(job.label) && job.label !== job.id) return false
  }
  if (text(request?.agent) && text(job.agent) !== text(request.agent)) return false
  const sentCron = text(request?.cronExpression)
  const storedCron = text(job.cronExpression)
  if (storedCron !== sentCron) {
    if (scheduleKindOf(request) === 'solar') return false
    const oldCron = text(before?.cronExpression)
    if (sentCron === oldCron || storedCron === oldCron) return false
  }
  return true
}

/** `schedule:remove`: the job is no longer listed. */
export function scheduleRemoveApplied(id, jobs) {
  if (!Array.isArray(jobs)) return undefined
  return !jobs.some(job => job?.id === id)
}

/** `schedule:pause` / `schedule:resume`: the job is listed with the state that was asked for. */
export function scheduleToggleApplied(id, enabled, jobs) {
  if (!Array.isArray(jobs)) return undefined
  const job = jobs.find(item => item?.id === id)
  if (!job) return false
  return (job.enabled !== false) === enabled
}

/**
 * `schedule:run`: the engine queues the run when it accepts the request, but records
 * `lastExecutedAt` only once the run finished. So a manual execution record that was not there
 * before (`knownRunIds`) proves it; a newer `lastExecutedAt` proves it too. Without a readable
 * execution list nothing proves it did not run: the answer stays unknown.
 */
export function scheduleRunApplied({ id, knownRunIds, lastExecutedAt }, { jobs, runs }) {
  const job = Array.isArray(jobs) ? jobs.find(item => item?.id === id) : undefined
  if (job && typeof job.lastExecutedAt === 'number' && (typeof lastExecutedAt !== 'number' || job.lastExecutedAt > lastExecutedAt)) return true
  if (!Array.isArray(runs) || !Array.isArray(knownRunIds)) return undefined
  const known = new Set(knownRunIds)
  if (runs.some(run => run?.jobId === id && run.source === 'manual' && !known.has(run.runId))) return true
  return false
}
