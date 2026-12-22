export function createInboxCacheAuthority(readConnection: () => { host?: string; credential?: string } | undefined, newId?: () => string): { current(): string | undefined; active(expected?: string): boolean }
export function selectInboxCache<T extends { scope?: string; adapter: string; endpoint_id?: string; kind: string; updatedAt: number }>(records: T[], scope: string | undefined, adapter: string, endpointId: string, kind: string): T[]
export interface InboxCacheEntry { id: string; scope?: string; adapter: string; endpoint_id?: string; kind: string; updatedAt: number }
export const INBOX_CACHE_ROWS: number
export const INBOX_CACHE_MAX_AGE_MS: number
export function inboxCacheKeyRange(adapter: string, endpointId: string, kind: string): [string, string]
export function staleInboxKeys(entries: InboxCacheEntry[], now: number, scope?: string): string[]
