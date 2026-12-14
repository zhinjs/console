import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { credentialInvalid, idleLoginCopy, readLoginDeclaration } from '../console-ui/src/pages/scope/login-flow-model.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const zh = message => message

// ADR 0058 P5: token accounts and accounts that sign in on a protocol client are not told to wait for a QR code.
test('credential and external accounts get their own idle text', () => {
  const external = readLoginDeclaration({ login: { mode: 'external' } })
  const credential = readLoginDeclaration({ login: { mode: 'credential' } })
  assert.equal(idleLoginCopy(external, false, zh).title, '请在协议端完成登录')
  assert.equal(idleLoginCopy(external, true, zh).title, '不需要在这里登录')
  assert.equal(idleLoginCopy(credential, false, zh).title, '请检查账号凭据')
  assert.equal(idleLoginCopy(credential, true, zh).title, '不需要登录')
  assert.equal(idleLoginCopy(undefined, false, zh).title, '没有进行中的登录')
  assert.equal(idleLoginCopy(readLoginDeclaration({ login: { mode: 'interactive' } }), true, zh).title, '不需要登录')
})

test('every idle text has an English translation and the card uses it', () => {
  for (const mode of ['external', 'credential', undefined]) {
    for (const connected of [true, false]) {
      const copy = idleLoginCopy(mode ? { mode } : undefined, connected, zh)
      assert.ok(englishMessages[copy.title], copy.title)
      assert.ok(englishMessages[copy.description], copy.description)
    }
  }
  const card = readFileSync(new URL('../console-ui/src/pages/scope/login-flow-card.tsx', import.meta.url), 'utf8')
  assert.match(card, /idleLoginCopy\(declaration, Boolean\(endpoint\.connected\)/)
})

test('a credential account whose token the platform refused says credential_invalid (ADR 0058 P5)', () => {
  const credential = readLoginDeclaration({ login: { mode: 'credential' } })
  const t = message => message
  const refused = idleLoginCopy(credential, false, t, { loginFailure: { code: 'credential_invalid', next: 'relogin' } })
  assert.deepEqual([refused.kind, refused.title], ['error', '凭据无效'])
  // An older Host only classifies the start failure.
  assert.equal(idleLoginCopy(credential, false, t, { lastError: { category: 'auth' } }).title, '凭据无效')
  assert.equal(credentialInvalid(credential, true, { lastError: { category: 'auth' } }), false, 'connected again: nothing to fix')
  assert.equal(credentialInvalid(credential, false, { lastError: { category: 'network' } }), false)
  assert.equal(credentialInvalid(readLoginDeclaration({ login: { mode: 'external' } }), false, { lastError: { category: 'auth' } }), false)
  assert.equal(idleLoginCopy(credential, false, t).title, '请检查账号凭据')
})
