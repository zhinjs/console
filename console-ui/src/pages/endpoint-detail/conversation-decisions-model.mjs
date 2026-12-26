import { translate } from '../../i18n/locale.mjs'
import { ambientJudgeFacts, describeReplayRow } from '../bot-replay-model.mjs'

export const DECISIONS_QUERY_LIMIT = 30

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Build the RPC input for `plugin.root.decisions` scoped to one conversation. */
export function buildConversationDecisionsQuery(adapter, selection, limit = DECISIONS_QUERY_LIMIT) {
  return {
    platform: adapter,
    sceneId: `${selection.channelType}:${selection.id}`,
    limit,
  }
}

/**
 * Produce an operator-friendly summary for one folded decision entry inside the
 * conversation drawer (ambient silence, confidence, cooldown, observe-only, speak gate).
 */
export function describeDecisionSummary(entry, locale = 'zh-CN') {
  const row = entry.row
  const folded = Array.isArray(entry.folded) ? entry.folded : []
  const view = describeReplayRow(row, locale)
  const facts = ambientJudgeFacts(row, locale)
  const payload = isPlainObject(row.payload) ? row.payload : {}
  const t = (message, values) => translate(locale, message, values)

  const confidence = finiteNumber(payload.confidence) ?? finiteNumber(payload.score)
  const threshold = finiteNumber(payload.threshold)
  const isObserveOnly = payload.shadow === true
    || payload.observeOnly === true
    || payload.mode === 'shadow'
    || row.reason_code === 'ambient_shadow'
    || row.reason_code === 'control_read_only'
  const isCooldown = payload.cooldown === true
    || row.reason_code === 'ambient_cooldown'
    || row.reason_code === 'scene_event_rate_limited'

  const tags = []
  if (isObserveOnly) tags.push(t('仅观察模式'))
  if (isCooldown) tags.push(t('冷却中'))
  if (row.kind === 'speak_gate' && row.outcome !== 'allow') {
    tags.push(t('发言门槛拦截'))
  } else if (row.kind === 'ambient_decision' && row.outcome !== 'allow' && threshold !== null && confidence !== null && confidence < threshold) {
    tags.push(t('发言门槛拦截'))
  }

  let headline = view.reason
  if (row.kind === 'ambient_decision' && row.outcome !== 'allow') {
    if (confidence !== null) {
      headline = t('未插话 · 置信度 {0}', [confidence.toFixed(2)])
    } else if (isCooldown) {
      headline = t('冷却中')
    } else if (isObserveOnly) {
      headline = t('仅观察模式')
    }
  } else if (row.kind === 'speak_gate' && row.outcome !== 'allow') {
    headline = t('发言门槛拦截 · {0}', [view.reason])
  } else if (isCooldown && row.outcome !== 'allow') {
    headline = t('冷却中 · {0}', [view.reason])
  }

  const foldedLabels = folded.map(child => describeReplayRow(child, locale).kind)

  return {
    view,
    headline,
    tags,
    facts,
    foldedLabels,
    foldedCodes: folded.map(child => describeReplayRow(child, locale).code),
  }
}

/** Merge AI execution turns and folded decision entries in reverse chronological order. */
export function mergeTimelineItems(turns, decisionEntries) {
  const items = []
  for (const turn of Array.isArray(turns) ? turns : []) {
    items.push({ kind: 'turn', at: turn.started_at, key: `turn:${turn.turn_id}`, turn })
  }
  for (const entry of Array.isArray(decisionEntries) ? decisionEntries : []) {
    items.push({ kind: 'decision', at: entry.row.ts, key: `decision:${entry.row.id}`, entry })
  }
  items.sort((a, b) => b.at - a.at)
  return items
}
