import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ENGAGEMENT_STOP_CODES, engagementStopReasonText, normalizeEngagementSummary } from '../console-ui/src/pages/engagements-model.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const zh = message => message
const en = message => englishMessages[message] ?? message

// zhin#1250 `workrooms-failure-reason-hidden`: the Host now sends the stable code behind a stop
// (`reasonCode`), so the page explains it instead of echoing the harness's English text.
test('a known stop code reads as text, an unknown one falls back to the raw reason', () => {
  const summary = normalizeEngagementSummary({
    engagementId: 'e1', status: 'escalated', reasonCode: 'pair_round_trips_exceeded',
    reason: 'Pair zhin<->helper made 4 round trips, above the limit of 3',
  })
  assert.equal(summary.stopReasonCode, 'pair_round_trips_exceeded')
  assert.equal(engagementStopReasonText(summary.stopReasonCode, zh), '两个参与者之间来回次数超过上限')
  assert.equal(engagementStopReasonText(summary.stopReasonCode, en), 'Two participants went back and forth more times than allowed')
  assert.equal(engagementStopReasonText('something_new', zh), undefined)
  assert.equal(engagementStopReasonText('toString', zh), undefined)
  assert.equal(normalizeEngagementSummary({ engagementId: 'e2', status: 'escalated', reason: 'x' }).stopReasonCode, undefined)
})

test('every stop code has an English translation and the page uses it', () => {
  for (const code of ENGAGEMENT_STOP_CODES) {
    const text = engagementStopReasonText(code, zh)
    assert.ok(text && englishMessages[text], code)
  }
  const source = readFileSync(new URL('../console-ui/src/pages/workrooms.tsx', import.meta.url), 'utf8')
  assert.match(source, /engagementStopReasonText\(summary\.stopReasonCode, /)
})
