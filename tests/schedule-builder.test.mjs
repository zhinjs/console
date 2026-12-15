import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  SCHEDULE_TEMPLATES,
  VISUAL_FREQUENCIES,
  buildCronFromVisual,
  parseCronToVisual,
  describeSchedule,
  buildTemplateFormDraft,
} from '../console-ui/src/pages/schedule-builder-model.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('visual schedule builder generates exact 6-field Cron and scheduleKind for every frequency', () => {
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'daily', time: '08:30', minute: 0, weekdays: [1], dayOfMonth: 1 }),
    { cronExpression: '0 30 8 * * *', scheduleKind: 'solar' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'workday', time: '09:15', minute: 0, weekdays: [1], dayOfMonth: 1 }),
    { cronExpression: '0 15 9 * * *', scheduleKind: 'workday' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'weekly', time: '18:00', minute: 0, weekdays: [5], dayOfMonth: 1 }),
    { cronExpression: '0 0 18 * * 5', scheduleKind: 'solar' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'weekly', time: '10:05', minute: 0, weekdays: [0, 3, 1], dayOfMonth: 1 }),
    { cronExpression: '0 5 10 * * 1,3,0', scheduleKind: 'solar' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'monthly', time: '07:45', minute: 0, weekdays: [1], dayOfMonth: 15 }),
    { cronExpression: '0 45 7 15 * *', scheduleKind: 'solar' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'hourly', time: '09:00', minute: 0, weekdays: [1], dayOfMonth: 1 }),
    { cronExpression: '0 0 * * * *', scheduleKind: 'solar' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'hourly', time: '09:00', minute: 25, weekdays: [1], dayOfMonth: 1 }),
    { cronExpression: '0 25 * * * *', scheduleKind: 'solar' },
  )
  assert.deepEqual(
    buildCronFromVisual({ frequency: 'custom', time: '09:00', minute: 0, weekdays: [1], dayOfMonth: 1 }, '0 */15 * * * *', 'lunar'),
    { cronExpression: '0 */15 * * * *', scheduleKind: 'lunar' },
  )
})

test('parseCronToVisual hydrates existing 6-field and 5-field expressions accurately', () => {
  assert.equal(parseCronToVisual('0 30 8 * * *', 'solar').frequency, 'daily')
  assert.equal(parseCronToVisual('0 30 8 * * *', 'solar').time, '08:30')

  const workday = parseCronToVisual('0 0 9 * * *', 'workday')
  assert.equal(workday.frequency, 'workday')
  assert.equal(workday.time, '09:00')

  const weekly = parseCronToVisual('0 0 18 * * 5', 'solar')
  assert.equal(weekly.frequency, 'weekly')
  assert.deepEqual(weekly.weekdays, [5])
  assert.equal(weekly.time, '18:00')

  const multiWeekly = parseCronToVisual('0 30 9 * * 1-5', 'solar')
  assert.equal(multiWeekly.frequency, 'weekly')
  assert.deepEqual(multiWeekly.weekdays, [1, 2, 3, 4, 5])

  const monthly = parseCronToVisual('0 0 10 1 * *', 'solar')
  assert.equal(monthly.frequency, 'monthly')
  assert.equal(monthly.dayOfMonth, 1)
  assert.equal(monthly.time, '10:00')

  const hourly = parseCronToVisual('0 0 * * * *', 'solar')
  assert.equal(hourly.frequency, 'hourly')
  assert.equal(hourly.minute, 0)

  assert.equal(parseCronToVisual('0 */15 * * * *', 'solar').frequency, 'custom')
  assert.equal(parseCronToVisual('0 0 9 * * *', 'holiday').frequency, 'custom')
})

test('describeSchedule produces human-readable Chinese and English summaries', () => {
  assert.equal(describeSchedule('0 30 8 * * *', 'solar', 'zh-CN'), '每天 08:30')
  assert.equal(describeSchedule('0 0 9 * * *', 'workday', 'zh-CN'), '法定工作日 09:00')
  assert.equal(describeSchedule('0 0 18 * * 5', 'solar', 'zh-CN'), '每周五 18:00')
  assert.equal(describeSchedule('0 0 9 * * 1,3,5', 'solar', 'zh-CN'), '每 周一、周三、周五 09:00')
  assert.equal(describeSchedule('0 0 10 1 * *', 'solar', 'zh-CN'), '每月 1 日 10:00')
  assert.equal(describeSchedule('0 0 * * * *', 'solar', 'zh-CN'), '每小时整点')
  assert.equal(describeSchedule('0 15 * * * *', 'solar', 'zh-CN'), '每小时第 15 分')
  assert.equal(describeSchedule('0 0 9 * * *', 'workday', 'en'), 'Legal workdays at 09:00')
  assert.equal(describeSchedule('0 0 * * * *', 'solar', 'en'), 'Every hour on the hour')
})

test('all 3 empty-state quick-start templates prefill title, frequency/time, cron, mode, and starter instruction', () => {
  assert.equal(SCHEDULE_TEMPLATES.length, 3)

  const briefing = buildTemplateFormDraft('daily-briefing', 'zh-CN')
  assert.ok(briefing)
  assert.equal(briefing.label, '每日早报')
  assert.equal(briefing.actionKind, 'agent')
  assert.equal(briefing.visual.frequency, 'daily')
  assert.equal(briefing.visual.time, '08:30')
  assert.equal(briefing.cronExpression, '0 30 8 * * *')
  assert.ok(briefing.prompt.length > 10)

  const health = buildTemplateFormDraft('group-health-check', 'zh-CN')
  assert.ok(health)
  assert.equal(health.label, '群健康巡检')
  assert.equal(health.visual.frequency, 'hourly')
  assert.equal(health.visual.minute, 0)
  assert.equal(health.cronExpression, '0 0 * * * *')
  assert.ok(health.prompt.length > 10)

  const friday = buildTemplateFormDraft('friday-summary', 'zh-CN')
  assert.ok(friday)
  assert.equal(friday.label, '周五总结')
  assert.equal(friday.visual.frequency, 'weekly')
  assert.deepEqual(friday.visual.weekdays, [5])
  assert.equal(friday.visual.time, '18:00')
  assert.equal(friday.cronExpression, '0 0 18 * * 5')
  assert.ok(friday.prompt.length > 10)

  // English localization works for every template
  for (const tpl of SCHEDULE_TEMPLATES) {
    const enDraft = buildTemplateFormDraft(tpl.id, 'en')
    assert.ok(enDraft)
    assert.equal(typeof englishMessages[tpl.pillLabelKey], 'string', `missing en for ${tpl.pillLabelKey}`)
    assert.equal(typeof englishMessages[tpl.labelKey], 'string', `missing en for ${tpl.labelKey}`)
    assert.equal(typeof englishMessages[tpl.promptKey], 'string', `missing en for ${tpl.promptKey}`)
    assert.doesNotMatch(enDraft.label, /[\u4e00-\u9fff]/u)
    assert.doesNotMatch(enDraft.prompt, /[\u4e00-\u9fff]/u)
  }

  for (const freq of VISUAL_FREQUENCIES) {
    assert.equal(typeof englishMessages[freq.labelKey], 'string', `missing en for frequency ${freq.labelKey}`)
  }
})

test('schedules.tsx wires quick-start templates, surfaces delivery target, and removes stale Prompt copy', () => {
  const source = read('console-ui/src/pages/schedules.tsx')
  assert.match(source, /openAddDialogWithTemplate\(tpl\.id\)/, 'empty-state templates must call openAddDialogWithTemplate')
  assert.doesNotMatch(source, /创建一个持久化定时任务，到点时会将 Prompt 发送给 AI 执行/, 'stale Prompt modal description removed')
  assert.doesNotMatch(source, /deliveryOpen/, 'delivery target must be surfaced directly, not buried behind deliveryOpen')
  assert.match(source, /发到哪（可选）/, 'delivery target heading surfaced directly')
  assert.match(source, /高级选项/, 'advanced options disclosure present')
  assert.match(source, /aria-label=\{i18n\.t\("小时"\)\}/, 'visual hour picker present')
  assert.match(source, /aria-label=\{i18n\.t\("分钟"\)\}/, 'visual minute picker present')
  assert.doesNotMatch(source, /type="time"/, 'uses design-system SelectField instead of native time input')
})
