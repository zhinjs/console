import { useSyncExternalStore } from 'react'

export const DEVELOPER_MODE_STORAGE_KEY = 'zhin.console.developer-mode'

const DEVELOPER_MODE_EVENT = 'zhin:developer-mode-change'
const listeners = new Set<() => void>()
let memoryFallback = false

function getStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage
    }
  } catch {
    // Storage access can throw in restricted browser contexts.
  }
  return undefined
}

export function readDeveloperMode(): boolean {
  try {
    const storage = getStorage()
    if (!storage) return memoryFallback
    const raw = storage.getItem(DEVELOPER_MODE_STORAGE_KEY)
    if (raw === null) return false
    return raw === '1'
  } catch {
    return memoryFallback
  }
}

export function setDeveloperMode(enabled: boolean): void {
  const next = Boolean(enabled)
  memoryFallback = next
  try {
    getStorage()?.setItem(DEVELOPER_MODE_STORAGE_KEY, next ? '1' : '0')
  } catch {
    // Storage may be unavailable (private mode); in-memory fallback keeps this session working.
  }
  for (const listener of listeners) {
    listener()
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(DEVELOPER_MODE_EVENT, { detail: next }))
    }
  } catch {
    // Ignore environments without CustomEvent/dispatchEvent support.
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === DEVELOPER_MODE_STORAGE_KEY) onChange()
  }
  const onCustom = () => onChange()

  const hasWindowEvents = typeof window !== 'undefined'
    && typeof window.addEventListener === 'function'
    && typeof window.removeEventListener === 'function'

  if (hasWindowEvents) {
    window.addEventListener('storage', onStorage)
    window.addEventListener(DEVELOPER_MODE_EVENT, onCustom)
  }

  return () => {
    listeners.delete(onChange)
    if (hasWindowEvents) {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(DEVELOPER_MODE_EVENT, onCustom)
    }
  }
}

export function useDeveloperMode(): readonly [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribe, readDeveloperMode, () => false)
  return [enabled, setDeveloperMode] as const
}
