import { translate } from '../i18n/locale.mjs'
import { describeCron } from './cron-schedule.mjs'

export const VISUAL_FREQUENCIES = /** @type {const} */ ([
  { value: 'daily', labelKey: '每天' },
  { value: 'workday', labelKey: '法定工作日' },
  { value: 'weekly', labelKey: '每周' },
  { value: 'monthly', labelKey: '每月' },
  { value: 'hourly', labelKey: '每小时' },
  { value: 'custom', labelKey: '自定义 Cron' },
])

export const WEEKDAY_OPTIONS = /** @type {const} */ ([
  { value: 1, shortKey: '周一', labelKey: '周一' },
  { value: 2, shortKey: '周二', labelKey: '周二' },
  { value: 3, shortKey: '周三', labelKey: '周三' },
  { value: 4, shortKey: '周四', labelKey: '周四' },
  { value: 5, shortKey: '周五', labelKey: '周五' },
  { value: 6, shortKey: '周六', labelKey: '周六' },
  { value: 0, shortKey: '周日', labelKey: '周日' },
])

const WEEKDAY_NAMES_BY_INDEX = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/**
 * Default visual schedule state (每天 09:00).
 */
export const DEFAULT_VISUAL_SCHEDULE = Object.freeze({
  frequency: 'daily',
  time: '09:00',
  minute: 0,
  weekdays: Object.freeze([1]),
  dayOfMonth: 1,
})

function clampInt(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(num)))
}

/**
 * Parse an "HH:mm" string into clamped { hour, minute }.
 */
export function parseTimeString(time, fallbackHour = 9, fallbackMinute = 0) {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(String(time ?? '').trim())
  if (!match) return { hour: fallbackHour, minute: fallbackMinute }
  return {
    hour: clampInt(match[1], 0, 23, fallbackHour),
    minute: clampInt(match[2], 0, 59, fallbackMinute),
  }
}

export function formatTimeString(hour, minute) {
  const h = clampInt(hour, 0, 23, 9)
  const m = clampInt(minute, 0, 59, 0)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function normalizeWeekdays(weekdays) {
  if (!Array.isArray(weekdays)) return [1]
  const seen = new Set()
  for (const day of weekdays) {
    const n = Number(day)
    if (Number.isInteger(n) && n >= 0 && n <= 7) {
      seen.add(n % 7)
    }
  }
  if (seen.size === 0) return [1]
  // Order Mon(1)..Sat(6), Sun(0)
  return [...seen].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b))
}

/**
 * Generate a 6-field Cron expression and scheduleKind from visual schedule state.
 */
export function buildCronFromVisual(visual, fallbackCron = '', fallbackScheduleKind = 'solar') {
  const freq = visual?.frequency ?? 'daily'
  if (freq === 'custom') {
    return {
      cronExpression: String(fallbackCron ?? ''),
      scheduleKind: fallbackScheduleKind || 'solar',
    }
  }

  if (freq === 'hourly') {
    const minute = clampInt(visual?.minute, 0, 59, 0)
    return {
      cronExpression: `0 ${minute} * * * *`,
      scheduleKind: 'solar',
    }
  }

  const { hour, minute } = parseTimeString(visual?.time, 9, 0)

  if (freq === 'workday') {
    return {
      cronExpression: `0 ${minute} ${hour} * * *`,
      scheduleKind: 'workday',
    }
  }

  if (freq === 'weekly') {
    const days = normalizeWeekdays(visual?.weekdays)
    return {
      cronExpression: `0 ${minute} ${hour} * * ${days.join(',')}`,
      scheduleKind: 'solar',
    }
  }

  if (freq === 'monthly') {
    const dom = clampInt(visual?.dayOfMonth, 1, 31, 1)
    return {
      cronExpression: `0 ${minute} ${hour} ${dom} * *`,
      scheduleKind: 'solar',
    }
  }

  // daily
  return {
    cronExpression: `0 ${minute} ${hour} * * *`,
    scheduleKind: 'solar',
  }
}

function parseFixedInt(field, min, max) {
  if (!/^\d+$/.test(field)) return null
  const n = Number(field)
  return n >= min && n <= max ? n : null
}

function parseWeekdayField(field) {
  const tokens = String(field ?? '').split(',').map(s => s.trim()).filter(Boolean)
  if (tokens.length === 0) return null
  const out = new Set()
  for (const token of tokens) {
    const range = /^(\d)-(\d)$/.exec(token)
    if (range) {
      const start = Number(range[1])
      const end = Number(range[2])
      if (start > 7 || end > 7 || start > end) return null
      for (let d = start; d <= end; d++) out.add(d % 7)
      continue
    }
    const single = parseFixedInt(token, 0, 7)
    if (single === null) return null
    out.add(single % 7)
  }
  if (out.size === 0 || out.size === 7) return null
  return normalizeWeekdays([...out])
}

/**
 * Hydrate visual schedule state from an existing 5- or 6-field Cron expression + scheduleKind.
 */
export function parseCronToVisual(cronExpression, scheduleKind = 'solar') {
  const parts = String(cronExpression ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length !== 5 && parts.length !== 6) {
    return { ...DEFAULT_VISUAL_SCHEDULE, weekdays: [1], frequency: 'custom' }
  }
  const [sec, minField, hourField, domField, monField, dowField] = parts.length === 6 ? parts : ['0', ...parts]
  const secVal = parseFixedInt(sec, 0, 59)
  const minVal = parseFixedInt(minField, 0, 59)
  const hourVal = parseFixedInt(hourField, 0, 23)

  if (scheduleKind === 'freeDay' || scheduleKind === 'holiday' || scheduleKind === 'lunar') {
    return {
      frequency: 'custom',
      time: hourVal !== null && minVal !== null ? formatTimeString(hourVal, minVal) : '09:00',
      minute: minVal ?? 0,
      weekdays: [1],
      dayOfMonth: 1,
    }
  }

  if (secVal === 0 && monField === '*') {
    if (scheduleKind === 'workday') {
      if (hourVal !== null && minVal !== null && domField === '*' && dowField === '*') {
        return {
          frequency: 'workday',
          time: formatTimeString(hourVal, minVal),
          minute: minVal,
          weekdays: [1],
          dayOfMonth: 1,
        }
      }
      return {
        frequency: 'custom',
        time: hourVal !== null && minVal !== null ? formatTimeString(hourVal, minVal) : '09:00',
        minute: minVal ?? 0,
        weekdays: [1],
        dayOfMonth: 1,
      }
    }

    if (domField === '*' && dowField === '*') {
      if (hourField === '*' && minVal !== null) {
        return {
          frequency: 'hourly',
          time: '09:00',
          minute: minVal,
          weekdays: [1],
          dayOfMonth: 1,
        }
      }
      if (hourVal !== null && minVal !== null) {
        return {
          frequency: 'daily',
          time: formatTimeString(hourVal, minVal),
          minute: minVal,
          weekdays: [1],
          dayOfMonth: 1,
        }
      }
    }

    if (domField === '*' && dowField !== '*' && hourVal !== null && minVal !== null) {
      const weekdays = parseWeekdayField(dowField)
      if (weekdays) {
        return {
          frequency: 'weekly',
          time: formatTimeString(hourVal, minVal),
          minute: minVal,
          weekdays,
          dayOfMonth: 1,
        }
      }
    }

    const domVal = parseFixedInt(domField, 1, 31)
    if (domVal !== null && dowField === '*' && hourVal !== null && minVal !== null) {
      return {
        frequency: 'monthly',
        time: formatTimeString(hourVal, minVal),
        minute: minVal,
        weekdays: [1],
        dayOfMonth: domVal,
      }
    }
  }

  return {
    frequency: 'custom',
    time: hourVal !== null && minVal !== null ? formatTimeString(hourVal, minVal) : '09:00',
    minute: minVal ?? 0,
    weekdays: [1],
    dayOfMonth: 1,
  }
}

/**
 * Human-readable summary of a schedule (including workday, monthly, multi-weekday, hourly on the hour).
 */
export function describeSchedule(cronExpression, scheduleKind = 'solar', locale = 'zh-CN') {
  const trimmed = String(cronExpression ?? '').trim()
  if (!trimmed) return null
  const t = (text, args) => translate(locale, text, args)
  const visual = parseCronToVisual(trimmed, scheduleKind)

  if (visual.frequency === 'workday') {
    return t('法定工作日 {0}', [visual.time])
  }
  if (visual.frequency === 'hourly') {
    return visual.minute === 0 ? t('每小时整点') : t('每小时第 {0} 分', [visual.minute])
  }
  if (visual.frequency === 'daily') {
    return t('每天 {0}', [visual.time])
  }
  if (visual.frequency === 'monthly') {
    return t('每月 {0} 日 {1}', [visual.dayOfMonth, visual.time])
  }
  if (visual.frequency === 'weekly') {
    if (visual.weekdays.length === 1) {
      return t('每{0} {1}', [t(WEEKDAY_NAMES_BY_INDEX[visual.weekdays[0]]), visual.time])
    }
    const separator = locale === 'en' ? ', ' : '、'
    const dayList = visual.weekdays.map(d => t(WEEKDAY_NAMES_BY_INDEX[d])).join(separator)
    return t('每 {0} {1}', [dayList, visual.time])
  }

  const described = describeCron(trimmed, locale)
  if (described) return described
  if (trimmed === '0 0 9 * * 1-5') return t('工作日 09:00')
  return null
}

/**
 * Quick-start templates for the empty state on the Schedules page.
 */
export const SCHEDULE_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'daily-briefing',
    pillLabelKey: '每日早报 08:30',
    labelKey: '每日早报',
    actionKind: 'agent',
    scheduleKind: 'solar',
    visual: Object.freeze({
      frequency: 'daily',
      time: '08:30',
      minute: 30,
      weekdays: Object.freeze([1]),
      dayOfMonth: 1,
    }),
    cronExpression: '0 30 8 * * *',
    promptKey: '请汇总今日天气、重要日程与值得关注的行业资讯，整理成简明易读的早报发给大家。',
  }),
  Object.freeze({
    id: 'group-health-check',
    pillLabelKey: '群健康巡检 · 每小时',
    labelKey: '群健康巡检',
    actionKind: 'agent',
    scheduleKind: 'solar',
    visual: Object.freeze({
      frequency: 'hourly',
      time: '09:00',
      minute: 0,
      weekdays: Object.freeze([1]),
      dayOfMonth: 1,
    }),
    cronExpression: '0 0 * * * *',
    promptKey: '检查机器人连接状态与群内最近一小时是否有未回复的重要提问或异常报错，如有异常则简要汇报，一切正常时简短报平安或保持静默。',
  }),
  Object.freeze({
    id: 'friday-summary',
    pillLabelKey: '周五总结 18:00',
    labelKey: '周五总结',
    actionKind: 'agent',
    scheduleKind: 'solar',
    visual: Object.freeze({
      frequency: 'weekly',
      time: '18:00',
      minute: 0,
      weekdays: Object.freeze([5]),
      dayOfMonth: 1,
    }),
    cronExpression: '0 0 18 * * 5',
    promptKey: '总结本周群内讨论的重点事项、已完成进展与下周待办，按要点整理成一份清晰的周报。',
  }),
])

/**
 * Build localized prefilled form fields for a quick-start template.
 */
export function buildTemplateFormDraft(templateId, locale = 'zh-CN') {
  const tpl = SCHEDULE_TEMPLATES.find(item => item.id === templateId)
  if (!tpl) return null
  return {
    actionKind: tpl.actionKind,
    scheduleKind: tpl.scheduleKind,
    label: translate(locale, tpl.labelKey),
    cronExpression: tpl.cronExpression,
    prompt: translate(locale, tpl.promptKey),
    visual: {
      frequency: tpl.visual.frequency,
      time: tpl.visual.time,
      minute: tpl.visual.minute,
      weekdays: [...tpl.visual.weekdays],
      dayOfMonth: tpl.visual.dayOfMonth,
    },
  }
}
