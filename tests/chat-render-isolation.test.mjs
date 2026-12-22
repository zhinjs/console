import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { keepEqualFields, keepEqualMap, sameFields } from '../console-ui/src/pages/endpoint-detail/stable-value-model.mjs'

const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

test('a polled account record keeps the identity of the parts that did not change', () => {
  const previous = { name: 'bot', connected: true, endpoint: { adapter: 'icqq', id: '1' }, kinds: { group: { quote: true } } }
  const same = keepEqualFields(previous, { name: 'bot', connected: false, endpoint: { adapter: 'icqq', id: '1' }, kinds: { group: { quote: true } } })
  assert.equal(same.endpoint, previous.endpoint)
  assert.equal(same.kinds, previous.kinds)
  assert.equal(same.connected, false)
  const changed = keepEqualFields(previous, { ...previous, kinds: { group: { quote: false } } })
  assert.deepEqual(changed.kinds, { group: { quote: false } })
  const first = { name: 'bot' }
  assert.equal(keepEqualFields(null, first), first)
})

test('an index rebuilt with the same entries is the previous one', () => {
  const previous = new Map([['1', 'a'], ['2', 'b']])
  assert.equal(keepEqualMap(previous, new Map([['2', 'b'], ['1', 'a']])), previous)
  for (const next of [new Map([['1', 'a']]), new Map([['1', 'a'], ['2', 'c']]), new Map([['1', 'a'], ['3', 'b']])]) assert.equal(keepEqualMap(previous, next), next)
})

test('conversation entries compare by content', () => {
  assert.equal(sameFields({ id: '1', unreadCount: 0 }, { id: '1', unreadCount: 0 }), true)
  assert.equal(sameFields({ id: '1', unreadCount: 0 }, { id: '1', unreadCount: 1 }), false)
  assert.equal(sameFields({ id: '1', pinned: undefined }, { id: '1', name: undefined }), false)
})

test('typing in the composer renders no message row, member or conversation again', () => {
  const page = read('pages/endpoint-detail/index.tsx')
  for (const [file, name] of [['ChatMessageListItem', 'ChatMessageListItem'], ['MemberPanel', 'MemberPanel'], ['ConversationSidebar', 'ConversationSidebar']]) {
    assert.match(read(`pages/endpoint-detail/${file}.tsx`), new RegExp(`export const ${name} = memo\\(`))
    // An inline function or object prop is new on every render and would undo the memo.
    const start = page.indexOf(`<${name}\n`)
    assert.ok(start > 0, name)
    assert.doesNotMatch(page.slice(start, page.indexOf('/>', start)), /=\{(?:\(|\{|async|\[)(?![^}\n]*\|\|)[^\n]*(?:=>|:)/u, `${name} gets no inline function or object`)
  }
  assert.match(read('components/toast.tsx'), /<ToastContext\.Provider value=\{value\}>/, 'showing a notice does not render every row that can show one')
})
