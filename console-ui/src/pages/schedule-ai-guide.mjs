import { translate } from '../i18n/locale.mjs'

/** 设置 → 「助手任务」, where `assistant.enabled` is switched on. */
export const ASSISTANT_SETTINGS_HREF = '/ops/config?section=config%3Aassistant'

/**
 * What to tell someone who cannot create schedules because the Host has no schedule engine, and
 * where to go next. `off` is `featureDisabledState` of the schedule status read: `undefined` while
 * it is still being read (no `action` yet, so the button never changes under the pointer), `null`
 * when the Host gives no reason (older Hosts, failed read). `assistant.enabled` is off by default,
 * so an instance that already has AI needs the setting, not another trip to the AI page.
 */
export function scheduleAiGuide(off, locale = 'zh-CN') {
  if (off?.reason === 'assistant-disabled') {
    return {
      description: translate(locale, 'AI 已接入，但还没有开启定时任务。到设置的「助手任务」里启用后，就能在这里新建和管理。'),
      action: { label: translate(locale, '去开启'), to: ASSISTANT_SETTINGS_HREF },
    }
  }
  return {
    description: translate(locale, '定时任务由 AI 执行，接入 AI 后才能在这里新建和管理。'),
    ...(off === undefined ? {} : { action: { label: translate(locale, '接入 AI'), to: '/ai' } }),
  }
}
