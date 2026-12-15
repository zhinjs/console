// 「已绑定」 must not be reported when a refresh fails while a bind code is open and the next read
// returns the person who was already linked (the failed read has no `me`, so no person id).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bindLinkStep } from '../console-ui/src/scope/chat-identity-model.mjs'

/**
 * Runs the reads through bindLinkStep the way the effect does and returns which ones reported 「已绑定」.
 * The first read comes before the code is created (the panel loads `me` on mount).
 */
function run(reads, codeOpen = true) {
  let previous = null
  return reads.map((read, index) => {
    const step = bindLinkStep({ previous, codeOpen: index > 0 && codeOpen, ...read })
    previous = step.previous
    return step.linked
  })
}

test('a failed refresh between two reads of the same person does not report 已绑定', () => {
  assert.deepEqual(run([
    { status: 'ready', linkedId: 'cp_1' },
    { status: 'failed', linkedId: null },
    { status: 'ready', linkedId: 'cp_1' },
  ]), [false, false, false])
})

test('a code used by a new person still reports 已绑定, also after a failed refresh', () => {
  assert.deepEqual(run([
    { status: 'ready', linkedId: null },
    { status: 'failed', linkedId: null },
    { status: 'ready', linkedId: 'cp_1' },
  ]), [false, false, true])
  assert.deepEqual(run([
    { status: 'ready', linkedId: 'cp_1' },
    { status: 'ready', linkedId: 'cp_2' },
  ]), [false, true], 'linked to another person (merge) is new too')
})

test('no report without an open code, or while the Host still holds the pending code', () => {
  assert.deepEqual(run([{ status: 'ready', linkedId: null }, { status: 'ready', linkedId: 'cp_1' }], false), [false, false])
  assert.deepEqual(run([{ status: 'ready', linkedId: null }, { status: 'ready', linkedId: 'cp_1', pendingCodeExpiresAt: 99 }]), [false, false])
})

test('only a ready read moves the remembered person', () => {
  assert.deepEqual(bindLinkStep({ previous: 'cp_1', status: 'failed', linkedId: null, codeOpen: true }), { linked: false, previous: 'cp_1' })
  assert.deepEqual(bindLinkStep({ previous: 'cp_1', status: 'loading', linkedId: null, codeOpen: true }), { linked: false, previous: 'cp_1' })
  assert.deepEqual(bindLinkStep({ previous: 'cp_1', status: 'ready', linkedId: null, codeOpen: false }), { linked: false, previous: null })
  const panel = readFileSync(new URL('../console-ui/src/scope/ChatIdentityPanels.tsx', import.meta.url), 'utf8')
  assert.match(panel, /bindLinkStep\(\{ previous: linkedBefore\.current, status: state\.status,/, 'the panel decides through bindLinkStep')
  assert.match(panel, /linkedBefore\.current = step\.previous/)
})
