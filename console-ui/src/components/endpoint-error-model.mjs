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
