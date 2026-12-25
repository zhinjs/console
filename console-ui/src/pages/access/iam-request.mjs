import { IAM_RPC } from '@zhin.js/console'
import { parseRetryAfterSeconds } from '../../utils/retry-after.mjs'
/**
 * `iam.*` replies keep their Host error code (`last_owner`, `forbidden`, …), which the shared
 * transport drops, so the access pages read the RPC envelope themselves.
 */

export class IamRequestError extends Error {
  constructor(message, { status = 0, code = 'failed', hostMessage = '', retryAfter, requestOutcome } = {}) {
    super(message)
    this.name = 'IamRequestError'
    this.status = status
    this.code = code
    this.hostMessage = hostMessage
    // Seconds from the gateway's Retry-After (`database_busy`); read by `statusFromError`.
    if (typeof retryAfter === 'number' && retryAfter > 0) this.retryAfter = retryAfter
    // Whether an instance-backed write ran (`unknown`: it may have); read by `statusFromError`.
    if (requestOutcome === 'unknown' || requestOutcome === 'not-dispatched') this.details = { requestOutcome }
  }
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Whether a body is the Host's own success envelope; a proxy's HTML page (`json` null) is not. */
export function iamAnswered(json) {
  return isRecord(json) && (json.success === true || json.data !== undefined)
}

/**
 * A 2xx to a write that the Host did not answer: the write may or may not have run, so
 * `statusFromError` reads it as an unknown outcome (check first, never replay).
 */
export function iamUnanswered(message) {
  return Object.assign(new Error(message), { details: { transport: 'invalid-response' } })
}

/** The array every `iam.*` listing carries (zhinjs/zhin gateway `iam/rpc.ts`). */
const LIST_KEYS = Object.freeze({
  [IAM_RPC.USERS_LIST]: 'users', [IAM_RPC.ROLES_LIST]: 'roles', [IAM_RPC.TOKENS_LIST]: 'tokens', [IAM_RPC.AUDIT_LIST]: 'entries',
})

/** Whether a listing's data holds its list. Without it nothing was read, which is not an empty list. */
export function iamListReadable(type, data) {
  return isRecord(data) && Array.isArray(data[LIST_KEYS[type]])
}

const UNKNOWN_RPC = /unknown rpc type/iu
const IAM_UNAVAILABLE_CODES = new Set(['unavailable', 'iam_unavailable', 'database_unavailable'])

/** Error kind the pages branch on. */
export function iamErrorKind(error) {
  if (!(error instanceof IamRequestError)) return 'failed'
  if (error.code === 'unsupported') return 'unsupported'
  if (error.code === 'last_owner') return 'last_owner'
  if (error.status === 403 || error.code === 'forbidden') return 'forbidden'
  if (error.code === 'database_busy') return 'database_busy'
  if (IAM_UNAVAILABLE_CODES.has(error.code)) return 'unavailable'
  return 'failed'
}

/**
 * Turns one `/api/console/request` response into data or an `IamRequestError` with a
 * localized message. `json` may be null when the body was not JSON.
 */
export function readIamReply(status, json, t, retryAfterHeader) {
  const body = json && typeof json === 'object' ? json : {}
  if (status >= 200 && status < 300 && body.success !== false) return body.data
  const hostMessage = typeof body.error === 'string' ? body.error : ''
  const code = typeof body.code === 'string' ? body.code : ''
  if (UNKNOWN_RPC.test(hostMessage)) {
    throw new IamRequestError(t('当前 Host 不支持访问控制，请升级 Zhin。'), { status, code: 'unsupported', hostMessage })
  }
  if (code === 'last_owner') {
    throw new IamRequestError(t('不能移除最后一个所有者：系统里必须至少保留一个启用的全局所有者。'), { status, code, hostMessage })
  }
  if (status === 401) throw new IamRequestError(t('登录已失效，请重新登录。'), { status, code: code || 'unauthorized', hostMessage })
  if (status === 403 && !code) throw new IamRequestError(t('当前身份没有执行此操作的权限。'), { status, code: 'forbidden', hostMessage })
  const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader)
  const retryAfter = retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds : undefined
  if (code === 'database_busy') {
    throw new IamRequestError(retryAfter ? t('网关的数据库正忙，请在 {0} 秒后重试。', [retryAfter]) : t('网关的数据库正忙，请稍后重试。'), { status, code, hostMessage, retryAfter })
  }
  const message = hostMessage || t('请求失败（HTTP {0}）', [status])
  throw new IamRequestError(message, { status, code: code || 'failed', hostMessage, retryAfter, requestOutcome: body.requestOutcome })
}
