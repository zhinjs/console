import {
  createConsoleApp,
  createConsoleClient,
  type ConsoleClient,
  type ConsoleTransport,
} from '@zhin.js/client'
import { getApiBase, getToken, notifyAuthRequired, observeHostGatewayReply } from './auth'
import { capturingFetch } from './rpc-reply-capture.mjs'
import { isEventStreamUrl, reportEventStreamReply } from './event-stream-status.mjs'

/** Built-in and plugin routes outlive a Host session, so the registry is owned here, not by a client. */
export const app = createConsoleApp()

let client: ConsoleClient | null = null

function runtimeEnv(): 'development' | 'production' {
  return (import.meta as unknown as { env?: { MODE?: string } }).env?.MODE === 'development'
    ? 'development'
    : 'production'
}

/**
 * A 401 ends the session here, as in `apiFetch`: drop the rejected credential and raise `zhin:auth-required`
 * together. The SDK's own 401 reaction ignores a credential that is no longer the current one, so clearing
 * it without the event would leave the page signed in until the next 401; it also misses a 401 without JSON.
 * Its 502 / 503 / 504 `instance_*` replies reach the 实例不可用 banner like `apiFetch`'s do. RPC replies are
 * also recorded (`capturingFetch`) so `requestConsole` keeps the Host's code and Retry-After the SDK drops.
 */
const transportFetch: typeof fetch = async (input, init) => {
  const apiBase = getApiBase()
  // The credential actually sent: the SDK builds the event stream's headers before it awaits the history
  // read, so the stored credential may already be a newer one here, which this reply must not end.
  const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /u, '') || null
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  // The live event stream's replies say why the top bar's connection indicator is not connected.
  const stream = isEventStreamUrl(url)
  let response: Response
  try {
    response = await fetch(input, init)
  } catch (error) {
    if (stream) reportEventStreamReply({ error }, url)
    throw error
  }
  if (stream) reportEventStreamReply({ status: response.status, contentType: response.headers?.get?.('content-type') ?? null }, url)
  observeHostGatewayReply(response)
  if (response.status === 401 && token && getApiBase() === apiBase && getToken() === token) {
    notifyAuthRequired()
  }
  return response
}

/** The client of the current Host session; created and connected on first use. */
export function getConsoleClient(): ConsoleClient {
  if (!client) {
    client = createConsoleClient({ app, getRuntimeEnv: runtimeEnv, transportConfig: { fetch: capturingFetch(transportFetch) } })
    if (typeof window !== 'undefined') client.connect()
  }
  return client
}

/** Transport for code outside React; components under the provider may use the SDK hooks instead. */
export function getConsoleTransport(): ConsoleTransport {
  return getConsoleClient().transport
}

/** Ends the current Host session's transport. The route registry is kept: `client.dispose()` would clear it. */
export function resetConsoleClient(): void {
  client?.transport.dispose()
  client = null
}
