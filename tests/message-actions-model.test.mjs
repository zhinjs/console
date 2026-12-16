import test from 'node:test'
import assert from 'node:assert/strict'
import { canRecallMessage, messagePlatformId, reactionOptions, recallFacts } from '../console-ui/src/pages/endpoint-detail/message-actions-model.mjs'

const kinds = {
  private: { quote: true, recall: { timeLimitSeconds: 120 } },
  group: { quote: true, recall: { timeLimitSeconds: 120 }, reaction: { emojis: [{ value: '76', label: '赞' }, { value: '66', label: '爱心' }, { value: '76' }, { value: ' ' }] } },
  channel: { quote: false },
}

test('recall and reactions are offered only where the Host says the kind has them', () => {
  assert.deepEqual(recallFacts(kinds, 'group'), { timeLimitSeconds: 120 })
  assert.equal(recallFacts(kinds, 'channel'), null)
  assert.equal(recallFacts(undefined, 'group'), null, 'an older Host without the facts offers no recall')
  assert.deepEqual(recallFacts({ group: { recall: {} } }, 'group'), {})
  assert.deepEqual(reactionOptions(kinds, 'group'), [{ value: '76', label: '赞' }, { value: '66', label: '爱心' }])
  assert.equal(reactionOptions(kinds, 'private'), null)
  assert.deepEqual(reactionOptions({ group: { reaction: {} } }, 'group'), [], 'no vocabulary: any emoji')
  assert.equal(reactionOptions(kinds, 'thread'), null)
})

test('a recall / reaction addresses the platform id; a local bubble without one has none', () => {
  assert.equal(messagePlatformId({ platformMessageId: 'p-1', messageId: 'm-1' }), 'p-1')
  assert.equal(messagePlatformId({ messageId: 'm-1', local: true }), 'm-1')
  assert.equal(messagePlatformId({ local: true }), '')
  assert.equal(messagePlatformId(null), '')
})

test('QQ recall rule: moderators recall their own at any time, members within the window', () => {
  const now = 1_000_000
  const base = { now, channelType: 'group', timeLimitSeconds: 120 }
  assert.equal(canRecallMessage({ ...base, own: true, timestamp: now - 60_000, selfRole: 'member' }), true)
  assert.equal(canRecallMessage({ ...base, own: true, timestamp: now - 121_000, selfRole: 'member' }), false)
  assert.equal(canRecallMessage({ ...base, own: true, timestamp: now - 121_000, selfRole: 'unknown' }), false)
  assert.equal(canRecallMessage({ ...base, own: true, timestamp: now - 3_600_000, selfRole: 'admin' }), true)
  assert.equal(canRecallMessage({ ...base, own: true, timestamp: now - 3_600_000, selfRole: 'owner' }), true)
  assert.equal(canRecallMessage({ ...base, channelType: 'private', own: true, timestamp: now - 121_000, selfRole: 'owner' }), false)
  assert.equal(canRecallMessage({ ...base, timeLimitSeconds: undefined, own: true, timestamp: 0, selfRole: 'member' }), true)
})

test('QQ recall rule: others only in a group, owner over admins and members, admin over members', () => {
  const base = { now: 1, timestamp: 0, channelType: 'group', own: false }
  assert.equal(canRecallMessage({ ...base, selfRole: 'owner', senderRole: 'admin' }), true)
  assert.equal(canRecallMessage({ ...base, selfRole: 'owner', senderRole: 'member' }), true)
  assert.equal(canRecallMessage({ ...base, selfRole: 'admin', senderRole: 'member' }), true)
  assert.equal(canRecallMessage({ ...base, selfRole: 'admin', senderRole: 'admin' }), false)
  assert.equal(canRecallMessage({ ...base, selfRole: 'admin', senderRole: 'owner' }), false)
  assert.equal(canRecallMessage({ ...base, selfRole: 'admin', senderRole: 'unknown' }), false)
  assert.equal(canRecallMessage({ ...base, selfRole: 'member', senderRole: 'member' }), false)
  assert.equal(canRecallMessage({ ...base, channelType: 'private', selfRole: 'owner', senderRole: 'member' }), false)
})
