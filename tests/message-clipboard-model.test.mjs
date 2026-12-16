import test from 'node:test'
import assert from 'node:assert/strict'
import { copiedMessageFor, forgetCopiedMessage, rememberCopiedMessage } from '../console-ui/src/pages/endpoint-detail/message-clipboard-model.mjs'

test('pasting the text of a copied picture message brings its pictures back', () => {
  forgetCopiedMessage()
  rememberCopiedMessage('看这个[图片]', '看这个', [{ type: 'image', url: ' https://example.invalid/a.png ', name: 'a.png' }])
  assert.deepEqual(copiedMessageFor('看这个[图片]\r\n'), { plainText: '看这个', media: [{ type: 'image', url: 'https://example.invalid/a.png', name: 'a.png' }] })
  assert.equal(copiedMessageFor('别的文字'), null, 'other clipboard text pastes as text')
})

test('a copy without media, or with unusable addresses, forgets the previous one', () => {
  forgetCopiedMessage()
  rememberCopiedMessage('[图片]', '', [{ type: 'image', url: 'https://example.invalid/a.png', name: 'a' }])
  rememberCopiedMessage('纯文字', '纯文字', [])
  assert.equal(copiedMessageFor('[图片]'), null)
  rememberCopiedMessage('[图片]', '', [{ type: 'image', url: '  ', name: 'a' }])
  assert.equal(copiedMessageFor('[图片]'), null)
})
