import type { StatusKind } from '../../components/status-state-model.mjs'

export const ONBOARDING_READ_TIMEOUT_MS: number
export function onboardingReadUnavailable(error: unknown): boolean
export function readOnboardingAi(
  fetchFn: (path: string, init: RequestInit) => Promise<Response>,
  path: string,
  signal: AbortSignal,
): Promise<unknown>
export function onboardingReadFailure(error: unknown): { kind: StatusKind; noAnswer: boolean }
