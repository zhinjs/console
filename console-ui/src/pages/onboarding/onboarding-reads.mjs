/**
 * The live reads behind the「开始使用」progress. A Host that cannot answer (older version, AI not
 * installed, no permission) is told apart from a read that failed: only the former may fall back to
 * the saved progress, the latter says nothing about what the user has done.
 */
import { serverCodeOf, statusFromError } from '../../components/status-state-model.mjs'
import { readFailureKind } from '../../utils/read-error.mjs'
import { classifyAgentAvailability } from '../ai-hub-model.mjs'

/** A Host that never answers counts as a failed read after this long. */
export const ONBOARDING_READ_TIMEOUT_MS = 10_000

/** True when the Host answered that it does not offer this read, so the saved progress is used. */
export function onboardingReadUnavailable(error) {
  const status = Number(error?.details?.httpStatus)
  if (status === 404 || status === 405 || status === 501) return true
  // A server error is a failure whatever its text says; only an explicit code means「not offered」.
  if (status >= 500) return serverCodeOf(error) === 'unsupported' || serverCodeOf(error) === 'not_installed'
  // An ended session (401) is `error` here, not `forbidden`.
  return ['unsupported', 'not-installed', 'forbidden'].includes(readFailureKind(error))
}

/**
 * Reads one REST endpoint about the AI configuration. Resolves with the body, or `null` when the
 * Host does not offer it; rejects (with `details` for `statusFromError`) when the read failed.
 */
export async function readOnboardingAi(fetchFn, path, signal) {
  const limit = AbortSignal.timeout(ONBOARDING_READ_TIMEOUT_MS)
  let response
  let body
  try {
    response = await fetchFn(path, { cache: 'no-store', signal: AbortSignal.any([signal, limit]) })
    body = await response.json().catch(error => { if (limit.aborted || signal.aborted) throw error })
  } catch (error) {
    throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), {
      details: { transport: limit.aborted ? 'timeout' : 'network' },
    })
  }
  if (classifyAgentAvailability({ status: response.status, body }) === 'not-installed') return null
  const answered = body !== null && typeof body === 'object'
  if (response.ok && answered && body.success !== false) return body
  const error = Object.assign(new Error(typeof body?.error === 'string' && body.error ? body.error : `HTTP ${response.status}`), {
    details: {
      httpStatus: response.status,
      ...(typeof body?.code === 'string' && body.code ? { serverCode: body.code } : {}),
      ...(response.ok && !answered ? { transport: 'invalid-response' } : {}),
    },
  })
  if (onboardingReadUnavailable(error)) return null
  throw error
}

/** The kinds that say more than「读取失败」about a failed read; all of them offer 重试. */
const FAILURE_KINDS = new Set(['instance-unavailable', 'database-busy', 'disconnected'])

/**
 * How to show a failed read: its `StatusState` kind, and whether the Host gave no usable answer. The
 * read was already judged a failure, so a kind guessed from its text (无权限, 未安装) does not apply.
 */
export function onboardingReadFailure(error) {
  const { kind } = statusFromError(error)
  return { kind: FAILURE_KINDS.has(kind) ? kind : 'error', noAnswer: kind === 'unknown' || kind === 'disconnected' }
}
