// A Console user who is already linked opens a bind code and sends it from another platform: the
// identity joins the same person (`bindByCode` keeps `principalId: mine`), so the person id does not
// change. 「已绑定」 must still be reported once the Host no longer holds the code.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bindLinkStep, identityKeysOf } from '../console-ui/src/scope/chat-identity-model.mjs'

const qq = { adapter: 'qq', userId: '1001' }
const kook = { adapter: 'kook', userId: 'k-7' }
const person = (...identities) => ({ id: 'cp_1', identities })

/** Feeds reads of `chat-identities.me` through bindLinkStep like the panel effect; the first read is before the code exists. */
function run(reads, codeOpen = true) {
  let previous = null
  return reads.map((read, index) => {
    const principal = read.principal ?? null
    const step = bindLinkStep({ previous, status: read.status ?? 'ready', linkedId: principal?.id ?? null,
      identityKeys: identityKeysOf(principal), codeOpen: index > 0 && codeOpen, pendingCodeExpiresAt: read.pending })
    previous = step.previous
    return step.linked
  })
}

test('an identity from another platform joining the already-linked person reports 已绑定', () => {
  assert.deepEqual(run([
    { principal: person(qq) },
    { principal: person(qq), pending: 99 },
    { principal: person(qq, kook) },
  ]), [false, false, true])
})

test('a read that still shows the code but already carries the new identity does not hide the bind', () => {
  // chat-identities.me reads the pending code before the identities; the code can be used in between.
  assert.deepEqual(run([
    { principal: person(qq) },
    { principal: person(qq, kook), pending: 99 },
    { principal: person(qq, kook) },
  ]), [false, false, true])
})

test('also after a failed refresh in between', () => {
  assert.deepEqual(run([
    { principal: person(qq) },
    { status: 'failed' },
    { principal: person(qq, kook) },
  ]), [false, false, true])
})

test('no report while nothing changed, the Host still holds the code, or no code is open', () => {
  assert.deepEqual(run([{ principal: person(qq) }, { principal: person(qq) }, { status: 'failed' }, { principal: person(qq) }]), [false, false, false, false],
    'code consumed without a new identity (unchanged / refused) is not 已绑定')
  assert.deepEqual(run([{ principal: person(qq) }, { principal: person(qq, kook), pending: 99 }]), [false, false])
  assert.deepEqual(run([{ principal: person(qq) }, { principal: person(qq, kook) }], false), [false, false])
  assert.deepEqual(run([{ principal: person(qq, kook) }, { principal: person(kook) }]), [false, false], 'losing an identity is not a bind')
})

test('the panel passes the identities to bindLinkStep', () => {
  const panel = readFileSync(new URL('../console-ui/src/scope/ChatIdentityPanels.tsx', import.meta.url), 'utf8')
  assert.match(panel, /identityKeysOf\(me\?\.principal\)/)
  assert.match(panel, /bindLinkStep\(\{[^}]*identityKeys:/)
  assert.match(panel, /\[code, linkedId, identityKeys, state\.status,/)
})
