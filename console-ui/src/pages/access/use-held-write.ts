import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import { useConsoleSession } from '../../hooks/use-console-session'
import { getApiBase } from '../../utils/auth'

/**
 * Writes with an unknown outcome, by connection and page. Kept outside the page like receipts with a
 * `persistKey`: leaving and coming back must not unlock a write that may have been applied. In memory
 * for this page load only.
 */
const holds = new Map<string, unknown>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** Like `useState<T | null>(null)`, but the value outlives the page; it belongs to this Host and user. */
export function useHeldWrite<T extends object>(page: string): [T | null, Dispatch<SetStateAction<T | null>>] {
  const key = useAccessReceiptKey(page)
  const read = () => (holds.get(key) as T | undefined) ?? null
  const held = useSyncExternalStore(subscribe, read, read)
  const setHeld = useCallback((value: SetStateAction<T | null>) => {
    const current = (holds.get(key) as T | undefined) ?? null
    const next = typeof value === 'function' ? value(current) : value
    if (next === current) return
    if (next) holds.set(key, next)
    else holds.delete(key)
    for (const listener of [...listeners]) listener()
  }, [key])
  return [held, setHeld]
}

/**
 * Receipt `persistKey` of one access page, for this Host and user. Not the credential: changing the
 * own password replaces the session token, which must not unlock anything.
 */
export function useAccessReceiptKey(page: string): string {
  const { me } = useConsoleSession()
  return `access:${page}:${getApiBase()}:${me?.user?.id ?? me?.kind ?? 'unknown'}`
}
