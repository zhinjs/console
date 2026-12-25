import { apiFetch, captureApiRequestContext, type ApiRequestContext } from '../utils/auth'

/**
 * Reads the first page needs, asked for while its code still downloads, so it can show its data right away.
 * Each is handed over once, and only to the Host and credential it was asked with. Whoever finds
 * nothing here, or a failure, asks as usual: the Host may answer by now, and the error is then theirs.
 */

/** An answer nobody picked up by then is too old to show as current. */
const MAX_AGE_MS = 10_000
const TIMEOUT_MS = 8_000

interface Started<T> {
  readonly context: ApiRequestContext
  readonly at: number
  readonly epoch: number
  readonly result: Promise<T>
}

/** Raised by `dropAhead`: what was asked before no longer counts. */
let epoch = 0

/** The first page is not the one all this was asked for. */
export function dropAhead(): void {
  epoch += 1
}

function begin<T>(result: Promise<T>): Started<T> {
  // Whoever takes it sees a failure; one nobody takes is not an unhandled rejection.
  result.catch(() => undefined)
  return { context: captureApiRequestContext(), at: Date.now(), epoch, result }
}

function sameSession({ context }: Started<unknown>): boolean {
  const { apiBase, token } = captureApiRequestContext()
  return context.apiBase === apiBase && context.token === token
}

function usable(started: Started<unknown>): boolean {
  return started.epoch === epoch && sameSession(started) && Date.now() - started.at < MAX_AGE_MS
}

const fetches = new Map<string, Started<Response>>()

/** Asks the current Host for these paths (GET). */
export function fetchAhead(paths: readonly string[]): void {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  for (const path of paths) fetches.set(path, begin(readWhole(path, signal)))
}

/** With its body: the time limit must not cut off an answer that waits here. */
async function readWhole(path: string, signal: AbortSignal): Promise<Response> {
  const response = await apiFetch(path, { signal })
  // A refusal (4xx) is an answer; a Host coming up may do better when asked again.
  if (response.status >= 500) throw new Error(`HTTP ${response.status}`)
  const { status, statusText, headers } = response
  return new Response(await response.text(), { status, statusText, headers })
}

/** The answer asked for ahead, or `ask` when there is none. After a sign-out (a 401) nothing is asked again. */
async function takeOr<T>(started: Started<T> | undefined, ask: () => Promise<T>): Promise<T> {
  if (!started || !usable(started)) return ask()
  try {
    return await started.result
  } catch (error) {
    if (!sameSession(started)) throw error
    return ask()
  }
}

/** `apiFetch` for a GET, answered by `fetchAhead` when it asked for the same path. */
export function apiFetchAhead(path: string, init: { signal: AbortSignal }): Promise<Response> {
  const started = fetches.get(path)
  fetches.delete(path)
  return takeOr(started, () => apiFetch(path, init))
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

/** The answer `requestConsoleAhead` asked for, or `ask` when it did not or it failed. */
export function consoleAhead<T>(type: string, ask: () => Promise<T>): Promise<T> {
  const started = calls.get(type)
  calls.delete(type)
  return takeOr(started as Started<T> | undefined, ask)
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
      current.result.then((answer) => { if (started === current) value = answer }, () => {
        // Whoever comes now asks anew.
        if (started === current) started = null
      })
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
