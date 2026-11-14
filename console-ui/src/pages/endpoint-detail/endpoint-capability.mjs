/**
 * Endpoint list reads (`endpoint.friends` / `endpoint.groups` / `endpoint.channels`) that the
 * adapter does not offer are not read failures (zhinjs/zhin#1250). Newer Hosts answer them with an
 * empty list plus `status: 'unsupported'` (`ConsoleEndpointCapabilityUnsupported`); older Hosts
 * reject with `当前适配器（x）不支持频道列表`. Both mean 「这个平台没有这一组」: the group is hidden and
 * nothing is reported. Any other failure stays an error.
 */

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value)

/** A successful reply that says the adapter does not offer the read. */
export function isUnsupportedEndpointReply(reply) {
  return isRecord(reply) && reply.status === 'unsupported'
}

/**
 * Older Hosts' wording for a capability the adapter does not declare (Chinese, from
 * `console-rpc-extended/endpoint-rpc.ts`), plus English variants. Only explicit 「不支持」 phrasing
 * counts: a timeout, a permission refusal or `endpoint not found` is still an error.
 */
const UNSUPPORTED_TEXT = /(?:当前)?适配器(?:（[^）]*）|\([^)]*\))?\s*(?:暂)?不支持|暂不支持|does not support|not supported by (?:the|this) adapter/iu

/** A rejected read that means "not offered" (code `unsupported`, or the older Host's wording). */
export function isUnsupportedEndpointError(error) {
  if (!error) return false
  const details = isRecord(error.details) ? error.details : {}
  if (details.serverCode === 'unsupported' || details.dataStatus === 'unsupported' || error.code === 'unsupported' || error.unsupported === true) return true
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : ''
  return UNSUPPORTED_TEXT.test(message)
}

/** The error a list loader throws for an `unsupported` reply, so callers handle both shapes alike. */
export function unsupportedEndpointError(reply) {
  const message = isRecord(reply) && typeof reply.message === 'string' && reply.message ? reply.message : 'unsupported'
  return Object.assign(new Error(message), { code: 'unsupported', unsupported: true })
}

/**
 * Settles one list read: `{ status: 'ok', value }`, `{ status: 'unsupported' }` (hide the group, no
 * notice) or `{ status: 'error', error }`.
 */
export async function settleEndpointRead(read) {
  try {
    const value = await read()
    if (isUnsupportedEndpointReply(value)) return { status: 'unsupported' }
    return { status: 'ok', value }
  } catch (error) {
    return isUnsupportedEndpointError(error) ? { status: 'unsupported' } : { status: 'error', error }
  }
}

/**
 * Whether a conversation group is listed: a group the adapter does not offer is hidden unless it
 * still has entries (e.g. from the inbox history); otherwise the adapter's default decides.
 */
export function showConversationSection({ supportedByDefault, unsupported = false, entries = 0 }) {
  if (entries > 0) return true
  return supportedByDefault && !unsupported
}
