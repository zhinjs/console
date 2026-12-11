import { translate } from '../i18n/locale.mjs'

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function isValidTimestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isValidMessageStats(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      typeof value.sent === 'number' &&
      Number.isFinite(value.sent) &&
      value.sent >= 0 &&
      typeof value.received === 'number' &&
      Number.isFinite(value.received) &&
      value.received >= 0,
  )
}

function sanitizeOptionalFields(endpoint) {
  let copy = null
  const drop = (key) => {
    if (!copy) copy = { ...endpoint }
    delete copy[key]
  }
  if (endpoint.nickname !== undefined && !isNonEmptyString(endpoint.nickname)) drop('nickname')
  if (endpoint.avatarUrl !== undefined && !isNonEmptyString(endpoint.avatarUrl)) drop('avatarUrl')
  if (endpoint.connectedAt !== undefined && !isValidTimestamp(endpoint.connectedAt)) drop('connectedAt')
  if (endpoint.messageStats !== undefined && !isValidMessageStats(endpoint.messageStats)) drop('messageStats')
  return copy ?? endpoint
}

export function readEndpointList(payload, locale = 'zh-CN') {
  if (!payload || !Array.isArray(payload.endpoints)) throw new Error(translate(locale, "渠道列表响应格式不正确。"))
  const normalized = []
  for (const endpoint of payload.endpoints) {
    if (!endpoint || typeof endpoint.name !== 'string' || !endpoint.name.trim() || typeof endpoint.adapter !== 'string' || !endpoint.adapter.trim() || typeof endpoint.connected !== 'boolean' || !['online', 'offline'].includes(endpoint.status)) throw new Error(translate(locale, "渠道信息响应格式不正确。"))
    for (const key of ['pendingRequestCount', 'pendingNoticeCount']) {
      if (endpoint[key] !== undefined && (!Number.isSafeInteger(endpoint[key]) || endpoint[key] < 0)) throw new Error(translate(locale, "渠道待办数量响应格式不正确。"))
    }
    normalized.push(sanitizeOptionalFields(endpoint))
  }
  return normalized
}
