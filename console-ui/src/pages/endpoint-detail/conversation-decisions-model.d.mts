import type { Locale } from '../../i18n/locale.mjs'
import type { ReplayEntry, ReplayRowView } from '../bot-replay-model.mjs'
import type { TraceTurn } from '../conversation-trace-model.mjs'

export const DECISIONS_QUERY_LIMIT: number

export interface ConversationDecisionSummary {
  view: ReplayRowView
  headline: string
  tags: string[]
  facts: string[]
  foldedLabels: string[]
  foldedCodes: string[]
}

export type ConversationTimelineItem =
  | { kind: 'turn'; at: number; key: string; turn: TraceTurn }
  | { kind: 'decision'; at: number; key: string; entry: ReplayEntry }

export function buildConversationDecisionsQuery(
  adapter: string,
  selection: { channelType: string; id: string },
  limit?: number,
): { platform: string; sceneId: string; limit: number }

export function describeDecisionSummary(entry: ReplayEntry, locale?: Locale): ConversationDecisionSummary

export function mergeTimelineItems(
  turns: readonly TraceTurn[],
  decisionEntries: readonly ReplayEntry[],
): ConversationTimelineItem[]
