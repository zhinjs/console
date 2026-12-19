import type { ConsoleOnboardingState } from '../../contracts/console-auth'

export const SANDBOX_VISITED_STORAGE_KEY: string
export const SANDBOX_MESSAGED_STORAGE_KEY: string

export interface PopularChannel {
  readonly id: string
  readonly label: string
  readonly packageName: string
  readonly hint: string
}

export const POPULAR_CHANNELS: readonly PopularChannel[]

export interface OnboardingLiveStatus {
  /** The Sandbox was opened from an onboarding card (counts only when `sandboxMessageCount` is `null`). */
  sandboxVisited?: boolean
  /** A Sandbox message was seen earlier (remembered across Host restarts). */
  sandboxMessaged?: boolean
  /** Messages the Sandbox received; `null` when the Host reports none, `undefined` before loading. */
  sandboxMessageCount?: number | null
  aiConfigured?: boolean
  /** Online real channels; `undefined` when the endpoint list is unknown (saved progress is used). */
  onlineChannelCount?: number
  installedAdapters?: readonly string[]
}

export type OnboardingStepId = 'sandbox' | 'ai' | 'channel'

export interface OnboardingStepItem {
  id: OnboardingStepId
  stepNumber: 1 | 2 | 3
  tone: 1 | 2 | 3
  title: string
  description: string
  to: string
  cta: string
  done: boolean
  skipped: boolean
  optional: boolean
  liveDetected: boolean
  onlineChannelCount?: number
}

export interface OnboardingProgressSummary {
  steps: OnboardingStepItem[]
  completedCount: number
  totalCount: number
  progressPercent: number
  allDone: boolean
  nextStepId: OnboardingStepId | null
}

export function hasConfiguredAiModel(inferencePayload: unknown, bindingsPayload?: unknown): boolean
export function summarizeLiveChannels(endpoints: unknown): {
  onlineChannelCount: number
  installedAdapters: string[]
  sandboxMessageCount: number | null
}
export function buildOnboardingSteps(
  onboardingState: ConsoleOnboardingState | null | undefined,
  live?: OnboardingLiveStatus,
): OnboardingProgressSummary
