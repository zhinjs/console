/**
 * Per-account choices about the conversation list, kept in this browser (like QQ's 置顶 and
 * 从消息列表删除): pinned conversations come first; a removed one leaves the list until a newer
 * message arrives, it is searched for, or it is the open conversation. Nothing is sent to the Host.
 */

const STORAGE_PREFIX = 'zhin_conv_prefs'

/** @returns {{ pinned: string[], hidden: Record<string, number> }} */
export function emptyConversationPrefs() {
  return { pinned: [], hidden: {} }
}

/** Reads stored prefs defensively: anything malformed falls back to empty. */
export function parseConversationPrefs(raw) {
  const prefs = emptyConversationPrefs()
  if (typeof raw !== 'string' || !raw) return prefs
  let value
  try { value = JSON.parse(raw) } catch { return prefs }
  if (!value || typeof value !== 'object') return prefs
  if (Array.isArray(value.pinned)) prefs.pinned = [...new Set(value.pinned.filter(key => typeof key === 'string' && key))]
  if (value.hidden && typeof value.hidden === 'object' && !Array.isArray(value.hidden)) {
    for (const [key, at] of Object.entries(value.hidden)) if (typeof at === 'number' && Number.isFinite(at)) prefs.hidden[key] = at
  }
  return prefs
}

export function conversationPrefsKey(apiBase, adapter, endpointId) {
  return `${STORAGE_PREFIX}:${encodeURIComponent(apiBase)}:${JSON.stringify([adapter, endpointId])}`
}

export function togglePinned(prefs, key) {
  const pinned = prefs.pinned.includes(key) ? prefs.pinned.filter(item => item !== key) : [key, ...prefs.pinned]
  return { ...prefs, pinned }
}

/** Removes a conversation from the list (as of `at`); pinning it is dropped too. */
export function hideConversation(prefs, key, at) {
  return { pinned: prefs.pinned.filter(item => item !== key), hidden: { ...prefs.hidden, [key]: at } }
}

/**
 * The list as shown: removed conversations left out (unless searching, open, or newer than their
 * removal), pinned ones first in pin order, the rest in their given order. Entries get `pinned`.
 */
export function applyConversationPrefs(entries, prefs, { keyOf, searching = false, openKey = null }) {
  const pinnedRank = new Map(prefs.pinned.map((key, index) => [key, index]))
  const visible = []
  for (const entry of entries) {
    const key = keyOf(entry)
    const hiddenAt = prefs.hidden[key]
    if (hiddenAt !== undefined && !searching && key !== openKey && !((entry.lastMessageAt ?? 0) > hiddenAt)) continue
    visible.push(pinnedRank.has(key) ? { ...entry, pinned: true } : entry)
  }
  const pinned = visible.filter(entry => entry.pinned).sort((a, b) => pinnedRank.get(keyOf(a)) - pinnedRank.get(keyOf(b)))
  return [...pinned, ...visible.filter(entry => !entry.pinned)]
}

export function readConversationPrefs(apiBase, adapter, endpointId) {
  if (typeof localStorage === 'undefined') return emptyConversationPrefs()
  try { return parseConversationPrefs(localStorage.getItem(conversationPrefsKey(apiBase, adapter, endpointId))) } catch { return emptyConversationPrefs() }
}

export function writeConversationPrefs(apiBase, adapter, endpointId, prefs) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(conversationPrefsKey(apiBase, adapter, endpointId), JSON.stringify(prefs)) } catch { /* storage full or blocked: the choice lasts this session only */ }
}
