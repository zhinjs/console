import assert from 'node:assert/strict'
import test from 'node:test'
import { applyReactionChange, reactionChips, reactionText, readMessageReactions, readReactionPush } from '../console-ui/src/pages/endpoint-detail/message-reactions-model.mjs'
import { readMessageHistory } from '../console-ui/src/pages/endpoint-detail/inbox-history-model.mjs'

test('history reactions are read defensively', () => {
  assert.deepEqual(readMessageReactions(undefined), [])
  assert.deepEqual(readMessageReactions([
    { emoji: '66', count: 3, actors: [{ id: 'a', name: 'Alice' }, { id: '' }, 'x'] },
    { emoji: '', count: 1, actors: [] },
    { emoji: '76', count: 0, actors: [] },
  ]), [{ emoji: '66', count: 3, actors: [{ id: 'a', name: 'Alice' }] }])
})

test('inbox.messages rows keep their reactions', () => {
  const [row] = readMessageHistory({ inboxEnabled: true, messages: [{
    id: 1, platformMessageId: 'm1', sender: { id: 'u' }, content: 'x', raw: null, timestamp: 1, channel: { id: '888', type: 'group' },
    reactions: [{ emoji: '66', count: 1, actors: [{ id: 'u' }] }],
  }] })
  assert.deepEqual(row.reactions, [{ emoji: '66', count: 1, actors: [{ id: 'u' }] }])
})

test('a change counts each person once per emoji and takes removals back', () => {
  let list = applyReactionChange(undefined, { reaction: '66', operation: 'added', actor: { id: 'a' } })
  list = applyReactionChange(list, { reaction: '66', operation: 'added', actor: { id: 'b', name: 'Bob' } })
  const same = applyReactionChange(list, { reaction: '66', operation: 'added', actor: { id: 'a' } })
  assert.equal(same, list)
  assert.deepEqual(list, [{ emoji: '66', count: 2, actors: [{ id: 'a' }, { id: 'b', name: 'Bob' }] }])
  list = applyReactionChange(list, { reaction: '66', operation: 'removed', actor: { id: 'a' } })
  assert.deepEqual(list, [{ emoji: '66', count: 1, actors: [{ id: 'b', name: 'Bob' }] }])
  // removing someone who never reacted changes nothing
  assert.equal(applyReactionChange(list, { reaction: '66', operation: 'removed', actor: { id: 'z' } }), list)
  list = applyReactionChange(list, { reaction: '66', operation: 'removed', actor: { id: 'b' } })
  assert.deepEqual(list, [])
})

test('a partial actor list still counts down for someone not listed', () => {
  const list = [{ emoji: '66', count: 30, actors: [{ id: 'a' }] }]
  assert.deepEqual(applyReactionChange(list, { reaction: '66', operation: 'removed', actor: { id: 'z' } }), [{ emoji: '66', count: 29, actors: [{ id: 'a' }] }])
})

test('chips mark the account\'s own reaction and name the others', () => {
  assert.deepEqual(reactionChips([{ emoji: '66', count: 2, actors: [{ id: 'bot' }, { id: 'b', name: 'Bob' }] }], 'bot'), [
    { emoji: '66', count: 2, mine: true, names: ['Bob'] },
  ])
})

test('reaction pushes are validated', () => {
  const push = { adapter: 'icqq', endpointKey: 'bot', channelType: 'group', channelId: '888', messageId: 'm1', reaction: '66', operation: 'added', actor: { id: 'a' }, conversation: { kind: 'group', id: '888' } }
  assert.deepEqual(readReactionPush(push), { adapter: 'icqq', endpointKey: 'bot', channelType: 'group', channelId: '888', messageId: 'm1', reaction: '66', operation: 'added', actor: { id: 'a' } })
  assert.equal(readReactionPush({ ...push, operation: 'toggled' }), null)
  assert.equal(readReactionPush({ ...push, messageId: '' }), null)
})

test('custom reaction values show as readable names', () => {
  assert.equal(reactionText('party_blob:123456789012345678'), ':party_blob:')
  assert.equal(reactionText('custom_emoji:5368324170671202286'), ':custom_emoji:')
  assert.equal(reactionText('partyparrot'), ':partyparrot:')
  assert.equal(reactionText('👍'), '👍')
  assert.equal(reactionText('76'), '76')
  assert.equal(reactionText('[#128077;]'), '[#128077;]')
})
