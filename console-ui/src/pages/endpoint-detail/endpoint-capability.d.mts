export function isUnsupportedEndpointReply(reply: unknown): boolean
export function isUnsupportedEndpointError(error: unknown): boolean
export function unsupportedEndpointError(reply: unknown): Error & { code: 'unsupported'; unsupported: true }
export type EndpointReadOutcome<T> = { status: 'ok'; value: T } | { status: 'unsupported' } | { status: 'error'; error: unknown }
export function settleEndpointRead<T>(read: () => Promise<T>): Promise<EndpointReadOutcome<T>>
export function showConversationSection(input: { supportedByDefault: boolean; unsupported?: boolean; entries?: number }): boolean
