import { apiFetch, getApiBase, getToken } from './auth'
import { onInstanceRecovered } from './instance-availability.mjs'
import {
  CAPABILITIES_PATH,
  createHostCapabilities,
  type HostCapabilityRead,
  type HostCapabilityState,
} from './host-capabilities.mjs'

/**
 * The connected Host's capabilities (zhinjs/zhin#1250), one state per Host and credential: signing in
 * elsewhere, or as someone else, starts over. A recovered instance may have been upgraded, so it is
 * read again then too.
 */
let key = ''
let current: HostCapabilityState | null = null

async function readCapabilities(): Promise<HostCapabilityRead> {
  const response = await apiFetch(CAPABILITIES_PATH, { signal: AbortSignal.timeout(8_000) })
  if (response.ok) {
    const body = await response.json().catch(() => null) as { data?: unknown } | null
    return { status: 'ok', data: body?.data }
  }
  // An older Host refuses the route as unmapped (403) or does not route it (404 / 405).
  if (response.status === 403 || response.status === 404 || response.status === 405) return { status: 'missing' }
  return { status: 'failed' }
}

export function hostCapabilities(): HostCapabilityState {
  const next = `${getApiBase()}\n${getToken() ?? ''}`
  if (!current || next !== key) {
    key = next
    current = createHostCapabilities({ read: readCapabilities })
  }
  return current
}

onInstanceRecovered(() => { current = null })
