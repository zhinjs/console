/**
 * What the connected Host answers (zhinjs/zhin#1250). Newer Hosts publish
 * `GET {base}/console/capabilities` (any signed-in principal): the built-in RPC types they answer
 * and feature flags. The Console reads it once per connection and does not send an optional RPC
 * (such as `attention.list`) the Host does not list, so a Host without it no longer gets a refused
 * request every 30 seconds.
 *
 * Older Hosts have no capability read (it is refused or missing). Then an optional RPC is tried,
 * and once the Host answers `unknown_rpc` (or, from an older Host, 「未登记权限」 / Unknown RPC type)
 * the Console stops sending it for the rest of the session.
 *
 * A reply with `complete: false` (the gateway answered while the instance was not running) only
 * confirms what it lists; it is read again later.
 */

export const CAPABILITIES_PATH = '/console/capabilities'
export const UNKNOWN_RPC_CODE = 'unknown_rpc'
/** How soon an incomplete or failed read is repeated. */
export const CAPABILITIES_RETRY_MS = 60_000

const RPC_NAME = /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,127}$/u
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** The `data` of a capability reply → `{ rpc: Set, features: Set, complete }`, or null. */
export function parseHostCapabilities(raw) {
  if (!isRecord(raw) || typeof raw.version !== 'number' || raw.version < 1 || !Array.isArray(raw.rpc)) return null
  const names = list => Array.isArray(list) ? list.filter(entry => typeof entry === 'string' && RPC_NAME.test(entry)) : []
  return Object.freeze({
    rpc: new Set(names(raw.rpc)),
    features: new Set(names(raw.features)),
    complete: raw.complete !== false,
  })
}

/** The Host's error code of a failed request (`details.serverCode`, else `code`). */
function serverCodeOf(error) {
  if (!isRecord(error)) return undefined
  const details = isRecord(error.details) ? error.details : {}
  if (typeof details.serverCode === 'string' && details.serverCode) return details.serverCode
  return typeof error.serverCode === 'string' ? error.serverCode : undefined
}

/**
 * The Host does not have this RPC: `unknown_rpc` (current Hosts), or what older Hosts answered for
 * it — `unmapped` / 「未登记权限」 / Unknown RPC type.
 */
export function isUnknownRpcError(error) {
  const code = serverCodeOf(error) ?? (isRecord(error) && typeof error.code === 'string' ? error.code : undefined)
  if (code === UNKNOWN_RPC_CODE || code === 'unmapped') return true
  const text = error instanceof Error ? error.message : String(error ?? '')
  return /unknown rpc type|未登记权限|\bunmapped\b|RPC "[^"]*" 不存在/iu.test(text)
}

/**
 * One connection's capability state. `read()` resolves `{ status, data? }`:
 * `ok` with the reply `data`, `missing` when the Host has no capability read (401 is not that:
 * signed out), or `failed` for anything else (network, 5xx).
 */
export function createHostCapabilities({ read, now = Date.now, retryMs = CAPABILITIES_RETRY_MS }) {
  let known = null
  let legacy = false
  let nextReadAt = 0
  let pending = null
  const unsupported = new Set()

  async function load() {
    let result
    try { result = await read() } catch { result = { status: 'failed' } }
    if (result?.status === 'ok') {
      const parsed = parseHostCapabilities(result.data)
      if (parsed) {
        known = parsed
        legacy = false
        nextReadAt = parsed.complete ? Infinity : now() + retryMs
        return
      }
      legacy = true
      nextReadAt = Infinity
      return
    }
    if (result?.status === 'missing') {
      legacy = true
      nextReadAt = Infinity
      return
    }
    nextReadAt = now() + retryMs
  }

  return Object.freeze({
    /** Reads the capabilities when not known yet (at most once per `retryMs` while incomplete). */
    ensure() {
      if (pending) return pending
      if (now() < nextReadAt) return Promise.resolve()
      pending = load().finally(() => { pending = null })
      return pending
    },
    /**
     * `yes` / `no` / `unknown` for one built-in RPC type. `unknown`: an older Host without the
     * capability read, or one that has not answered completely — try it, then {@link markUnsupported}.
     */
    supports(type) {
      if (unsupported.has(type)) return 'no'
      if (known?.rpc.has(type)) return 'yes'
      if (known?.complete) return 'no'
      return 'unknown'
    },
    /** The Host answered that it does not have `type`: stop sending it for this session. */
    markUnsupported(type) {
      unsupported.add(type)
    },
    /** Whether the Host predates the capability read. */
    get legacy() { return legacy },
    get capabilities() { return known },
  })
}
