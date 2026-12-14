import { featureDisabledState, featureUnavailableState } from '../utils/feature-disabled.mjs'

const AGENT_NOT_INSTALLED_REASONS = new Set([
  'agent-not-installed',
  'agent-disabled',
  'agent-unavailable',
])

/**
 * Classify a probe of `/api/agent/inference/owners` into `'installed'` or `'not-installed'`.
 * Only explicit 404 / `not-installed` / disabled-agent / agent-unavailable responses hide the AI
 * rail; auth failures (401/403), server errors (500), and network errors keep the normal AI Hub
 * so their real error state is shown instead of falsely claiming Agent is uninstalled.
 */
export function classifyAgentAvailability(reply, locale = 'zh-CN') {
  if (!reply || typeof reply !== 'object') return 'installed'
  const status = typeof reply.status === 'number' ? reply.status : undefined
  const body = reply.body && typeof reply.body === 'object' ? reply.body : undefined
  if (status === 404) return 'not-installed'
  if (body && body.code === 'not-installed') return 'not-installed'
  const disabled = body ? (featureDisabledState(body.data, locale) ?? featureDisabledState(body, locale)) : null
  if (disabled && AGENT_NOT_INSTALLED_REASONS.has(disabled.reason)) return 'not-installed'
  const unavailable = featureUnavailableState({ status, body }, locale)
  if (unavailable && AGENT_NOT_INSTALLED_REASONS.has(unavailable.reason)) return 'not-installed'
  return 'installed'
}

/** Probe `/api/agent/inference/owners` to detect whether `@zhin.js/agent` is installed on this Host. */
export async function probeAgentAvailability(fetchFn, signal, locale = 'zh-CN') {
  let response
  let body
  try {
    response = await fetchFn('/api/agent/inference/owners', { cache: 'no-store', signal })
    try {
      body = await response.json()
    } catch {
      body = undefined
    }
  } catch {
    return 'installed'
  }
  return classifyAgentAvailability({ status: response.status, body }, locale)
}
