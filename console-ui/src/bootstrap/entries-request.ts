import type { ConsoleEntriesResponse } from '@zhin.js/console/entries'
import { ensureConsoleUiShared } from './console-ui-shared-module'
import { consoleEntriesEpoch } from './entries-reset'
import { captureApiRequestContext } from '../utils/auth'

/** `/entries` of a Host, asked for while the code that registers the entries still downloads. */
interface StartedEntries {
  readonly apiBase: string
  readonly token: string | null
  readonly response: Promise<ConsoleEntriesResponse | null>
  /** The answer once it is here; undefined until then and after a failure. */
  answer?: ConsoleEntriesResponse
}
let started: StartedEntries | null = null

/**
 * Asks the current Host for `/entries` ahead of `loadPluginPages`, which picks the answer up.
 * `canWait`: the first page shows without the plugins, so their loader need not compete with it.
 */
export function startEntriesRequest(canWait: (answer: ConsoleEntriesResponse) => boolean = () => false): void {
  const { apiBase, token } = captureApiRequestContext()
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  const response = fetch(`${apiBase.replace(/\/$/, '')}/entries`, { headers })
    .then(async reply => reply.ok ? await reply.json() as ConsoleEntriesResponse : null)
    .catch(() => null)
  const request: StartedEntries = started = { apiBase, token, response }
  // The loader and the shared library are large: start them as soon as it is known that they are needed.
  void response.then((answer) => {
    if (answer) request.answer = answer
    if (!answer?.entries?.length || canWait(answer)) return
    void import('./loadConsoleEntries').catch(() => undefined)
    void ensureConsoleUiShared().catch(() => undefined)
  })
}

/** The answer asked for ahead when it is here already; leaves it for `loadPluginPages`. */
export function peekStartedEntries(): ConsoleEntriesResponse | null {
  const { apiBase, token } = captureApiRequestContext()
  return started && started.apiBase === apiBase && started.token === token ? started.answer ?? null : null
}

/** The answer asked for ahead, once; null when it failed or was for another Host or credential. */
async function takeStartedEntries(): Promise<ConsoleEntriesResponse | null> {
  const request = started
  started = null
  const { apiBase, token } = captureApiRequestContext()
  return request && request.apiBase === apiBase && request.token === token ? request.response : null
}

/**
 * Registers the pages of the Host's plugins. Their loader brings the SDK's page renderers, so it is only
 * downloaded for a Host that has plugin pages; without an answer asked for ahead it asks, and reports what
 * goes wrong. After a sign-out or a Host switch it stops: the next sign-in loads its own Host's pages, and
 * the loader keeps what it is given first.
 */
export async function loadPluginPages(): Promise<void> {
  const epoch = consoleEntriesEpoch()
  const answered = await takeStartedEntries()
  if (epoch !== consoleEntriesEpoch()) return
  if (answered && !answered.entries?.length) {
    console.warn('[zhin-console] /entries returned empty list.')
    return
  }
  const { loadConsoleEntries } = await import('./loadConsoleEntries')
  if (epoch !== consoleEntriesEpoch()) return
  await loadConsoleEntries(undefined, undefined, answered)
}
