import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDeliveryTarget, readTargetFields, targetSceneKind } from '../console-ui/src/pages/schedule-delivery-target.mjs'

// Shape the Host stores and lists as `context.target` (zhinjs/zhin normalizeImDeliveryTarget):
// canonical `scene.kind`, no `sceneType`.
const hostTarget = (kind, extra = {}) => ({
  channel: 'im',
  scene: { platform: 'qq', endpointKey: 'bot1', sceneId: '42', kind, ...extra.scene },
  ...extra.top,
})

test('editor reads the Host scene.kind instead of falling back to group', () => {
  for (const kind of ['private', 'channel', 'group']) {
    assert.deepEqual(readTargetFields(hostTarget(kind)), { platform: 'qq', accountId: 'bot1', sceneType: kind, sceneId: '42' })
  }
  assert.equal(targetSceneKind(hostTarget('private')), 'private')
})

test('legacy Console target fields still read', () => {
  assert.equal(readTargetFields({ platform: 'qq', botId: 'b', sceneType: 'private', sceneId: '7' }).sceneType, 'private')
  assert.equal(readTargetFields({ scene: { sceneType: 'channel' } }).sceneType, 'channel')
  assert.deepEqual(readTargetFields('qq:bot1:private:9:x'), { platform: 'qq', accountId: 'bot1', sceneType: 'private', sceneId: '9:x' })
  assert.equal(readTargetFields({ scene: { platform: 'qq' } }).sceneType, 'group')
})

test('saving an unchanged private target keeps it private', () => {
  const fields = readTargetFields(hostTarget('private'))
  const saved = buildDeliveryTarget(fields, hostTarget('private'))
  assert.equal(saved.scene.kind, 'private')
  assert.equal(saved.sceneType, 'private')
})

test('unchanged target keeps parent, sender, thread and quote; a changed one drops them', () => {
  const original = hostTarget('channel', {
    scene: { senderId: 'u1', parent: { kind: 'guild', sceneId: 'g1' } },
    top: { threadId: 't1', quoteId: 'q1' },
  })
  const kept = buildDeliveryTarget(readTargetFields(original), original)
  assert.deepEqual(kept.scene.parent, { kind: 'guild', sceneId: 'g1' })
  assert.equal(kept.scene.senderId, 'u1')
  assert.equal(kept.threadId, 't1')
  assert.equal(kept.quoteId, 'q1')

  const moved = buildDeliveryTarget({ ...readTargetFields(original), sceneId: '43' }, original)
  assert.equal(moved.scene.parent, undefined)
  assert.equal(moved.scene.senderId, undefined)
  assert.equal(moved.threadId, undefined)
  assert.equal(moved.quoteId, undefined)
})

test('no delivery fields means no target', () => {
  assert.equal(buildDeliveryTarget({ platform: ' ', accountId: '', sceneType: 'group', sceneId: '' }), undefined)
})
