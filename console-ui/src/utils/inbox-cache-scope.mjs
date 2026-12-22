/** Only the currently authenticated UI connection owns this opaque session namespace. */
export function createInboxCacheAuthority(readConnection, newId = () => crypto.randomUUID()) {
  let host, credential, scope
  return {
    current() {
      const connection = readConnection()
      const nextHost = connection?.host?.trim().replace(/\/$/u, '')
      const nextCredential = connection?.credential?.trim()
      if (!nextHost || !nextCredential) { host = credential = scope = undefined; return undefined }
      if (host !== nextHost || credential !== nextCredential) {
        host = nextHost; credential = nextCredential; scope = newId()
      }
      return scope
    },
    active(expected) { return Boolean(expected) && this.current() === expected },
  }
}
/** Rows a read can return per connection, account and kind; nothing older is ever shown. */
export const INBOX_CACHE_ROWS = 500
/**
 * Rows of an earlier page load cannot be read again (the scope is new). Another open tab may still read its
 * own, and which scopes are open is unknown here, so rows of other scopes are kept this long.
 */
export const INBOX_CACHE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

/** Key range holding the rows `putInboxCache` wrote for one account and kind. */
export function inboxCacheKeyRange(adapter, endpointId, kind) {
  const prefix = `${adapter}:${endpointId}:${kind}:`
  return [prefix, `${prefix}\uffff`]
}

/** Ids past the newest 500 of their group, or older than three days and not of this tab's `scope`. */
export function staleInboxKeys(entries, now, scope) {
  const groups = new Map()
  for (const entry of entries) {
    const key = JSON.stringify([entry.scope ?? null, entry.adapter, entry.endpoint_id ?? null, entry.kind])
    const group = groups.get(key)
    if (group) group.push(entry)
    else groups.set(key, [entry])
  }
  return [...groups.values()].flatMap(group => group.sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((entry, index) => index >= INBOX_CACHE_ROWS
      || !(scope && entry.scope === scope) && !(now - entry.updatedAt <= INBOX_CACHE_MAX_AGE_MS))
    .map(entry => entry.id))
}
export function selectInboxCache(records, scope, adapter, endpointId, kind) {
  if (!scope) return []
  return records.filter(record => record.scope === scope && record.adapter === adapter && record.endpoint_id === endpointId && record.kind === kind)
    .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, INBOX_CACHE_ROWS)
}
