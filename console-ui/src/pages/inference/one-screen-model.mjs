import { translate } from '../../i18n/locale.mjs'
import { profileAvailability, profileSelectorLabel, profileSelectorLabels } from './model.mjs'

export { profileSelectorLabel, profileSelectorLabels }

export const FOLLOW_CHAT_VALUE = '__follow_chat__'
export const UNSET_VALUE = '__unset__'

/**
 * Summarize which user-facing slots in 「更多用途」 are currently customized.
 * Intentionally excludes the 5 internal auxiliary deciders (`skills` / `tools` / `memory` / `agents` / `approval`),
 * which live exclusively in 「高级管理」.
 */
export function summarizeMorePurposes(purposes, judgePolicy, agents = []) {
  const defaults = purposes?.defaults ?? {}
  const summaryCustomized = Boolean(defaults.summary)
  const perceptionCustomized = Boolean(defaults.perception?.profile)
  const imageCustomized = Boolean(defaults.image)
  const fallbacksCustomized = Array.isArray(defaults.chatFallbacks) && defaults.chatFallbacks.length > 0
  const ambientProfile = judgePolicy?.profile || defaults.ambient || ''
  const ambientCustomized = Boolean(ambientProfile)
  const agentOverrides = purposes?.agents && typeof purposes.agents === 'object' ? purposes.agents : {}
  const showAgents = agents.length > 1 || Object.keys(agentOverrides).length > 0
  const customizedAgents = showAgents
    ? Object.values(agentOverrides).filter((value) => typeof value === 'string' && value.length > 0).length
    : 0

  const customizedCount =
    (summaryCustomized ? 1 : 0) +
    (perceptionCustomized ? 1 : 0) +
    (imageCustomized ? 1 : 0) +
    (fallbacksCustomized ? 1 : 0) +
    (ambientCustomized ? 1 : 0) +
    customizedAgents

  return {
    summaryCustomized,
    perceptionCustomized,
    imageCustomized,
    fallbacksCustomized,
    ambientCustomized,
    ambientProfile,
    showAgents,
    customizedAgents,
    customizedCount,
  }
}

/**
 * Concise status dot summary for a model card in 「我的模型」:
 * `'ready'` (可用), `'needs-login'` (需登录), `'unavailable'` (冷却中), `'error'` (异常).
 */
export function modelCardStatus(view, accountId, profileId, locale = 'zh-CN') {
  const account = view?.accounts?.[accountId]
  const status = view?.statuses?.[accountId]
  const unavailable = profileAvailability(view, profileId)
  if (unavailable) {
    return { tone: 'unavailable', label: translate(locale, '暂不可用'), needsLogin: false }
  }
  const state = status?.status ?? 'unknown'
  const isOAuth = account?.authentication?.method === 'oauth'
  if (state === 'ready' || state === 'connected' || state === 'active') {
    if (status?.lastCall && status.lastCall.outcome !== 'ok') {
      if (status.lastCall.outcome === 'auth') {
        return {
          tone: 'needs-login',
          label: isOAuth ? translate(locale, '需重新登录') : translate(locale, '密钥失效'),
          needsLogin: true,
        }
      }
      return { tone: 'error', label: translate(locale, '最近调用失败'), needsLogin: false }
    }
    return { tone: 'ready', label: translate(locale, '可用'), needsLogin: false }
  }
  if (state === 'disconnected' || state === 'unauthenticated' || state === 'expired' || state === 'pending') {
    return {
      tone: 'needs-login',
      label: isOAuth ? translate(locale, '需登录') : translate(locale, '需配置密钥'),
      needsLogin: true,
    }
  }
  if (status?.environment === 'missing') {
    return { tone: 'needs-login', label: translate(locale, '缺少环境变量'), needsLogin: true }
  }
  if (status?.failure) {
    return { tone: 'error', label: translate(locale, '连接异常'), needsLogin: false }
  }
  return { tone: 'ready', label: translate(locale, '可用'), needsLogin: false }
}
