import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describeSchedule, FORM_SCHEDULE_KINDS, scheduleKindOptions } from '../console-ui/src/pages/cron-schedule.mjs'

// console#64 schedule-create-form-incomplete: the form picks the calendar zhin's schedule:add takes.
test('calendar options and their plain-language timing', () => {
  assert.deepEqual([...scheduleKindOptions().map(option => option.value)].sort(), [...FORM_SCHEDULE_KINDS].sort())
  assert.ok(scheduleKindOptions('en').every(option => !/[一-鿿]/u.test(option.label + option.hint)))
  assert.equal(describeSchedule('workday', '0 30 9 * * *'), '法定工作日 09:30')
  assert.equal(describeSchedule('freeDay', '0 0 10 * * *', 'en'), 'Days off 10:00')
  assert.equal(describeSchedule('solar', '0 0 9 * * *'), '每天 09:00')
  assert.equal(describeSchedule('lunar', '0 0 8 15 8 *'), null)
})

test('the form sends scheduleKind only when it is not the default or changed', () => {
  const source = readFileSync(new URL('../console-ui/src/pages/schedules.tsx', import.meta.url), 'utf8')
  assert.match(source, /editingJob \? form\.scheduleKind !== \(editingJob\.scheduleKind \?\? 'solar'\) : form\.scheduleKind !== 'solar'/)
  assert.match(source, /previewCronExpression\(job\.cronExpression, i18n\.locale, job\.scheduleKind\)/)
})
