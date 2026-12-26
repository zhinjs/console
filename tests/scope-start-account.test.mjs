import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { accountStartStep } from '../console-ui/src/pages/scope/scope-overview-model.mjs'

const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const row = { endpointId: 'sandbox-two', enabled: false, disabled: false, can: { toggle: true } }

test('a start request waits for the account directory, then starts only a stopped, changeable account', () => {
  assert.equal(accountStartStep(undefined, 'sandbox-two'), 'wait')
  assert.equal(accountStartStep({ state: 'loading', rows: [] }, 'sandbox-two'), 'wait')
  assert.equal(accountStartStep({ state: 'ready', rows: [row] }, 'sandbox-two'), 'start')
  assert.equal(accountStartStep({ state: 'ready', rows: [{ ...row, enabled: true }] }, 'sandbox-two'), 'enabled')
  for (const managed of [
    { state: 'error', rows: [] },
    { state: 'unmanaged', rows: [] },
    { state: 'ready', rows: [] },
    { state: 'ready', rows: [{ ...row, disabled: true }] },
    { state: 'ready', rows: [{ ...row, can: { toggle: false } }] },
  ]) assert.equal(accountStartStep(managed, 'sandbox-two'), 'unavailable')
})

test('the account cards of /scope start the account they show', () => {
  const overview = read('pages/scope/overview-panels.tsx')
  const card = overview.slice(overview.indexOf('<BotAccountCard'), overview.indexOf('/>', overview.indexOf('<BotAccountCard')))
  assert.match(card, /onStart=\{canManage \? \(\) => startAccount\(endpoint\.adapter, endpoint\.name\) : undefined\}/)
  assert.match(overview, /<StartAccount key=\{starting\.attempt\} adapter=\{starting\.adapter\} endpoint=\{starting\.endpoint\}/)
  // The page, not the remountable panel, remembers that the request was already carried out.
  assert.match(overview, /decision=\{starting\.decision\}/)
  assert.doesNotMatch(read('pages/scope/start-account.tsx'), /useState/)
})
