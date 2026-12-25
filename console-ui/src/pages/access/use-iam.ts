import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n'
import { apiFetch } from '../../utils/auth'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { IAM_MANAGE, IAM_RPC, readUsers, type IamUser } from './access-model.mjs'
import { iamAnswered, iamErrorKind, iamListReadable, iamUnanswered, readIamReply, type IamErrorKind } from './iam-request.mjs'

type Translate = (message: string, values?: readonly unknown[]) => string

let requestSequence = 0

/** Like the `/auth/*` calls: a request nobody answers ends as a lost connection (a write: outcome unknown). */
const TIMEOUT_MS = 15_000

async function send(type: string, payload: Record<string, unknown>, t: Translate): Promise<{ json: unknown; data: unknown }> {
  const response = await apiFetch('/api/console/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, type, requestId: ++requestSequence }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: unknown) => {
    // Every browser words a lost connection differently; the tag makes it one whatever it says.
    throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { details: { transport: 'network' } })
  })
  let json: unknown = null
  try { json = await response.json() } catch { json = null }
  return { json, data: readIamReply(response.status, json, t, response.headers.get('retry-after')) }
}

/**
 * One `iam.*` write. Rejects with `IamRequestError` (Host code preserved), or as an unknown outcome
 * when a 2xx is not the Host's answer (a proxy's HTML page). Listings go through `iamRead`.
 */
export async function iamRequest<T = unknown>(type: string, payload: Record<string, unknown>, t: Translate): Promise<T> {
  const { json, data } = await send(type, payload, t)
  if (!iamAnswered(json)) throw iamUnanswered(t('请求已发出，但没有收到可信的答复。请先核对当前状态，不要直接重试。'))
  return data as T
}

/** One `iam.*` listing. A reply without its list rejects: the readers would turn it into an empty list. */
export async function iamRead(type: string, payload: Record<string, unknown>, t: Translate): Promise<unknown> {
  const { data } = await send(type, payload, t)
  if (!iamListReadable(type, data)) throw new Error(t('没有读到数据：收到的不是 Host 的答复，可能来自中间的代理。可以重新读取。'))
  return data
}

export interface IamReadState<T> {
  data: T
  loading: boolean
  loaded: boolean
  error: string | null
  errorKind: IamErrorKind | null
  /** The failed request itself, for `StatusState` (keeps the Host code and Retry-After). */
  failure: unknown
  refresh: () => void
}

/** A listing not read yet, for the payload `key`. */
function unread<T>(key: string, data: T): Omit<IamReadState<T>, 'refresh'> & { key: string } {
  return { key, data, loading: true, loaded: false, error: null, errorKind: null, failure: null }
}

/**
 * Loads one `iam.*` listing; a failed refresh keeps the last good data. Another payload (a changed
 * filter) starts over: rows read for the previous one are never shown under it.
 */
export function useIamRead<T>(type: string, read: (payload: unknown) => T, initial: T, payload: Record<string, unknown> = {}): IamReadState<T> {
  const i18n = useI18n()
  const key = JSON.stringify(payload)
  const [stored, setState] = useState(() => unread(key, initial))
  // Until the load for a new payload starts, the stored state still belongs to the previous one.
  const { key: _key, ...state } = stored.key === key ? stored : unread(key, initial)
  const sequence = useRef(0)
  const readRef = useRef(read)
  readRef.current = read
  const initialRef = useRef(initial)
  const load = useCallback(() => {
    const request = ++sequence.current
    setState(previous => previous.key === key ? { ...previous, loading: true } : unread(key, initialRef.current))
    iamRead(type, JSON.parse(key) as Record<string, unknown>, i18n.t).then(reply => {
      if (request !== sequence.current) return
      setState({ key, data: readRef.current(reply), loading: false, loaded: true, error: null, errorKind: null, failure: null })
    }, (error: unknown) => {
      if (request !== sequence.current) return
      setState(previous => ({ ...previous, loading: false, error: error instanceof Error ? error.message : String(error), errorKind: iamErrorKind(error), failure: error }))
    })
  }, [type, key, i18n])
  useEffect(() => {
    load()
    return () => { sequence.current += 1 }
  }, [load])
  return { ...state, refresh: load }
}

const EMPTY_USERS: IamUser[] = []

export function useIamUsers(): IamReadState<IamUser[]> {
  return useIamRead(IAM_RPC.USERS_LIST, readUsers, EMPTY_USERS)
}

/** Whether the signed-in principal may change access control (the Host decides in the end). */
export function useCanManageIam(): boolean {
  const access = useConsoleAccess()
  return hasConsolePermission(IAM_MANAGE, access)
}
