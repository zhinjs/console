import type { AmbientJudgePolicy, Purposes, View } from './model.mjs'

export { profileSelectorLabel, profileSelectorLabels } from './model.mjs'

export const FOLLOW_CHAT_VALUE: '__follow_chat__'
export const UNSET_VALUE: '__unset__'

export interface MorePurposesSummary {
  summaryCustomized: boolean
  perceptionCustomized: boolean
  imageCustomized: boolean
  fallbacksCustomized: boolean
  ambientCustomized: boolean
  ambientProfile: string
  showAgents: boolean
  customizedAgents: number
  customizedCount: number
}

export function summarizeMorePurposes(
  purposes: Purposes | undefined | null,
  judgePolicy: AmbientJudgePolicy | undefined | null,
  agents?: ReadonlyArray<{ name: string; nickname?: string }>,
): MorePurposesSummary

export interface ModelCardStatus {
  tone: 'ready' | 'needs-login' | 'unavailable' | 'error'
  label: string
  needsLogin: boolean
}

export function modelCardStatus(
  view: View | undefined | null,
  accountId: string,
  profileId: string,
  locale?: 'zh-CN' | 'en',
): ModelCardStatus
