/**
 * Normalized view of an account's `lastError` or `startFailure` (`ConsoleEndpointSummary`).
 * Returns `null` when the account is online or has no recorded failure.
 */

export const ENDPOINT_ERROR_CATEGORY_LABELS = Object.freeze({
  auth: '凭据',
  config: '配置',
  network: '网络',
  timeout: '超时',
  process_exit: '进程',
  unknown: '异常',
})

/** Start-failure summaries the Host sends in English (`@zhin.js/adapter`), in the Console's source language. */
export const HOST_FAILURE_TEXT = Object.freeze({
  'The platform rejected the account credentials': '对方不接受填写的账号凭据',
  'The platform could not be reached': '连不上对方，请检查地址和端口，并确认对方程序正在运行',
  'The connection attempt timed out': '连接超时，对方没有响应',
  'The account configuration is incomplete or invalid': '账号配置不完整或有误',
  'The account process exited during start-up': '账号进程在启动时退出了',
  'The account failed to start': '账号启动失败',
})

/** `message` in the operator's language when it is one of the Host's own summaries, else as sent. */
export function localizeFailureMessage(message, t = (text) => text) {
  const [, summary = '', code = ''] = /^(.+) \(([^()\s]+)\)$/u.exec(message) ?? []
  return Object.hasOwn(HOST_FAILURE_TEXT, summary) ? `${t(HOST_FAILURE_TEXT[summary])} (${code})` : message
}

const KNOWN_CATEGORIES = new Set(Object.keys(ENDPOINT_ERROR_CATEGORY_LABELS))

function normalizeCategory(raw) {
  if (typeof raw !== 'string') return 'unknown'
  const key = raw.trim().toLowerCase()
  return KNOWN_CATEGORIES.has(key) ? key : 'unknown'
}

function inferCategoryFromCode(code) {
  const lower = code.toLowerCase()
  if (/auth|token|credential|unauthoriz|forbidden|401|403/.test(lower)) return 'auth'
  if (/config|missing|invalid|schema/.test(lower)) return 'config'
  if (/timeout|timed_out|etimedout/.test(lower)) return 'timeout'
  if (/net|conn|socket|dns|econn|enotfound|fetch/.test(lower)) return 'network'
  if (/exit|crash|signal|kill/.test(lower)) return 'process_exit'
  return 'unknown'
}

function validTimestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

export function readEndpointError(endpoint) {
  if (!endpoint || typeof endpoint !== 'object') return null
  if (endpoint.status === 'online' || endpoint.connected === true) return null

  const lastError = endpoint.lastError
  if (lastError && typeof lastError === 'object' && typeof lastError.message === 'string' && lastError.message.trim()) {
    const category = normalizeCategory(lastError.category)
    return {
      category,
      categoryLabel: ENDPOINT_ERROR_CATEGORY_LABELS[category],
      message: lastError.message.trim(),
      at: validTimestamp(lastError.at),
      source: 'lastError',
    }
  }

  const startFailure = endpoint.startFailure
  if (startFailure && typeof startFailure === 'object' && typeof startFailure.code === 'string' && startFailure.code.trim()) {
    const code = startFailure.code.trim()
    const category = inferCategoryFromCode(code)
    return {
      category,
      categoryLabel: ENDPOINT_ERROR_CATEGORY_LABELS[category],
      message: code,
      at: validTimestamp(startFailure.at),
      source: 'startFailure',
    }
  }

  return null
}
