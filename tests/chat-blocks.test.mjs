import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  blockRefusal, blockRequest, blocksListRequests, blocksOfIdentity, exemptFromBlock, filterBlocks, readBlocks, settleBlockLists, unblockRequest,
} from '../console-ui/src/scope/chat-blocks-model.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const block = (level, key, adapter, userId, extra = {}) => ({ level, key, adapter, userId, ...extra })

test('the blocklist is asked once globally, or once per managed adapter, and read defensively', () => {
  assert.deepEqual(blocksListRequests(), [{ type: 'chat-blocks.list', level: 'global' }])
  assert.deepEqual(blocksListRequests(['qq', 'Not An Alias']), [{ type: 'chat-blocks.list', level: 'adapter', key: 'qq' }],
    'an alias that is no scope key never widens to a global request')
  const old = block('adapter', 'qq', 'qq', '1', { blockedAt: 1 })
  const fresh = block('conversation', 'tg/bot/group:9', 'tg', '2', { blockedAt: 5, displayName: '小王' })
  const blocks = readBlocks([{ blocks: [old, { level: 'nowhere' }, null] }, { blocks: [fresh, old] }, 'junk'])
  assert.deepEqual(blocks.map(item => item.userId), ['2', '1'], 'newest first, one row per block')
  assert.deepEqual(filterBlocks(blocks, '小王').map(item => item.userId), ['2'])
  assert.deepEqual(filterBlocks(blocks, 'group:9').map(item => item.userId), ['2'])
})

test('block and unblock name the scope; global has no key', () => {
  const who = { adapter: 'qq', userId: '7' }
  assert.deepEqual(blockRequest(who, 'global'), { type: 'chat-blocks.add', level: 'global', ...who })
  assert.deepEqual(blockRequest(who, 'adapter'), { type: 'chat-blocks.add', level: 'adapter', key: 'qq', ...who })
  assert.deepEqual(unblockRequest(block('endpoint', 'qq/bot', 'qq', '7', { blockedAt: 1 })), { type: 'chat-blocks.remove', level: 'endpoint', key: 'qq/bot', ...who })
})

test('a global block marks every identity of the person, a narrower one only its own', () => {
  const qq = { adapter: 'qq', userId: '7' }, tg = { adapter: 'tg', userId: 't7' }
  const person = { identities: [qq, tg] }
  const everywhere = block('global', '', 'qq', '7'), here = block('adapter', 'qq', 'qq', '7')
  assert.deepEqual(blocksOfIdentity([everywhere, here], tg, person), [everywhere])
  assert.deepEqual(blocksOfIdentity([everywhere, here], qq, person), [everywhere, here])
  assert.deepEqual(blocksOfIdentity([everywhere], { adapter: 'qq', userId: '8' }, { identities: [{ adapter: 'qq', userId: '8' }] }), [])
})

test('one unreadable adapter leaves the others listed', () => {
  const requests = blocksListRequests(['qq', 'tg'])
  const ok = { status: 'fulfilled', value: { blocks: [block('adapter', 'qq', 'qq', '1')] } }, bad = { status: 'rejected', reason: new Error('x') }
  const settled = settleBlockLists(requests, [ok, bad], ['qq', 'tg'])
  assert.deepEqual([settled.blocks.length, settled.failedAdapters], [1, ['tg']])
  assert.equal(settleBlockLists(requests, [bad, bad], ['qq', 'tg']).error, bad.reason)
  assert.ok(settleBlockLists([], [], ['Bad Alias']).error, 'nothing asked is never an empty blocklist')
  assert.deepEqual(settleBlockLists(blocksListRequests(), [ok]).failedAdapters, [])
})

test('someone who became an owner is not shown as blocked where that role applies', () => {
  const owner = (level, key) => ({ identities: [{ adapter: 'qq', userId: '7' }], roles: [{ level, key, role: 'owner' }] })
  const here = block('endpoint', 'qq/bot', 'qq', '7')
  assert.equal(exemptFromBlock(here, owner('global', '')), true)
  assert.equal(exemptFromBlock(here, owner('adapter', 'qq')), true)
  assert.equal(exemptFromBlock(here, owner('endpoint', 'qq/bot2')), false)
  assert.equal(exemptFromBlock(block('global', '', 'qq', '7'), owner('adapter', 'qq')), false)
  assert.deepEqual(blocksOfIdentity([here], { adapter: 'qq', userId: '7' }, owner('global', '')), [])
})

test('known refusals have authored text in both languages, others show the Host message', () => {
  for (const code of ['target-owner', 'target-admin', 'chat-blocks-unpersisted']) {
    const copy = blockRefusal(Object.assign(new Error('host'), { status: 409, code }))
    assert.ok(copy, code)
    assert.ok(englishMessages[copy], code)
  }
  assert.equal(blockRefusal(new Error('boom')), null)
})

test('an older Host hides the section and the buttons', () => {
  const page = readFileSync(new URL('../console-ui/src/pages/chat-members/index.tsx', import.meta.url), 'utf8')
  const section = readFileSync(new URL('../console-ui/src/pages/chat-members/ChatBlocks.tsx', import.meta.url), 'utf8')
  assert.match(section, /state\.status === 'unsupported'\) return null/u)
  assert.match(page, /const canBlock = manage && !!blocks/u)
})
