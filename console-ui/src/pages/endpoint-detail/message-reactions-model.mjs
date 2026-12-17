/**
 * Reactions shown under a message (QQ: a face and a count per emoji, yours highlighted).
 * History rows carry the Host's current set (`inbox.messages` `reactions`); `message.reaction`
 * pushes change it live. Each emoji keeps who reacted, so replaying the same change is harmless.
 */

const MAX_ACTORS = 20

function readActor(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id) return null
  return typeof value.name === 'string' && value.name ? { id: value.id, name: value.name } : { id: value.id }
}

/** `inbox.messages` row `reactions` → a clean list ([] for anything else). */
export function readMessageReactions(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const entry of value) {
    if (!entry || typeof entry.emoji !== 'string' || !entry.emoji) continue
    const actors = Array.isArray(entry.actors) ? entry.actors.map(readActor).filter(Boolean).slice(0, MAX_ACTORS) : []
    const count = Number.isSafeInteger(entry.count) && entry.count > 0 ? Math.max(entry.count, actors.length) : actors.length
    if (count > 0) out.push({ emoji: entry.emoji, count, actors })
  }
  return out
}

/** One add / remove applied to a message's list; returns the same list when nothing changes. */
export function applyReactionChange(list, change) {
  const current = Array.isArray(list) ? list : []
  const actor = readActor(change?.actor)
  const index = current.findIndex((entry) => entry.emoji === change.reaction)
  const entry = index >= 0 ? current[index] : undefined
  if (change.operation === 'removed') {
    if (!entry) return current
    const known = actor ? entry.actors.some((item) => item.id === actor.id) : false
    // Someone not among the listed actors only counts down when the list is partial.
    if (actor && !known && entry.actors.length >= entry.count) return current
    const next = { emoji: entry.emoji, count: entry.count - 1, actors: known ? entry.actors.filter((item) => item.id !== actor.id) : entry.actors }
    return next.count > 0 ? current.map((item, i) => (i === index ? next : item)) : current.filter((_, i) => i !== index)
  }
  if (change.operation !== 'added') return current
  if (!entry) return [...current, { emoji: change.reaction, count: 1, actors: actor ? [actor] : [] }]
  if (actor && entry.actors.some((item) => item.id === actor.id)) return current
  const next = {
    emoji: entry.emoji,
    count: entry.count + 1,
    actors: actor && entry.actors.length < MAX_ACTORS ? [...entry.actors, actor] : entry.actors,
  }
  return current.map((item, i) => (i === index ? next : item))
}

/** What the chips show: emoji, count, whether the account reacted, and the names behind it. */
export function reactionChips(list, selfId) {
  const self = selfId == null ? '' : String(selfId)
  return (Array.isArray(list) ? list : []).map((entry) => ({
    emoji: entry.emoji,
    count: entry.count,
    mine: self !== '' && entry.actors.some((actor) => actor.id === self),
    names: entry.actors.map((actor) => (actor.id === self ? null : actor.name || actor.id)).filter(Boolean),
  }))
}

/** A `message.reaction` push → the change, or null when malformed. */
export function readReactionPush(data) {
  if (!data || typeof data !== 'object') return null
  const { adapter, endpointKey, channelType, channelId, messageId, reaction, operation } = data
  if (![adapter, endpointKey, channelType, channelId, messageId, reaction].every((value) => typeof value === 'string' && value)) return null
  if (operation !== 'added' && operation !== 'removed') return null
  const actor = readActor(data.actor)
  const parent = data.conversation && typeof data.conversation === 'object' && data.conversation.parent
    && typeof data.conversation.parent.kind === 'string' && typeof data.conversation.parent.id === 'string'
    ? { kind: data.conversation.parent.kind, id: data.conversation.parent.id }
    : undefined
  return {
    adapter, endpointKey, channelType, channelId, messageId, reaction, operation,
    ...(actor ? { actor } : {}),
    ...(parent ? { parent } : {}),
  }
}

/**
 * Readable text for a reaction value that is not a Unicode emoji: Discord custom emoji arrive as
 * `name:id`, Telegram custom emoji as `custom_emoji:<id>`, Slack / Lark custom names as bare words.
 * These show as `:name:`; anything else (emoji, QQ face ids) is returned unchanged.
 */
export function reactionText(value) {
  const text = String(value ?? '')
  if (/^custom_emoji:\d+$/u.test(text)) return ':custom_emoji:'
  const discord = /^([\w~-]{2,32}):\d{15,21}$/u.exec(text)
  if (discord) return `:${discord[1]}:`
  if (/^[A-Za-z][\w+-]*$/u.test(text) && text.length > 1) return `:${text}:`
  return text
}
