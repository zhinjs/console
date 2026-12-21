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

function sameList(stored, sent) {
  const a = (Array.isArray(stored) ? stored : []).map(text).filter(Boolean).sort()
  const b = sent.map(text).filter(Boolean).sort()
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  return JSON.stringify(value ?? null)
}

/**
 * The delivery target, when the request sent one: the Host lists it normalized
 * (`context.target.scene.{ platform, endpointKey, sceneId }`). A request without `context` keeps the
 * stored target, so there is nothing to compare.
 */
function sameTarget(job, request) {
  const sent = request?.context?.target
  if (!sent || typeof sent !== 'object') return true
  const stored = job?.context?.target
  const scene = stored && typeof stored === 'object' ? (stored.scene ?? stored) : undefined
  if (!scene) return false
  if (text(sent.platform) && text(scene.platform) !== text(sent.platform)) return false
  if (text(sent.sceneId) && text(scene.sceneId) !== text(sent.sceneId)) return false
  const kind = text(sent.sceneType) || text(sent.scene?.kind)
  if (kind && text(scene.kind ?? scene.sceneType) && text(scene.kind ?? scene.sceneType) !== kind) return false
  const endpoint = text(sent.scene?.endpointKey) || text(sent.endpointId)
  return !(endpoint && text(scene.endpointKey) && text(scene.endpointKey) !== endpoint)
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
  if (Array.isArray(request?.tools) && !sameList(job.tools, request.tools)) return false
  if (request?.toolArgs !== undefined && stableJson(job.toolArgs) !== stableJson(request.toolArgs)) return false
  if (!sameTarget(job, request)) return false
  // Uncertain: the stored job matches as far as can be read, but a sent field cannot be read back.
  let uncertain = false
  const webhook = request?.webhook
  if (webhook && typeof webhook === 'object') {
    // A body left out is dropped by the engine; a stored one means the change did not land.
    if (typeof webhook.body === 'string' ? job.webhook?.body !== webhook.body : typeof job.webhook?.body === 'string' && job.webhook.body !== '') return false
    const headers = compareHeaders(job.webhook?.headers, webhook.headers)
    if (headers === false) return false
    if (headers === undefined) uncertain = true
  }
  const sentCron = text(request?.cronExpression)
  const storedCron = text(job.cronExpression)
  if (storedCron !== sentCron) {
    if (scheduleKindOf(request) === 'solar') return false
    // A calendar cron is rewritten by the Host: moved away from the old one = this write landed;
    // still the old one = cannot tell (a typed cron may normalize back to it).
    if (storedCron === text(before?.cronExpression)) uncertain = true
  }
  return uncertain ? undefined : true
}

/**
 * Webhook headers as sent vs as listed: the Host lists sensitive ones (Authorization, tokens…) as
 * `***`, so their values cannot be read back. `false` = certainly differs, `undefined` = a masked
 * value was sent, `true` = same.
 */
function compareHeaders(stored, sent) {
  const a = stored && typeof stored === 'object' ? stored : {}
  const b = sent && typeof sent === 'object' ? sent : {}
  const keys = Object.keys(b)
  if (Object.keys(a).length !== keys.length || keys.some(key => !(key in a))) return false
  let masked = false
  for (const key of keys) {
    if (a[key] === '***' && b[key] !== '***') masked = true
    else if (String(a[key]) !== String(b[key])) return false
  }
  return masked ? undefined : true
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
 * `lastExecutedAt` only once the run finished, and a scheduled run advances it too. So only a manual
 * execution record that was not there before (`knownRunIds`) proves it. Without a readable execution
 * list (or no list read before the request) nothing proves either way: the answer stays unknown.
 */
export function scheduleRunApplied({ id, knownRunIds, heartbeat }, { runs }) {
  if (!Array.isArray(runs) || !Array.isArray(knownRunIds)) return undefined
  const known = new Set(knownRunIds)
  if (runs.some(run => run?.jobId === id && run.source === 'manual' && !known.has(run.runId))) return true
  // An idle heartbeat (no tasks in HEARTBEAT.md) is skipped without a record: no record proves nothing.
  return heartbeat ? undefined : false
}
