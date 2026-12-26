/**
 * The overview page's soft-card lists (the Main design): 聊天账号 rows with one status word each,
 * and 最近会话 — the latest message of each conversation, newest first. Pure functions.
 *
 * Status words follow the design's glossary (账号：在线 / 连接中 / 待登录 / 离线); colors are the
 * library's status tones (StatusDot), not category colors.
 */

import { waitingLogin } from './scope/scope-overview-model.mjs'

/**
 * StatusDot tone of an account row: 在线 ok, 待登录 warn, 连接中 progress, 离线 neutral. 「待登录」 is
 * the object pages' own test (`waitingLogin`: `pendingLogin`, an unfinished `loginStep` or a
 * LoginAssist task in `tasks`), and a connected account reads 在线 as it does there (`accountStatus`).
 */
export function endpointStatusTone(endpoint, tasks = []) {
  if (!endpoint) return 'neutral'
  if (endpoint.connected === true) return 'ok'
  if (waitingLogin(endpoint, tasks)) return 'warn'
  if (endpoint.status === 'online') return 'ok'
  if (endpoint.transportState === 'connecting' || endpoint.transportState === 'reconnecting') return 'progress'
  return 'neutral'
}

/** The one status word of an account row (`t` translates the Chinese source). */
export function endpointStatusLabel(endpoint, t = (text) => text, tasks = []) {
  const tone = endpointStatusTone(endpoint, tasks)
  return tone === 'warn' ? t('待登录') : tone === 'ok' ? t('在线') : tone === 'progress' ? t('连接中') : t('离线')
}

/** The latest record of each conversation, newest first, at most `limit`. */
export function latestConversations(records, limit = 4) {
  const seen = new Map()
  for (const record of records ?? []) {
    if (!record) continue
    const key = record.conversationKey || `${record.adapter}/${record.endpoint}/${record.kind}/${record.channelId}`
    const previous = seen.get(key)
    if (!previous || record.timestamp >= previous.timestamp) seen.set(key, record)
  }
  return [...seen.values()].sort((a, b) => b.timestamp - a.timestamp).slice(0, Math.max(0, limit))
}

/**
 * The line 最近运行动态 shows instead of rows, or null when there are rows. `recentLogs` is null when
 * the list was not read (the Host or the log list failed or timed out): that reads 暂时读不到, never
 * 暂无 — only a list that was read and came back empty is an empty state. The log statistics' own
 * read error, when there is one, explains either case better and wins.
 */
export function recentActivityNotice(recentLogs, logReadError = null, t = (text) => text) {
  if (Array.isArray(recentLogs) && recentLogs.length > 0) return null
  if (logReadError) return logReadError
  return recentLogs == null ? t('暂时读不到运行动态') : t('暂无近期运行记录')
}

function normalizeRecentLogLevel(level) {
  const normalized = String(level ?? '').trim().toLowerCase()
  if (normalized === 'warning') return 'warn'
  if (normalized === 'fatal') return 'error'
  return normalized
}

/** Whether a recent log entry is a warning or error (shown when 「仅错误」 is active). */
export function isRecentLogErrorOrWarn(entry) {
  const level = normalizeRecentLogLevel(entry?.level)
  return level === 'warn' || level === 'error'
}

/** Filters recent logs to warn/error entries when `errorsOnly` is enabled. */
export function filterRecentLogs(entries, errorsOnly) {
  if (!Array.isArray(entries) || !errorsOnly) return entries
  return entries.filter(isRecentLogErrorOrWarn)
}

/** Builds a `/logs` deep link pre-filtered by source (and warn/error level when applicable). */
export function recentLogHref(entry) {
  const params = new URLSearchParams()
  const source = typeof entry?.source === 'string' ? entry.source.trim() : ''
  if (source) params.set('source', source)
  const level = normalizeRecentLogLevel(entry?.level)
  if (level === 'warn' || level === 'error') params.set('level', level)
  const query = params.toString()
  return query ? `/logs?${query}` : '/logs'
}
