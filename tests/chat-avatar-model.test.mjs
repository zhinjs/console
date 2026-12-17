import test from 'node:test'
import assert from 'node:assert/strict'
import { conversationAvatarUrl, groupAvatarUrl, knownAvatarIndex, memberAvatarOf, safeAvatarUrl, userAvatarUrl, usesQqFaces, usesQqNumbers } from '../console-ui/src/pages/endpoint-detail/chat-avatar-model.mjs'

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

test('Host-listed conversation pictures win over derived ones, channels included', () => {
  assert.equal(groupAvatarUrl('discord', 'g1', 'https://cdn.discordapp.com/icons/g1/x.png'), 'https://cdn.discordapp.com/icons/g1/x.png')
  assert.equal(groupAvatarUrl('icqq', '10001', 'https://cdn.example/g.png'), 'https://cdn.example/g.png')
  assert.equal(conversationAvatarUrl('kook', 'channel', 'c1', 'https://img.kookapp.cn/g.png'), 'https://img.kookapp.cn/g.png')
  assert.equal(conversationAvatarUrl('slack', 'private', 'U1', 'https://avatars.slack-edge.com/u.png'), 'https://avatars.slack-edge.com/u.png')
  assert.equal(conversationAvatarUrl('kook', 'channel', 'c1', 'javascript:x'), null)
})

test('member rows and message senders feed one userId -> picture index', () => {
  assert.equal(memberAvatarOf({ user: { id: 'u1', avatar: 'https://cdn.example/u1.png' } }), 'https://cdn.example/u1.png')
  assert.equal(memberAvatarOf({ id: 'u2', avatar: 'ftp://x' }), null)
  const index = knownAvatarIndex(
    [{ id: 'u1', avatar: 'https://cdn.example/m1.png' }, { user: { id: 'u3', avatar: 'https://cdn.example/m3.png' } }],
    [{ sender: { id: 'u1', avatar: 'https://cdn.example/s1.png' } }, { sender: { id: 'u2' } }, { sender: { id: 'u4', avatar: 'https://cdn.example/s4.png' } }],
  )
  assert.equal(index.get('u1'), 'https://cdn.example/s1.png', 'latest message picture wins')
  assert.equal(index.get('u2'), undefined)
  assert.equal(index.get('u3'), 'https://cdn.example/m3.png')
  assert.equal(index.get('u4'), 'https://cdn.example/s4.png')
})

test('QQ face ids draw as faces for QQ-number adapters and official QQ guild reactions', () => {
  for (const adapter of ['icqq', 'napcat', 'milky', 'qq', '@zhin.js/adapter-qq']) assert.equal(usesQqFaces(adapter), true, adapter)
  for (const adapter of ['telegram', 'slack', 'discord', '', null]) assert.equal(usesQqFaces(adapter), false, String(adapter))
})
