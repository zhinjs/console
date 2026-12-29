import type { Owner } from './inference/model.mjs'

export type AgentAvailability = 'installed' | 'not-installed'

export type AiHubViewId =
  | 'config'
  | 'usage'
  | 'advanced'
  | 'replay'
  | 'workrooms'
  | 'personal'
  | 'skills'
  | 'workbench'

export function classifyAgentAvailability(
  reply: { status?: number; body?: unknown } | null | undefined,
  locale?: 'zh-CN' | 'en',
): AgentAvailability

export function probeAgentAvailability(
  fetchFn: typeof globalThis.fetch,
  signal?: AbortSignal,
  locale?: 'zh-CN' | 'en',
  options?: { requireAnswer?: boolean; onOwners?: (owners: Owner[]) => void },
): Promise<AgentAvailability>

export function resolveAiHubView(params: URLSearchParams): AiHubViewId

export function aiHubViewParams(
  current: URLSearchParams,
  nextView: AiHubViewId,
  extra?: { tab?: string; account?: string; purpose?: string },
): URLSearchParams
