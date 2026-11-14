/**
 * 首页「进程与资源」: which process each number comes from (zhinjs/zhin#1250).
 *
 * `/api/system/status` is answered by the Zhin instance (under `zhin start` the gateway forwards it),
 * so a flat reply describes the instance process. A Host may instead report both processes as
 * `{ gateway: {...}, instance: {...} }`, or name the process of a flat reply in `process` /
 * `source`. Each group is shown under its own label; numbers of two processes are never mixed as if
 * they were one.
 */

export const RESOURCE_SOURCES = Object.freeze(['instance', 'gateway'])
/** Authored labels (displayed through i18n). */
export const RESOURCE_SOURCE_LABELS = Object.freeze({ instance: '实例进程', gateway: '网关进程' })

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value)
const finite = value => typeof value === 'number' && Number.isFinite(value)

function readMemory(value) {
  if (!isRecord(value)) return null
  const memory = {}
  for (const key of ['rss', 'heapTotal', 'heapUsed', 'external']) if (finite(value[key]) && value[key] >= 0) memory[key] = value[key]
  return Object.keys(memory).length ? memory : null
}

function readGroup(source, value) {
  if (!isRecord(value)) return null
  const memory = readMemory(value.memory)
  if (!memory && !isRecord(value.cpu) && !finite(value.uptime)) return null
  return Object.freeze({
    source,
    ...value,
    memory: memory ?? {},
  })
}

/**
 * The process groups of a `/api/system/status` reply, instance first: one entry for a flat reply
 * (the instance unless it names another process), one per process for a grouped reply. Empty when
 * the reply holds nothing usable.
 */
export function readResourceGroups(status) {
  if (!isRecord(status)) return []
  const grouped = RESOURCE_SOURCES.map(source => readGroup(source, status[source])).filter(Boolean)
  if (grouped.length) return grouped
  const named = [status.process, status.source].find(value => RESOURCE_SOURCES.includes(value))
  const flat = readGroup(named ?? 'instance', status)
  return flat ? [flat] : []
}

/**
 * The group whose uptime / runtime the dashboard header shows: the instance when present (the bot
 * runs there), else the first group; null when there is none.
 */
export function primaryResourceGroup(groups) {
  return groups.find(group => group.source === 'instance') ?? groups[0] ?? null
}

/**
 * Heap reads like part of RSS, but V8 reserves heap that is not resident (or is swapped out), so
 * RSS can be lower than the heap total. `true` when that is the case, so the page can say so
 * instead of looking like a bug.
 */
export function rssBelowHeap(memory) {
  return finite(memory?.rss) && finite(memory?.heapTotal) && memory.rss < memory.heapTotal
}
