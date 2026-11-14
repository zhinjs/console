/**
 * Why an account (Endpoint) is offline or an MCP service is not connected, when the Host says
 * (zhinjs/zhin#1250). Newer Hosts add `lastError: { category, message, at? }` (MCP may call it
 * `failure`); older MCP rows only carry an `error` string, and older Endpoint rows nothing. Absent
 * means "the Host did not say": callers keep their generic hint and never invent a reason.
 */
import { translate } from '../i18n/locale.mjs'

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' ? value.trim() : ''

function readOne(value) {
  if (typeof value === 'string') return text(value) ? { category: null, message: text(value), at: null } : null
  if (!isRecord(value)) return null
  const message = text(value.message) || text(value.detail)
  const category = text(value.category) || text(value.code) || null
  if (!message && !category) return null
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at
    : typeof value.at === 'string' && Number.isFinite(Date.parse(value.at)) ? Date.parse(value.at) : null
  return { category, message, at }
}

/**
 * `{ category, message, at }` of a row (`endpoint.list` / `endpoint.info` row, MCP introspection
 * item), or null. `lastError` first, then `failure`, then a plain `error` / `lastErrorMessage` string.
 */
export function readLastFailure(row) {
  if (!isRecord(row)) return null
  return readOne(row.lastError) ?? readOne(row.failure) ?? readOne(row.error) ?? readOne(row.lastErrorMessage)
}

/** Authored labels of the categories the Host reports (displayed through i18n). */
export const FAILURE_CATEGORY_LABELS = Object.freeze({
  auth: '凭据被拒绝',
  credentials: '凭据被拒绝',
  network: '网络错误',
  timeout: '连接超时',
  config: '配置不完整',
  configuration: '配置不完整',
  process_exit: '服务进程退出',
  sdk_missing: '缺少 MCP SDK',
  login: '需要登录',
  login_required: '需要登录',
  logged_out: '已退出登录',
  kicked: '被平台下线',
  banned: '被平台封禁',
  rate_limited: '被平台限流',
  platform: '平台错误',
})

/** One line: 「连接超时：connect ETIMEDOUT」, the message alone, or the category alone; '' when none. */
export function lastFailureText(failure, locale = 'zh-CN') {
  if (!failure) return ''
  const key = failure.category ? failure.category.toLowerCase().replace(/-/gu, '_') : ''
  const label = FAILURE_CATEGORY_LABELS[key] ? translate(locale, FAILURE_CATEGORY_LABELS[key]) : ''
  if (label && failure.message) return translate(locale, '{0}：{1}', [label, failure.message])
  return failure.message || label || (failure.category ?? '')
}
