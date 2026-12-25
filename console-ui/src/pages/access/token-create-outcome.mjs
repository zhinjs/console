import { translate } from '../../i18n/locale.mjs'
import { outcomeUnknown, serverCodeOf, statusFromError } from '../../components/status-state-model.mjs'

/**
 * Issuing an API token whose outcome is unknown (#64 `token-create-unknown-outcome`): the Host may
 * have created the token, and its secret is shown only once. Re-issuing would leave a live token
 * nobody has; so the dialog locks 「签发」 and offers only 「核对」 (a read of the token list).
 */

/**
 * After a timeout the instance may still be writing the token: a 「核对」 sooner than this after the
 * attempt that finds nothing does not unlock yet.
 */
export const TOKEN_CREATE_SETTLE_MS = 30 * 1000

/**
 * A failed `/auth/tokens` call (an `AuthFailure`: `{ status, code, message, requestOutcome? }`) as an
 * error `statusFromError` reads. `unreachable` means fetch rejected, which includes a request that
 * was sent and then timed out, so it counts as a lost connection (outcome unknown).
 */
export function authFailureAsError(failure) {
  const message = typeof failure?.message === 'string' && failure.message ? failure.message : String(failure?.code ?? 'failed')
  if (!failure || failure.code === 'unreachable' || failure.status === 0) {
    return { message, details: { transport: 'network' } }
  }
  if (failure.code === 'invalid_reply') return { message, details: { transport: 'invalid-response' } }
  return {
    message,
    details: {
      serverCode: failure.code,
      httpStatus: failure.status,
      ...(failure.requestOutcome === 'unknown' || failure.requestOutcome === 'not-dispatched' ? { requestOutcome: failure.requestOutcome } : {}),
    },
  }
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * A bare 502 / 504 from a proxy in front of the gateway (no Host code): the request may have reached
 * the instance, so the outcome is unknown too.
 */
function gatewayTimeout(error) {
  if (!isRecord(error)) return false
  const details = isRecord(error.details) ? error.details : {}
  const status = Number(details.httpStatus ?? error.status)
  const code = serverCodeOf(error)
  return (status === 502 || status === 504) && (!code || code === 'failed')
}

/** Whether a failed token creation may have issued the token anyway (then 「签发」 must not be replayed). */
export function tokenCreateUnknown(error) {
  return outcomeUnknown(statusFromError(error)) || gatewayTimeout(error)
}

/**
 * 「核对」 of a receipt write (disable, revoke) as `{ applied, message? }`. Not applied sooner than
 * `TOKEN_CREATE_SETTLE_MS` after the outcome became unknown decides nothing: the Host may still be
 * applying it, and 「未执行」 would unlock a write that then lands.
 */
export function receiptWriteCheck(applied, since, locale = 'zh-CN', now = Date.now()) {
  const wait = applied || !Number.isFinite(since) ? 0 : Math.ceil((since + TOKEN_CREATE_SETTLE_MS - now) / 1000)
  if (wait <= 0) return { applied }
  return { message: translate(locale, '核对结果：暂时还没有看到这次修改，但 Host 可能仍在处理。请 {0} 秒后再核对。', [wait]) }
}

/** The token array of a list reply (`{ tokens: [...] }`), or `null` when the reply has none. */
export function tokenListOf(payload) {
  if (Array.isArray(payload)) return payload
  return isRecord(payload) && Array.isArray(payload.tokens) ? payload.tokens : null
}

/** A reply to a create that succeeded but carried no token (lost or unreadable body): it may have been issued. */
export function tokenCreateMissingSecret(message) {
  return Object.assign(new Error(message), { details: { transport: 'invalid-response' } })
}

/**
 * 「核对」 after an unknown outcome, from a fresh token list. `plan` is
 * `{ name, userId?, since, action?, knownIds? }` (`since`: when the request was sent, by the browser's
 * clock; `action`: `issue` 签发 or `create` 创建, for the wording; `knownIds`: the ids of that user's
 * tokens listed before the attempt, when the page had them).
 * A token with that name (for that user) that was not listed before means the token was probably
 * issued: its secret is lost, so the user should revoke it and issue a new one (`issued: true`).
 * Without `knownIds` any token of that name counts (the Host's `createdAt` is not compared with the
 * browser's clock, which may be off). None found means nothing was issued, but only once `TOKEN_CREATE_SETTLE_MS` have
 * passed since the attempt (`settled`); sooner, the instance may still be writing it. The caller
 * unlocks only on `settled && !issued`. A reply without a list decides nothing: it throws.
 */
export function tokenCreateCheck(tokens, plan, locale = 'zh-CN', now = Date.now()) {
  if (!Array.isArray(tokens)) throw new TypeError('The token list is not readable')
  const create = plan?.action === 'create'
  const attempted = Number.isFinite(plan?.since) ? plan.since : -Infinity
  const known = new Set(Array.isArray(plan?.knownIds) ? plan.knownIds : [])
  const found = tokens.filter(token => isRecord(token) && token.name === plan.name
    && (!plan.userId || token.userId === plan.userId)
    && !known.has(token.id))
  if (found.length) {
    return {
      issued: true, settled: true, ids: found.map(token => token.id),
      text: create
        ? translate(locale, '核对结果：已有名为「{0}」的令牌，刚才的创建可能已经生效。令牌只显示一次，无法再次查看；请在列表里吊销它，再重新创建。', [plan.name])
        : translate(locale, '核对结果：已有名为「{0}」的令牌，刚才的签发可能已经生效。令牌只显示一次，无法再次查看；请在列表里吊销它，再重新签发。', [plan.name]),
    }
  }
  const wait = Math.ceil((attempted + TOKEN_CREATE_SETTLE_MS - now) / 1000)
  if (wait > 0) {
    return { issued: false, settled: false, ids: [], text: translate(locale, '核对结果：暂未找到名为「{0}」的令牌，但实例可能仍在处理。请 {1} 秒后再核对。', [plan.name, wait]) }
  }
  return {
    issued: false, settled: true, ids: [],
    text: create
      ? translate(locale, '核对结果：没有找到名为「{0}」的新令牌，创建没有生效，可以重新创建。', [plan.name])
      : translate(locale, '核对结果：没有找到名为「{0}」的新令牌，签发没有生效，可以重新签发。', [plan.name]),
  }
}
