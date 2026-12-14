import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('schedules.tsx supports scheduleKind selection, edit hydration, payload forwarding, and non-solar badges', () => {
  const source = read('console-ui/src/pages/schedules.tsx')
  for (const kind of ['solar', 'workday', 'freeDay', 'holiday', 'lunar']) {
    assert.match(source, new RegExp(`value:\\s*'${kind}'`), `schedules.tsx missing option for ${kind}`)
  }
  assert.match(source, /scheduleKind:\s*resolveJobScheduleKind\(job\)/, 'openEditDialog hydrates scheduleKind from job')
  assert.match(source, /shouldSendScheduleKind\s*\?\s*\{\s*scheduleKind:\s*form\.scheduleKind\s*\}\s*:\s*\{\}/, 'handleSave forwards scheduleKind when non-solar or changed')
  assert.match(source, /form\.scheduleKind === 'workday' \|\| form\.scheduleKind === 'freeDay' \|\| form\.scheduleKind === 'holiday'/, 'legal calendar hint shown for workday/freeDay/holiday')
  assert.match(source, /scheduleKind !== 'solar' && scheduleKindMeta\?\.badgeKey/, 'job cards show subtle badge for non-solar kinds')
})

test('cron.tsx supports scheduleKind selection, add payload forwarding, and non-solar badges', () => {
  const source = read('console-ui/src/pages/cron.tsx')
  for (const kind of ['solar', 'workday', 'freeDay', 'holiday', 'lunar']) {
    assert.match(source, new RegExp(`value:\\s*'${kind}'`), `cron.tsx missing option for ${kind}`)
  }
  assert.match(source, /newCron\.scheduleKind !== 'solar'\s*\?\s*\{\s*scheduleKind:\s*newCron\.scheduleKind\s*\}\s*:\s*\{\}/, 'handleAdd forwards scheduleKind when non-solar')
  assert.match(source, /scheduleKind !== 'solar' && scheduleKindMeta\?\.badgeKey/, 'cron job cards show subtle badge for non-solar kinds')
})

test('all scheduleKind UI strings have English translations', () => {
  const keys = [
    '调度日历',
    '公历（按星期/日期）',
    '中国法定工作日（含调休上班）',
    '中国法定休息日（周末与节假日）',
    '中国法定节假日',
    '农历',
    '法定工作日',
    '法定休息日',
    '法定节假日',
    '日期、月份与星期字段将按中国法定日历自动判断，仅需关注时分秒（例如：0 30 8 * * *）。',
  ]
  for (const key of keys) {
    assert.equal(typeof englishMessages[key], 'string', `missing English translation for ${key}`)
    assert.ok(englishMessages[key].length > 0, `empty English translation for ${key}`)
  }
})
