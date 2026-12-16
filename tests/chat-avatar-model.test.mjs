import test from 'node:test'
import assert from 'node:assert/strict'
import { conversationAvatarUrl, groupAvatarUrl, safeAvatarUrl, userAvatarUrl, usesQqNumbers } from '../console-ui/src/pages/endpoint-detail/chat-avatar-model.mjs'

test('QQ-number adapters get qlogo pictures for users and groups', () => {
  for (const adapter of ['icqq', '@zhin.js/adapter-icqq', 'milky', 'onebot11', 'napcat']) assert.equal(usesQqNumbers(adapter), true, adapter)
  assert.equal(userAvatarUrl('icqq', '1659488338'), 'https://q1.qlogo.cn/g?b=qq&nk=1659488338&s=100')
  assert.equal(groupAvatarUrl('icqq', 123456789), 'https://p.qlogo.cn/gh/123456789/123456789/100')
  assert.equal(conversationAvatarUrl('icqq', 'private', '10001'), 'https://q1.qlogo.cn/g?b=qq&nk=10001&s=100')
  assert.equal(conversationAvatarUrl('icqq', 'group', '10001'), 'https://p.qlogo.cn/gh/10001/10001/100')
  assert.equal(conversationAvatarUrl('icqq', 'channel', '10001'), null)
})

test('other platforms, QQ official bots and non-numeric ids fall back to initials', () => {
  assert.equal(usesQqNumbers('qq'), false, 'QQ official bots address users by openid')
  assert.equal(userAvatarUrl('qq', '1659488338'), null)
  assert.equal(userAvatarUrl('telegram', '1659488338'), null)
  assert.equal(userAvatarUrl('icqq', 'self'), null)
  assert.equal(userAvatarUrl('icqq', '0123'), null)
  assert.equal(userAvatarUrl('icqq', ''), null)
})

test('a picture the Host sends wins, and only http(s) addresses are used', () => {
  assert.equal(userAvatarUrl('telegram', 'u1', 'https://cdn.example/u1.png'), 'https://cdn.example/u1.png')
  assert.equal(userAvatarUrl('icqq', '10001', 'javascript:alert(1)'), 'https://q1.qlogo.cn/g?b=qq&nk=10001&s=100')
  assert.equal(safeAvatarUrl('data:image/png;base64,AAAA'), null)
  assert.equal(safeAvatarUrl(' http://a.example/x.png '), 'http://a.example/x.png')
})
