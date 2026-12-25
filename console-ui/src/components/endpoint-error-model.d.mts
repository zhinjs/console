export type EndpointErrorCategory = 'auth' | 'config' | 'network' | 'timeout' | 'process_exit' | 'unknown'

export interface EndpointErrorLike {
  readonly status?: 'online' | 'offline' | string
  readonly connected?: boolean
  readonly lastError?: { readonly category?: string; readonly message?: string; readonly at?: number }
  readonly startFailure?: { readonly code?: string; readonly at?: number }
}

export interface NormalizedEndpointError {
  readonly category: EndpointErrorCategory
  readonly categoryLabel: string
  readonly message: string
  readonly at?: number
  readonly source: 'lastError' | 'startFailure'
}

export declare const ENDPOINT_ERROR_CATEGORY_LABELS: Readonly<Record<EndpointErrorCategory, string>>

export declare function readEndpointError(endpoint: EndpointErrorLike | null | undefined): NormalizedEndpointError | null

export const HOST_FAILURE_TEXT: Readonly<Record<string, string>>

export function localizeFailureMessage(message: string, t?: (text: string) => string): string
