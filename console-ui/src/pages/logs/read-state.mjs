import { translate } from '../../i18n/locale.mjs'
import { httpRouteAccess } from '../../utils/http-permission.mjs'
import { outcomeUnknown, statusFromError } from '../../components/status-state-model.mjs'
export function logReadState({ readOnly, loaded, error, statsError, stats }) {
 return {
   logsKnown: loaded && !error,
   total: stats?.total ?? '—',
   canManage: !readOnly && loaded && stats !== null && !error && !statsError,
 }
}

/** Logs endpoints return HTTP 200 with a note when SystemLog is unavailable. */
export function logPayloadAvailability(payload, locale = 'zh-CN') {
 const note = typeof payload.note === 'string' ? payload.note.trim() : ''
 return { available: !note, message: note ? translate(locale, "日志数据源暂不可用：{0}", [note]) : null }
}

/** The requests 「清理」 and 「清空」 send. */
const LOG_MANAGE_ROUTES = Object.freeze([['DELETE', '/logs'], ['POST', '/logs/cleanup']])

/**
 * Whether the current identity may clean up or clear logs (`has` checks one permission): exactly when the
 * Host accepts DELETE /logs and POST /logs/cleanup per the protocol table (`ops.database.write` in 1.10),
 * not `ops.config.write` (#64 `logs-manage-permission-mismatch`). `missing` lists what it lacks.
 */
export function logManageAccess(has) {
  const results = LOG_MANAGE_ROUTES.map(([method, path]) => httpRouteAccess(method, path, has))
  return {
    allowed: results.every(result => result.allowed),
    missing: [...new Set(results.flatMap(result => result.missing ? [result.missing] : []))],
  }
}

/** Gateway / proxy timeouts: the request may have reached the Host. */
const GATEWAY_TIMEOUTS = new Set([408, 502, 504, 524])
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * A failed 「清空全部日志」 (`action: 'clear'`) or 「清理」 (`'cleanup'`) as the toast says it
 * (#64 `logs-clear-unknown-outcome`). `reply` is what came back: `{ networkError: true }` when the
 * request got no answer, else `{ status, body }` (`body` null when it was not JSON).
 * Returns `{ unknown, text, detail }`:
 * - `unknown`: the logs may have been cleared anyway (timeout / `requestOutcome: unknown`, a lost
 *   connection, a bare 502 / 504, an unreadable success reply). The page then re-reads the logs and
 *   says so; it never says 「失败」.
 * - otherwise `text` says why in the UI language and `detail` keeps the Host's own reason.
 */
export function logWriteFailure(reply, action, locale = 'zh-CN') {
  const clear = action === 'clear'
  const body = isRecord(reply?.body) ? reply.body : null
  const reason = body && typeof body.error === 'string' ? body.error.trim() : ''
  const code = body && typeof body.code === 'string' && body.code ? body.code : undefined
  const status = Number(reply?.status) || 0
  const error = reply?.networkError
    ? { message: reason || 'network error', details: { transport: 'network' } }
    : status >= 200 && status < 300 && !body
      ? { message: 'unreadable reply', details: { transport: 'invalid-response' } }
      : { message: reason, details: {
        httpStatus: status,
        ...(code ? { serverCode: code } : {}),
        ...(body && (body.requestOutcome === 'unknown' || body.requestOutcome === 'not-dispatched') ? { requestOutcome: body.requestOutcome } : {}),
      } }
  const reading = statusFromError(error)
  // A gateway / proxy timeout without a Host body (502, 504, 408, 524) may have reached the Host;
  // a reply that says it was not sent (requestOutcome / instance text) is left to statusFromError.
  const notSent = body?.requestOutcome === 'not-dispatched'
  const bareTimeout = GATEWAY_TIMEOUTS.has(status) && !code && !notSent && reading.kind !== 'instance-unavailable'
  if (outcomeUnknown(reading) || bareTimeout) {
    return { unknown: true, detail: reason || null, text: clear
      ? translate(locale, '结果未知：清空请求已发出，但没有收到可信的答复，日志可能已经清空。已重新读取日志，请核对后再决定是否重试。')
      : translate(locale, '结果未知：清理请求已发出，但没有收到可信的答复，日志可能已经清理。已重新读取日志，请核对后再决定是否重试。') }
  }
  const text = status === 401
    ? translate(locale, '登录已失效，请重新登录。')
    : reading.kind === 'forbidden'
    ? clear ? translate(locale, '当前身份没有清空日志的权限。') : translate(locale, '当前身份没有清理日志的权限。')
    : reading.kind === 'instance-unavailable'
      ? translate(locale, '实例暂时不可用，请求没有发出，可以稍后重试。')
      : reading.kind === 'database-busy'
        ? translate(locale, '数据库正忙，请稍后重试。')
        : clear
          ? translate(locale, '日志没有清空，请查看原因后重试。')
          : translate(locale, '日志没有清理，请查看原因后重试。')
  // A 2xx that declined without a reason has nothing more to show than the summary.
  return { unknown: false, text, detail: reason || (status >= 300 ? `HTTP ${status}` : null) }
}
