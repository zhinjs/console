import type { ConsoleOnboardingState } from '../../contracts/console-auth'

export const SANDBOX_VISITED_STORAGE_KEY: string
export const SANDBOX_MESSAGED_STORAGE_KEY: string

export const SANDBOX_PACKAGE: string
export function installsOnlySandbox(packages: readonly string[]): boolean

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
  /** `false` once the endpoint list is known to have no Sandbox; `undefined` when unknown. */
  sandboxInstalled?: boolean
  aiConfigured?: boolean
  /** Online real channels; `undefined` when the endpoint list is unknown (saved progress is used). */
  onlineChannelCount?: number
  installedAdapters?: readonly string[]
  /** State of the live AI read while it has no answer; omit to use the saved progress. */
  aiRead?: OnboardingUnresolved
  /** Same for the endpoint list, which decides the Sandbox and channel steps. */
  channelsRead?: OnboardingUnresolved
}

export type OnboardingUnresolved = 'loading' | 'failed'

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
  /** Whether the step is done is not known: its live read is pending or failed. */
  unresolved?: OnboardingUnresolved
  /** Sandbox step only: the Sandbox adapter is missing, so there is no page to open yet. */
  needsInstall?: boolean
  onlineChannelCount?: number
}

export interface OnboardingProgressSummary {
  steps: OnboardingStepItem[]
  completedCount: number
  totalCount: number
  progressPercent: number
  allDone: boolean
  nextStepId: OnboardingStepId | null
  /** `failed` when any step is unresolved by a failed read, else `loading` while one is pending. */
  unresolved?: OnboardingUnresolved
}

export function hasConfiguredAiModel(inferencePayload: unknown, bindingsPayload?: unknown): boolean
export function summarizeLiveChannels(endpoints: unknown): {
  onlineChannelCount: number
  installedAdapters: string[]
  sandboxInstalled: boolean
  sandboxMessageCount: number | null
}
export function buildOnboardingSteps(
  onboardingState: ConsoleOnboardingState | null | undefined,
  live?: OnboardingLiveStatus,
): OnboardingProgressSummary
