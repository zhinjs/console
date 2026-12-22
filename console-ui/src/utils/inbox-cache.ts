import { getApiBase, getToken } from './auth'
import { createInboxCacheAuthority, inboxCacheKeyRange, selectInboxCache, staleInboxKeys, type InboxCacheEntry } from './inbox-cache-scope.mjs'

/**
 * SDK-shared IndexedDB, but this UI reads only its current authenticated connection scope.
 * The opaque random scope persists with records; no credential/hash is written or returned.
 * A page reload creates a fresh identity, so prior-session and unscoped SDK rows are not hydrated.
 */
const authority = createInboxCacheAuthority(() => {
  try { return { host: getApiBase(), credential: getToken() ?? undefined } }
  catch { return undefined }
})
export function getInboxCacheScope(): string | undefined { return authority.current() }
export function isInboxCacheScopeActive(scope?: string): boolean { return authority.active(scope) }

const DB_NAME = 'zhin-console'
const DB_VERSION = 2
const STORE_INBOX = 'inbox'
const STORE_PENDING = 'pending'

export type InboxKind = 'message' | 'request' | 'notice'

export interface InboxCacheRecord {
  id: string
  adapter: string
  scope?: string
  endpoint_id?: string
  kind: InboxKind
  payload: Record<string, unknown>
  updatedAt: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_INBOX)) {
        db.createObjectStore(STORE_INBOX, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORE_PENDING)) {
        db.createObjectStore(STORE_PENDING, { keyPath: 'id' })
      }
    }
  })
}

export async function listInboxCache(
  adapter: string,
  endpointId: string,
  kind: InboxKind,
): Promise<InboxCacheRecord[]> {
  const scope = authority.current()
  if (!scope || typeof indexedDB === 'undefined') return []
  try {
    const db = await openDb()
    const all = await new Promise<InboxCacheRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, 'readonly')
      // Only this account's rows: the store also holds every event the SDK records for every account.
      const req = tx.objectStore(STORE_INBOX).getAll(IDBKeyRange.bound(...inboxCacheKeyRange(adapter, endpointId, kind)))
      req.onsuccess = () => resolve((req.result as InboxCacheRecord[]) ?? [])
      req.onerror = () => reject(req.error)
    })
    db.close()
    return authority.active(scope) ? selectInboxCache(all, scope, adapter, endpointId, kind) : []
  } catch {
    return []
  }
}

export async function putInboxCache(
  adapter: string,
  endpointId: string,
  kind: InboxKind,
  payload: Record<string, unknown>,
): Promise<void> {
  const scope = authority.current()
  if (!scope || typeof indexedDB === 'undefined') return
  try {
    const id = `${adapter}:${endpointId}:${kind}:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const record: InboxCacheRecord = {
      id,
      scope,
      adapter,
      endpoint_id: endpointId,
      kind,
      payload,
      updatedAt: Date.now(),
    }
    const db = await openDb()
    if (!authority.active(scope)) { db.close(); return }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, 'readwrite')
      tx.objectStore(STORE_INBOX).put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // 缓存失败不影响主流程
  }
}

const PRUNE_DELAY_MS = 30_000
const PRUNE_INTERVAL_MS = 60 * 60 * 1000
const DELETE_BATCH = 500

/**
 * Deletes the rows this tab cannot read any more (`staleInboxKeys`). Both this UI and the SDK add a row per event and
 * neither removes any, so the store grew for as long as the browser profile existed.
 */
export async function pruneInboxCache(now = Date.now()): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0
  try {
    const db = await openDb()
    try {
      // One record at a time, so a large store is not loaded into memory to be cleaned.
      const entries = await new Promise<InboxCacheEntry[]>((resolve, reject) => {
        const found: InboxCacheEntry[] = []
        const req = db.transaction(STORE_INBOX, 'readonly').objectStore(STORE_INBOX).openCursor()
        req.onsuccess = () => {
          const cursor = req.result
          if (!cursor) { resolve(found); return }
          const { id, scope, adapter, endpoint_id, kind, updatedAt } = cursor.value as InboxCacheRecord
          found.push({ id, scope, adapter, endpoint_id, kind, updatedAt })
          cursor.continue()
        }
        req.onerror = () => reject(req.error)
      })
      const stale = staleInboxKeys(entries, now, authority.current())
      // Short transactions: messages arriving meanwhile are written between them.
      for (let start = 0; start < stale.length; start += DELETE_BATCH) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_INBOX, 'readwrite')
          for (const id of stale.slice(start, start + DELETE_BATCH)) tx.objectStore(STORE_INBOX).delete(id)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
          tx.onabort = () => reject(tx.error)
        })
      }
      return stale.length
    } finally {
      db.close()
    }
  } catch {
    return 0 // 缓存清理失败不影响主流程
  }
}

/** Cleans the cache shortly after the shell opened (not during loading) and then hourly. */
export function startInboxCachePruning(): () => void {
  const first = setTimeout(() => void pruneInboxCache(), PRUNE_DELAY_MS)
  const repeat = setInterval(() => void pruneInboxCache(), PRUNE_INTERVAL_MS)
  return () => { clearTimeout(first); clearInterval(repeat) }
}
