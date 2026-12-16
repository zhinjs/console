// 撤回 / 回应 on a chat message: what the account may do, read from the Host's per-kind facts
// (`endpoint.info` → `kinds[kind].recall` / `.reaction`) and the bot's role in the group.

/** Quick picks when the platform declares no reaction vocabulary (any emoji it accepts). */
export const DEFAULT_REACTIONS = Object.freeze(['👍', '❤️', '😂', '🎉', '👀', '🙏'].map(value => Object.freeze({ value })))

function kindFacts(kinds, channelType) {
  if (!kinds || typeof kinds !== 'object' || Array.isArray(kinds)) return undefined
  if (channelType !== 'private' && channelType !== 'group' && channelType !== 'channel') return undefined
  const facts = kinds[channelType]
  return facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : undefined
}

/** `{ timeLimitSeconds? }` where the Host says this kind can recall; `null` otherwise (older Hosts too). */
export function recallFacts(kinds, channelType) {
  const recall = kindFacts(kinds, channelType)?.recall
  if (!recall || typeof recall !== 'object') return null
  const limit = recall.timeLimitSeconds
  return typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? { timeLimitSeconds: limit } : {}
}

/** The reaction vocabulary where the Host says this kind has reactions; `null` otherwise. */
export function reactionOptions(kinds, channelType) {
  const reaction = kindFacts(kinds, channelType)?.reaction
  if (!reaction || typeof reaction !== 'object') return null
  const emojis = Array.isArray(reaction.emojis) ? reaction.emojis : []
  const options = []
  const seen = new Set()
  for (const item of emojis) {
    const value = typeof item?.value === 'string' ? item.value.trim() : ''
    if (!value || seen.has(value)) continue
    seen.add(value)
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : undefined
    options.push(label ? { value, label } : { value })
  }
  return options
}

/** The platform id a recall / reaction addresses; empty for local bubbles that have none. */
export function messagePlatformId(row) {
  if (!row || row.local && !row.messageId) return ''
  const id = row.platformMessageId || row.messageId || ''
  return typeof id === 'string' ? id.trim() : String(id)
}

const MODERATORS = new Set(['owner', 'admin'])

/**
 * QQ's rule. The account's own messages: always for a group owner / admin; within the platform's
 * window otherwise (no window declared = the platform decides). Others' messages: only in a group,
 * an owner over admins and members, an admin over plain members; an unknown role offers nothing.
 */
export function canRecallMessage({ own, timestamp, now, channelType, selfRole, senderRole, timeLimitSeconds }) {
  if (own) {
    if (channelType === 'group' && MODERATORS.has(selfRole)) return true
    if (typeof timeLimitSeconds !== 'number') return true
    return typeof timestamp === 'number' && now - timestamp <= timeLimitSeconds * 1000
  }
  if (channelType !== 'group') return false
  if (selfRole === 'owner') return senderRole === 'admin' || senderRole === 'member'
  if (selfRole === 'admin') return senderRole === 'member'
  return false
}
