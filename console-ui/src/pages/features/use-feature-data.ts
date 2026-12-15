import { useCallback, useEffect, useRef, useState } from 'react'
import { useInstanceRecovery } from '../../hooks/use-instance-recovery'
import { useI18n } from '../../i18n'
import { apiFetch } from '../../utils/auth'
import { requestConsole } from '../../utils/console-rpc'
import { ENDPOINT_RPC, FEATURE_RPC } from '../../contracts/zhin-console'
import { validatePluginList } from '../plugin-list-model.mjs'
import { readEndpointList } from '../endpoint-list-model.mjs'
import {
  appendConversationPage, classifyFeatureRpcError, conversationsRequest, globalFeatureRows, readConversationPage, mergeFeatureMatrix, readFeatureDetail, readFeatureList, readFeatureMatrix,
  type ConversationPage, type ConversationQuery, type ConversationOverrideCounts, type FeatureDetail, type FeatureLevel, type FeatureList, type FeatureMatrixRow, type FeatureRootRow, type FeatureRpcBody,
  type FeatureRpcFailure,
} from './feature-model.mjs'
import { globalFeatureReadRequest } from './global-config-model.mjs'
import { pluginListReadError } from './feature-list-view.mjs'

export type MatrixSource = 'loading' | 'rpc' | FeatureRpcFailure

export interface FeatureMatrixState {
  rows: FeatureMatrixRow[]
  adapters: readonly string[]
  /** Endpoint ids per adapter alias known to the Host (drill-down targets). */
  endpoints: Readonly<Record<string, readonly string[]>>
  /** Configuration revision the matrix was read at (`expectedRevision` for writes). */
  revision: string
  /** Conversations with overrides per endpoint, when the Host reports them (ADR 0055). */
  conversationOverrides?: ConversationOverrideCounts
  /** The project's own root plugin row (#1250 `kind: 'root'`), when the Host lists it. */
  root?: FeatureRootRow
  /** `rpc` when the Host served `feature.matrix`; otherwise only the global column is real. */
  source: MatrixSource
  loading: boolean
  error: string | null
  /** The failed read itself (HTTP status, Host code), for `StatusState error=`; null when the last read worked. */
  failure: unknown
  refresh: () => void
}

/**
 * Feature matrix data. Today it is the global column from plugin enable state; once the Host
 * serves `feature.matrix` (ADR 0050 §8) adapter columns come from it. Nothing is invented when
 * the RPC is missing.
 */
export function useFeatureMatrix(): FeatureMatrixState {
  const i18n = useI18n()
  const [state, setState] = useState<Omit<FeatureMatrixState, 'refresh'>>({ rows: [], adapters: [], endpoints: {}, revision: '', source: 'loading', loading: true, error: null, failure: null })
  const sequence = useRef(0)
  const load = useCallback(() => {
    const request = ++sequence.current
    setState(previous => ({ ...previous, loading: true }))
    const plugins = apiFetch('/api/plugins').then(async response => {
      if (!response.ok) throw pluginListReadError(response.status, await response.json().catch(() => null), i18n.t, response.headers.get('retry-after'))
      return globalFeatureRows(validatePluginList(await response.json(), i18n.locale))
    })
    const matrix = requestConsole<unknown>({ type: FEATURE_RPC.MATRIX })
      .then(payload => ({ matrix: readFeatureMatrix(payload), source: 'rpc' as const }))
      .catch((error: unknown) => ({ matrix: null, source: classifyFeatureRpcError(error) }))
    void Promise.all([plugins, matrix]).then(([globalRows, remote]) => {
      if (request !== sequence.current) return
      const merged = mergeFeatureMatrix(globalRows, remote.matrix)
      setState({ rows: merged.rows, adapters: merged.adapters, endpoints: merged.endpoints, revision: merged.revision,
        ...(merged.conversationOverrides ? { conversationOverrides: merged.conversationOverrides } : {}),
        ...(merged.root ? { root: merged.root } : {}), source: remote.source, loading: false, error: null, failure: null })
    }, (error: unknown) => {
      if (request !== sequence.current) return
      setState(previous => ({ ...previous, source: previous.source === 'loading' ? 'error' : previous.source, loading: false, error: error instanceof Error ? error.message : String(error), failure: error }))
    })
  }, [i18n])
  useEffect(() => {
    load()
    return () => { sequence.current += 1 }
  }, [load])
  useInstanceRecovery(load)
  return { ...state, refresh: load }
}

export interface EndpointSummaryItem {
  name: string
  adapter: string
  connected: boolean
  status: 'online' | 'offline'
  transportState?: string
  /** Readable `transportState` (#1250); absent from older Hosts. */
  transportLabel?: string
  pendingRequestCount?: number
  pendingNoticeCount?: number
  lastError?: { category: string; message: string; at: number }
  startFailure?: { code: string; at: number }
  managementCapabilities?: readonly string[]
}

/** `endpoint.list`, shared by the adapter pages. */
export function useEndpointList() {
  const i18n = useI18n()
  const [state, setState] = useState<{ endpoints: EndpointSummaryItem[]; loading: boolean; loaded: boolean; error: string | null }>({ endpoints: [], loading: true, loaded: false, error: null })
  const sequence = useRef(0)
  const load = useCallback(() => {
    const request = ++sequence.current
    setState(previous => ({ ...previous, loading: true }))
    requestConsole<unknown>({ type: ENDPOINT_RPC.LIST }).then(payload => {
      if (request !== sequence.current) return
      setState({ endpoints: readEndpointList(payload, i18n.locale), loading: false, loaded: true, error: null })
    }, (error: unknown) => {
      if (request !== sequence.current) return
      setState(previous => ({ ...previous, loading: false, error: error instanceof Error ? error.message : String(error) }))
    })
  }, [i18n.locale])
  useEffect(() => {
    load()
    return () => { sequence.current += 1 }
  }, [load])
  useInstanceRecovery(load)
  return { ...state, refresh: load }
}

type Loadable<T> = { value: T | null; status: 'loading' | 'ready' | FeatureRpcFailure; error: string | null }

function useFeatureRead<T>(request: FeatureRpcBody | null, read: (payload: unknown) => T) {
  const [state, setState] = useState<Loadable<T>>({ value: null, status: 'loading', error: null })
  const sequence = useRef(0)
  const body = request ? JSON.stringify(request) : ''
  const reader = useRef(read)
  reader.current = read
  const load = useCallback(() => {
    const ticket = ++sequence.current
    if (!body) return
    setState(previous => ({ ...previous, status: previous.value ? previous.status : 'loading' }))
    requestConsole<unknown>(JSON.parse(body) as FeatureRpcBody).then(payload => {
      if (ticket !== sequence.current) return
      setState({ value: reader.current(payload), status: 'ready', error: null })
    }).catch((error: unknown) => {
      if (ticket !== sequence.current) return
      setState(previous => ({ ...previous, status: classifyFeatureRpcError(error), error: error instanceof Error ? error.message : String(error) }))
    })
  }, [body])
  useEffect(() => {
    load()
    return () => { sequence.current += 1 }
  }, [load])
  useInstanceRecovery(load)
  return { ...state, refresh: load }
}

/** `feature.list`: every feature with its declared levels. */
export function useFeatureList() {
  return useFeatureRead<FeatureList>({ type: FEATURE_RPC.LIST }, readFeatureList)
}

/** `feature.get` for one plugin at one level (`key`: alias, `<alias>/<endpointId>` or a conversation key). */
export function useFeatureDetail(plugin: string, level: FeatureLevel, key?: string) {
  return useFeatureRead<FeatureDetail>({ type: FEATURE_RPC.GET, plugin, level, ...(key ? { key } : {}) }, readFeatureDetail)
}

/** `feature.get { level: 'global' }`: the read-only global configuration of `/features/global/:plugin`. */
export function useGlobalFeatureDetail(plugin: string) {
  return useFeatureRead<FeatureDetail>(globalFeatureReadRequest(plugin), readFeatureDetail)
}

export const CONVERSATION_PAGE_SIZE = 50

export interface ConversationListState {
  page: ConversationPage | null
  /** `unsupported` on a Host without conversation-level configuration (ADR 0055). */
  status: 'loading' | 'ready' | FeatureRpcFailure
  error: string | null
  loadingMore: boolean
  loadMore: () => void
  refresh: () => void
}

/** `feature.conversations`, first page on every filter change, further pages on demand. */
export function useConversationList(filter: Omit<ConversationQuery, 'cursor'>): ConversationListState {
  const [state, setState] = useState<Omit<ConversationListState, 'loadMore' | 'refresh'>>({ page: null, status: 'loading', error: null, loadingMore: false })
  const sequence = useRef(0)
  const body = JSON.stringify(conversationsRequest({ limit: CONVERSATION_PAGE_SIZE, ...filter }))
  const fetchPage = useCallback((cursor?: string) => {
    const ticket = ++sequence.current
    const request = { ...(JSON.parse(body) as FeatureRpcBody), ...(cursor ? { cursor } : {}) }
    setState(previous => cursor ? { ...previous, loadingMore: true } : { ...previous, status: previous.page ? previous.status : 'loading' })
    requestConsole<unknown>(request).then(payload => {
      if (ticket !== sequence.current) return
      const next = readConversationPage(payload)
      setState(previous => ({ page: cursor ? appendConversationPage(previous.page, next) : next, status: 'ready', error: null, loadingMore: false }))
    }).catch((error: unknown) => {
      if (ticket !== sequence.current) return
      setState(previous => ({ ...previous, status: classifyFeatureRpcError(error), error: error instanceof Error ? error.message : String(error), loadingMore: false }))
    })
  }, [body])
  useEffect(() => {
    fetchPage()
    return () => { sequence.current += 1 }
  }, [fetchPage])
  const cursor = state.page?.cursor
  const loadMore = useCallback(() => { if (cursor) fetchPage(cursor) }, [cursor, fetchPage])
  const refresh = useCallback(() => fetchPage(), [fetchPage])
  useInstanceRecovery(refresh)
  return { ...state, loadMore, refresh }
}
