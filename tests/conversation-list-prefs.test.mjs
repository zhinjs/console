import test from 'node:test'
import assert from 'node:assert/strict'
import { applyConversationPrefs, emptyConversationPrefs, hideConversation, parseConversationPrefs, togglePinned } from '../console-ui/src/pages/endpoint-detail/conversation-list-prefs.mjs'

const keyOf = entry => `${entry.channelType}:${entry.id}`
const entries = [
  { id: 'a', channelType: 'group', lastMessageAt: 300 },
  { id: 'b', channelType: 'group', lastMessageAt: 200 },
  { id: 'c', channelType: 'group', lastMessageAt: 100 },
]
const ids = list => list.map(entry => entry.id)

test('pinned conversations come first, most recently pinned on top; unpin restores the order', () => {
  let prefs = togglePinned(emptyConversationPrefs(), 'group:c')
  prefs = togglePinned(prefs, 'group:b')
  const shown = applyConversationPrefs(entries, prefs, { keyOf })
  assert.deepEqual(ids(shown), ['b', 'c', 'a'])
  assert.equal(shown[0].pinned, true)
  assert.equal(shown[2].pinned, undefined)
  assert.deepEqual(ids(applyConversationPrefs(entries, togglePinned(togglePinned(prefs, 'group:b'), 'group:c'), { keyOf })), ['a', 'b', 'c'])
})

test('a removed conversation stays out until a newer message, a search, or while it is open; removing unpins it', () => {
  const prefs = hideConversation(togglePinned(emptyConversationPrefs(), 'group:b'), 'group:b', 250)
  assert.deepEqual(prefs.pinned, [])
  assert.deepEqual(ids(applyConversationPrefs(entries, prefs, { keyOf })), ['a', 'c'])
  assert.deepEqual(ids(applyConversationPrefs(entries, prefs, { keyOf, searching: true })), ['a', 'b', 'c'])
  assert.deepEqual(ids(applyConversationPrefs(entries, prefs, { keyOf, openKey: 'group:b' })), ['a', 'b', 'c'])
  const newer = entries.map(entry => entry.id === 'b' ? { ...entry, lastMessageAt: 400 } : entry)
  assert.deepEqual(ids(applyConversationPrefs(newer, prefs, { keyOf })), ['a', 'b', 'c'])
})

test('stored prefs are read defensively', () => {
  assert.deepEqual(parseConversationPrefs('not json'), emptyConversationPrefs())
  assert.deepEqual(parseConversationPrefs(null), emptyConversationPrefs())
  assert.deepEqual(parseConversationPrefs(JSON.stringify({ pinned: ['x', 'x', 3, ''], hidden: { y: 5, z: 'no' } })), { pinned: ['x'], hidden: { y: 5 } })
})
