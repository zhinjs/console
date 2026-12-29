import { useI18n } from '../../i18n'
import { useEffect, useRef, useState } from 'react'
import { apiFetch, getApiBase } from '../../utils/auth'
import { isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { useConsoleAccess } from '../../hooks/use-console-access'
import {
  inferenceCanConfigure,
  inferenceRequest,
  applyInferenceChange,
  inferenceError,
  inferenceReadError,
  InferenceRequestError,
  resourceBindings,
  readPendingMutation,
  storePendingMutation,
  type Owner,
  type View,
  type ObjectValue,
} from './model.mjs'

interface Prepared {
  prepared: ObjectValue
  fingerprint: string
  baseRevision: number
  /** `POST /plan` only: the ids a plan used → the ids the Host stored the resources under. */
  bindings?: PlanBindings
  /** Deprecated forms the Host accepted and converted (ADR 0066 `purposes.decisions.ambient`). */
  warnings?: Array<{ path?: string; code?: string; message?: string }>
}
interface RequestIdentity {
  readonly epoch: number
  readonly ownerId: string
  readonly base: string
}

/** The graph and authenticated connection actually read when an editor was opened. */
export interface InferenceSource {
  readonly view: View
  readonly connectionScope?: string
  readonly base: string
}
/** Plan ids → stored ids. A new resource gets its id from the Host, never the one the plan proposed. */
export interface PlanBindings {
  readonly services?: Readonly<Record<string, string>>
  readonly accounts?: Readonly<Record<string, string>>
  readonly profiles?: Readonly<Record<string, string>>
}
interface SaveOptions {
  readonly source?: InferenceSource
  /** Called once a plan committed, before the reload: use it to address what the plan created. */
  readonly onBindings?: (bindings: PlanBindings) => void
  /** Called only for a read whose revision matches this submission's committed receipt. */
  readonly onCommitted?: (source: InferenceSource) => void
  /** Called once the change committed, with the Host's review warnings (empty when none). */
  readonly onWarnings?: (warnings: NonNullable<Prepared['warnings']>) => void
  /** Called when the save fails with the localized error message and the Host's code. */
  readonly onError?: (message: string, code?: string) => void
}
/** Top-level provider plan envelope expected by Host `POST /plan` (`reviewProviderPlan`). */
export interface InferencePlan {
  readonly version: 1
  readonly services?: Record<string, unknown>
  readonly accounts?: Record<string, unknown>
  readonly profiles?: Record<string, unknown>
  readonly purposes?: Record<string, unknown>
  readonly remove?: {
    readonly services?: readonly string[]
    readonly accounts?: readonly string[]
    readonly profiles?: readonly string[]
  }
}
interface PlanSaveOptions extends SaveOptions {
  readonly bindings?: ReturnType<typeof resourceBindings>
}

/**
 * One authenticated connection owns this workspace; a saved receipt belongs to one Host and owner.
 * `takeOwners` hands over owners just read elsewhere, for the first load only; later loads read them.
 */
export function useInferenceManagement(connectionScope?: string, initialOwnerId?: string | null, takeOwners?: () => Owner[] | undefined) {
  // Request callbacks outlive a render; they read the current language when they report.
  const i18n = useI18n()
  const copy = useRef(i18n)
  copy.current = i18n
  const [owners, setOwners] = useState<Owner[]>([])
  const [ownerId, setOwnerId] = useState('')
  const [observed, setObserved] = useState<InferenceSource | null>(null)
  const source = observed?.connectionScope === connectionScope && observed?.base === getApiBase()
    ? observed : null
  const view = source?.view ?? null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A failed read of owners / the view: shown as 「读取失败」 with the reason and 重试, apart from write errors.
  const [readError, setReadError] = useState<{ text: string; detail: string } | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const epoch = useRef(0)
  const alive = useRef(true)
  const controller = useRef<AbortController | null>(null)
  const owner = useRef('')
  const busyOperation = useRef<number | null>(null)
  const pendingId = useRef<string | null>(null)
  // Reading needs `agent.view`; every write to `/agent/inference` needs `agent.configure` (protocol
  // `CONSOLE_HTTP_PERMISSIONS`). Write controls read this; the Host still enforces it.
  const canConfigure = inferenceCanConfigure(useConsoleAccess())

  const connectionActive = () => alive.current && isInboxCacheScopeActive(connectionScope)
  const current = (identity: RequestIdentity) =>
    connectionActive() && identity.epoch === epoch.current && identity.ownerId === owner.current
  const capture = (): RequestIdentity => ({
    epoch: epoch.current,
    ownerId: owner.current,
    base: getApiBase(),
  })

  function restorePending(identity: RequestIdentity) {
    try {
      const id = readPendingMutation(sessionStorage, identity.base, identity.ownerId)
      pendingId.current = id
      setPending(id)
    } catch {
      setError(copy.current.t("浏览器暂时无法读取保存编号；读取配置不受影响。"))
    }
  }
  function remember(identity: RequestIdentity, id: string | null) {
    storePendingMutation(sessionStorage, {
      base: identity.base,
      ownerId: identity.ownerId,
      mutationId: id,
    })
    if (current(identity)) {
      pendingId.current = id
      setPending(id)
    }
  }
  function forgetProvedReceipt(identity: RequestIdentity) {
    try {
      remember(identity, null)
    } catch {
      // The transaction is already proved; browser cleanup cannot change its result.
      if (current(identity)) setError(copy.current.t("已保存；浏览器暂未清除操作编号，可再次查询保存结果。"))
    }
  }

  async function load(preferredOwner = owner.current, known?: Owner[]) {
    if (!connectionActive()) return
    const id = ++epoch.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    busyOperation.current = id
    setBusy(true)
    setError('')
    setReadError(null)
    try {
      const available = known ?? await inferenceRequest<Owner[]>(apiFetch, {
        path: '/owners',
        signal: abort.signal,
      })
      if (!connectionActive() || id !== epoch.current) return
      const selected = available.some((value) => value.id === preferredOwner)
        ? preferredOwner
        : available[0]?.id ?? ''
      if (selected !== owner.current) setObserved(null)
      owner.current = selected
      setOwners(available)
      setOwnerId(selected)
      if (!selected) {
        setObserved(null)
        return
      }
      const identity = capture()
      restorePending(identity)
      const next = await inferenceRequest<View>(apiFetch, {
        ownerId: selected,
        signal: abort.signal,
      })
      if (current(identity)) {
        const nextSource = { view: next, connectionScope, base: identity.base }
        setObserved(nextSource)
        return nextSource
      }
    } catch (failure) {
      if (connectionActive() && id === epoch.current && !abort.signal.aborted) {
        if (failure instanceof InferenceRequestError && [401, 403].includes(failure.status)) {
          setObserved(null)
          setOwners([])
          owner.current = ''
          setOwnerId('')
        }
        const read = inferenceReadError(failure, copy.current.locale)
        if (read) setReadError(read)
        else setError(inferenceError(failure, copy.current.locale))
      }
    } finally {
      if (connectionActive() && busyOperation.current === id) {
        busyOperation.current = null
        setBusy(false)
      }
    }
  }

  useEffect(() => {
    alive.current = true
    epoch.current++
    controller.current?.abort()
    owner.current = ''
    pendingId.current = null
    busyOperation.current = null
    setOwners([])
    setOwnerId('')
    setObserved(null)
    setPending(null)
    setError('')
    setReadError(null)
    setBusy(false)
    // Resolve a deep link before requesting the first view. Later reloads retain the selected owner.
    void load(initialOwnerId ?? '', takeOwners?.())
    return () => {
      alive.current = false
      epoch.current++
      controller.current?.abort()
    }
  }, [connectionScope])

  // Every rendered handler captures this identity. Switching an owner invalidates old child callbacks too.
  const renderedIdentity = capture()
  const active = () => current(renderedIdentity)
  async function request<T>(path: string, body?: unknown, method?: string): Promise<T> {
    if (!active()) throw new InferenceRequestError('stale-operation')
    const result = await inferenceRequest<T>(apiFetch, {
      path,
      ownerId: renderedIdentity.ownerId,
      body,
      method,
    })
    if (!active()) throw new InferenceRequestError('stale-operation')
    return result
  }

  async function save(path: string, body: unknown, options: SaveOptions = {}): Promise<boolean> {
    const origin = options.source ?? source
    if (!canConfigure || !active() || busyOperation.current !== null || pendingId.current) return false
    if (!origin || origin.connectionScope !== connectionScope || origin.base !== getApiBase()
      || origin.view.ownerId !== renderedIdentity.ownerId || origin.view.rootId !== view?.rootId) {
      const message = inferenceError(new InferenceRequestError('stale-operation'), copy.current.locale)
      setError(message)
      options.onError?.(message)
      return false
    }
    const identity = renderedIdentity
    busyOperation.current = identity.epoch
    setBusy(true)
    setError('')
    try {
      const prepared = await request<Prepared>(path, body)
      if (!current(identity)) return false
      // Review must not silently turn an old editor into a plan against newer data.
      if (prepared.baseRevision !== origin.view.revision)
        throw new InferenceRequestError('revision-conflict')
      const mutationId = crypto.randomUUID()
      // Persist only the receipt ID before submission. No secret/capsule/body is stored in the browser.
      try {
        remember(identity, mutationId)
      } catch {
        throw new InferenceRequestError('receipt-storage-unavailable')
      }
      const result = await applyInferenceChange(apiFetch, {
        ownerId: identity.ownerId,
        prepared: prepared.prepared,
        mutationId,
      })
      if (result.status === 'commit-unknown') throw new InferenceRequestError('outcome-unknown')
      if (result.status === 'committed') forgetProvedReceipt(identity)
      else remember(identity, null)
      if (!current(identity)) return result.status === 'committed'
      if (result.status !== 'committed')
        throw new InferenceRequestError(
          result.code ?? (result.status === 'conflict' ? 'conflict' : 'unavailable')
        )
      options.onBindings?.(prepared.bindings ?? {})
      options.onWarnings?.(Array.isArray(prepared.warnings) ? prepared.warnings : [])
      const committed = await load(identity.ownerId)
      if (committed && result.receipt?.graphRevision === committed.view.revision)
        options.onCommitted?.(committed)
      return true
    } catch (failure) {
      if (current(identity)) {
        const message = inferenceError(failure, copy.current.locale)
        setError(message)
        options.onError?.(message, failure instanceof InferenceRequestError ? failure.code : undefined)
      }
      return false
    } finally {
      if (current(identity) && busyOperation.current === identity.epoch) {
        busyOperation.current = null
        setBusy(false)
      }
    }
  }
  function savePlan(plan: InferencePlan, options: PlanSaveOptions = {}) {
    const origin = options.source ?? source
    const bindings = options.bindings ?? (origin ? resourceBindings(origin.view) : {})
    return save('/plan', { plan, bindings }, { ...options, source: origin ?? undefined })
  }
  async function queryPending() {
    if (!active() || !pendingId.current || busyOperation.current !== null) return
    const identity = renderedIdentity
    busyOperation.current = identity.epoch
    setBusy(true)
    setError('')
    try {
      const receipt = await request<unknown>(
        `/mutation?mutationId=${encodeURIComponent(pendingId.current)}`
      )
      if (!current(identity)) return
      if (!receipt) {
        setError(copy.current.t("尚未查到保存回执；结果仍未确认，请稍后再次查询。"))
        return
      }
      forgetProvedReceipt(identity)
      await load(identity.ownerId)
    } catch (failure) {
      if (current(identity)) setError(inferenceError(failure, copy.current.locale))
    } finally {
      if (current(identity) && busyOperation.current === identity.epoch) {
        busyOperation.current = null
        setBusy(false)
      }
    }
  }
  async function action<T>(
    path: string,
    body: unknown,
    describe: (failure: unknown, locale: 'zh-CN' | 'en') => string = inferenceError,
    onError?: (message: string) => void
  ): Promise<T | undefined> {
    if (!canConfigure || !active() || busyOperation.current !== null || pendingId.current) return undefined
    const identity = renderedIdentity
    busyOperation.current = identity.epoch
    setBusy(true)
    setError('')
    try {
      const result = await request<T>(path, body)
      if (!current(identity)) return undefined
      await load(identity.ownerId)
      return result
    } catch (failure) {
      if (current(identity)) {
        const message = describe(failure, copy.current.locale)
        setError(message)
        onError?.(message)
      }
      return undefined
    } finally {
      if (current(identity) && busyOperation.current === identity.epoch) {
        busyOperation.current = null
        setBusy(false)
      }
    }
  }
  function selectOwner(id: string) {
    if (!active() || busyOperation.current !== null || !owners.some((value) => value.id === id))
      return
    epoch.current++
    controller.current?.abort()
    owner.current = id
    setOwnerId(id)
    setObserved(null)
    setPending(null)
    pendingId.current = null
    void load(id)
  }
  return {
    owners,
    ownerId,
    setOwnerId: selectOwner,
    view,
    source,
    busy,
    error,
    /** Why the last read failed (`inferenceReadError`); `null` while reading or after a good read. */
    readError,
    setError: (message: string) => {
      if (active()) setError(message)
    },
    pending,
    /** Whether this identity may change the inference graph (`agent.configure`); reads stay available. */
    canConfigure,
    revisionEpoch: renderedIdentity.epoch,
    load: () => load(),
    save,
    savePlan,
    queryPending,
    request,
    action,
    active,
  }
}
export type InferenceManagement = ReturnType<typeof useInferenceManagement>
