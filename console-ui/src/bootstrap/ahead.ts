import { apiFetch, captureApiRequestContext, type ApiRequestContext } from '../utils/auth'

/**
 * Reads the first page needs, asked for while its code still downloads, so it can show its data right away.
 * Each is handed over once, and only to the Host and credential it was asked with; whoever finds
 * nothing here asks as usual.
 */

/** An answer nobody picked up by then is too old to show as current. */
const MAX_AGE_MS = 10_000
const TIMEOUT_MS = 8_000

interface Started<T> {
  readonly context: ApiRequestContext
  readonly at: number
  readonly result: Promise<T>
}

function begin<T>(result: Promise<T>): Started<T> {
  // Whoever takes it sees a failure; one nobody takes is not an unhandled rejection.
  result.catch(() => undefined)
  return { context: captureApiRequestContext(), at: Date.now(), result }
}

function usable(started: Started<unknown>): boolean {
  const { apiBase, token } = captureApiRequestContext()
  return started.context.apiBase === apiBase && started.context.token === token && Date.now() - started.at < MAX_AGE_MS
}

const fetches = new Map<string, Started<Response>>()

/** Asks the current Host for these paths (GET). */
export function fetchAhead(paths: readonly string[]): void {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  for (const path of paths) fetches.set(path, begin(apiFetch(path, { signal })))
}

/** `apiFetch` for a GET, answered by `fetchAhead` when it asked for the same path. */
export function apiFetchAhead(path: string, init: { signal: AbortSignal }): Promise<Response> {
  const started = fetches.get(path)
  fetches.delete(path)
  return started && usable(started) ? started.result : apiFetch(path, init)
}

const calls = new Map<string, Started<unknown>>()

/** Asks the current Host these Console RPCs that take no data. The caller checked their permissions. */
export function requestConsoleAhead(types: readonly string[]): void {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  for (const type of types) calls.set(type, begin(readConsoleReply(type, signal)))
}

async function readConsoleReply(type: string, signal: AbortSignal): Promise<unknown> {
  const response = await apiFetch('/api/console/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, requestId: Date.now() }), signal,
  })
  const body = await response.json() as { success?: boolean; data?: unknown; error?: string }
  if (!response.ok || !body.success) throw new Error(body.error ?? `HTTP ${response.status}`)
  return body.data
}

/** The answer `requestConsoleAhead` asked for; null when it did not. Its error lacks the details `requestConsole` keeps. */
export function takeConsoleAhead<T>(type: string): Promise<T> | null {
  const started = calls.get(type)
  calls.delete(type)
  return started && usable(started) ? started.result as Promise<T> : null
}

export interface AheadAnswer<T> {
  /** The answer when it is here already. */
  readonly value: T | null
  readonly result: Promise<T>
}

/** One read a component does when it mounts, startable before. `key` holds what the answer depends on. */
export function createAheadRead<T extends object>() {
  let started: Started<T> & { readonly key: string } | null = null
  let value: T | null = null
  return {
    start(key: string, read: () => Promise<T>): Promise<T> {
      const current = started = { key, ...begin(read()) }
      value = null
      current.result.then((answer) => { if (started === current) value = answer }, () => undefined)
      return current.result
    },
    take(key: string): AheadAnswer<T> | null {
      const current = started, answer = value
      started = null
      value = null
      return current && current.key === key && usable(current) ? { value: answer, result: current.result } : null
    },
  }
}
