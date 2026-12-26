import type { MessageRecord } from './dashboard-activity-model.mjs'

export type EndpointStatusTone = 'ok' | 'warn' | 'progress' | 'neutral'
export interface EndpointStatusLike { name: string; adapter: string; connected?: boolean; status?: string; pendingLogin?: boolean; loginStep?: unknown; transportState?: string }
/** A LoginAssist task (`login.list`): the account it waits on. */
export interface EndpointLoginTaskLike { readonly adapter: string; readonly endpointKey: string }
export function endpointStatusTone(endpoint: EndpointStatusLike | null | undefined, tasks?: readonly EndpointLoginTaskLike[] | null): EndpointStatusTone
export function endpointStatusLabel(endpoint: EndpointStatusLike | null | undefined, t?: (text: string) => string, tasks?: readonly EndpointLoginTaskLike[] | null): string
export function latestConversations(records: readonly MessageRecord[] | null | undefined, limit?: number): MessageRecord[]
export function recentActivityNotice(recentLogs: readonly unknown[] | null | undefined, logReadError?: string | null, t?: (text: string) => string): string | null
export interface RecentLogLike { readonly level?: string; readonly source?: string }
export function isRecentLogErrorOrWarn(entry: RecentLogLike | null | undefined): boolean
export function filterRecentLogs<T extends RecentLogLike>(entries: readonly T[] | null, errorsOnly: boolean): T[] | null
export function recentLogHref(entry: RecentLogLike | null | undefined): string
