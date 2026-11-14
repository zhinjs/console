export const CAPABILITIES_PATH: '/console/capabilities'
export const UNKNOWN_RPC_CODE: 'unknown_rpc'
export const CAPABILITIES_RETRY_MS: number

export interface HostCapabilities {
  readonly rpc: ReadonlySet<string>
  readonly features: ReadonlySet<string>
  readonly complete: boolean
}

export type HostCapabilityRead =
  | { readonly status: 'ok'; readonly data: unknown }
  | { readonly status: 'missing' }
  | { readonly status: 'failed' }

export type HostRpcSupport = 'yes' | 'no' | 'unknown'

export interface HostCapabilityState {
  ensure(): Promise<void>
  supports(type: string): HostRpcSupport
  markUnsupported(type: string): void
  readonly legacy: boolean
  readonly capabilities: HostCapabilities | null
}

export function parseHostCapabilities(raw: unknown): HostCapabilities | null
export function isUnknownRpcError(error: unknown): boolean
export function createHostCapabilities(options: {
  read(): Promise<HostCapabilityRead>
  now?: () => number
  retryMs?: number
}): HostCapabilityState
