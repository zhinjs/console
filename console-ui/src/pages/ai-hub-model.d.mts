export type AgentAvailability = 'installed' | 'not-installed'

export function classifyAgentAvailability(
  reply: { status?: number; body?: unknown } | null | undefined,
  locale?: 'zh-CN' | 'en',
): AgentAvailability

export function probeAgentAvailability(
  fetchFn: typeof globalThis.fetch,
  signal?: AbortSignal,
  locale?: 'zh-CN' | 'en',
): Promise<AgentAvailability>
