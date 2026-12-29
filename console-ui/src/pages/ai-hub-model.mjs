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

/**
 * Probe `/api/agent/inference/owners` to detect whether `@zhin.js/agent` is installed on this Host.
 * With `requireAnswer` only the agent's own answer counts: after an install that did not succeed, a
 * stopped instance, a refusal or a lost connection proves nothing. `onOwners` receives the owners a
 * successful answer listed, so the page need not read them again.
 */
export async function probeAgentAvailability(fetchFn, signal, locale = 'zh-CN', { requireAnswer = false, onOwners } = {}) {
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
    return requireAnswer ? 'not-installed' : 'installed'
  }
  if (requireAnswer && !response.ok) return 'not-installed'
  const availability = classifyAgentAvailability({ status: response.status, body }, locale)
  if (availability === 'installed' && response.ok && body?.success === true && Array.isArray(body.data)) onOwners?.(body.data)
  return availability
}

const LEGACY_INFERENCE_TABS = new Set(['profiles', 'accounts', 'services', 'purposes', 'sessions'])

/**
 * Resolve the active AI Center view from URL search params while preserving deep links.
 * Normal users see strictly 2 top tabs (`config` | `usage`); advanced / developer / legacy
 * deep links route cleanly without 404s.
 */
export function resolveAiHubView(params) {
  const section = params.get('section')
  const tab = params.get('tab')
  const view = params.get('view')

  if (section === 'usage' || tab === 'usage' || (tab === 'status' && view === 'usage')) return 'usage'
  if (section === 'replay' || (tab === 'status' && view === 'replay')) return 'replay'
  if (section === 'workrooms' || (tab === 'status' && view === 'workrooms')) return 'workrooms'
  if (section === 'advanced') return 'advanced'
  if (section === 'personal' || view === 'personal') return 'personal'
  if (section === 'skills' || tab === 'skills') return 'skills'
  if (section === 'workbench' || tab === 'status') return 'workbench'
  if (section === 'ambient' || tab === 'ambient') return 'config'
  if (section === 'config' || section === 'policy') {
    if ((tab && LEGACY_INFERENCE_TABS.has(tab)) || params.get('account') || params.get('purpose')) {
      return 'advanced'
    }
    return 'config'
  }
  if ((tab && LEGACY_INFERENCE_TABS.has(tab)) || params.get('account') || params.get('purpose')) {
    return 'advanced'
  }
  return 'config'
}

/**
 * Build URL search params for switching AI Center views.
 * Default `config` keeps the clean path; leaving `advanced` clears inference sub-params.
 */
export function aiHubViewParams(current, nextView, extra = {}) {
  const next = new URLSearchParams(current)
  next.delete('view')
  if (nextView === 'config') {
    next.delete('section')
    next.delete('tab')
    next.delete('account')
    next.delete('purpose')
    return next
  }
  if (nextView === 'advanced') {
    next.set('section', 'advanced')
    if (extra.tab) next.set('tab', extra.tab)
    else next.delete('tab')
    if (extra.account) next.set('account', extra.account)
    else next.delete('account')
    if (extra.purpose) next.set('purpose', extra.purpose)
    else next.delete('purpose')
    return next
  }
  next.set('section', nextView)
  next.delete('tab')
  next.delete('account')
  next.delete('purpose')
  return next
}
