// Without AI, 「定时任务」 said 「启用持久化 AI 调度后可在这里创建并管理定时任务」: an internal name, no way to
// act on it. It now says AI is needed and links to the page that provides it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ASSISTANT_SETTINGS_HREF, scheduleAiGuide } from '../console-ui/src/pages/schedule-ai-guide.mjs'
import { buildSettingsCatalog, resolveSettingsSelection, settingsLocationFromParams } from '../console-ui/src/pages/settings-model.mjs'
import { featureDisabledState } from '../console-ui/src/utils/feature-disabled.mjs'

const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const off = reason => featureDisabledState({ status: 'disabled', reason, message: 'x', jobs: [], eventsActive: false })

test('without AI the guide leads to the AI page; an older Host without a reason does too', () => {
  for (const state of [off('agent-not-installed'), off('agent-disabled'), null]) {
    const guide = scheduleAiGuide(state)
    assert.equal(guide.description, '定时任务由 AI 执行，接入 AI 后才能在这里新建和管理。')
    assert.deepEqual(guide.action, { label: '接入 AI', to: '/ai' })
  }
})

test('with AI installed but assistant.enabled off, the guide opens that setting instead of the AI page', () => {
  const guide = scheduleAiGuide(off('assistant-disabled'))
  assert.match(guide.description, /定时任务还没有开启.*「助手任务」/u)
  assert.deepEqual(guide.action, { label: '去开启', to: ASSISTANT_SETTINGS_HREF })
  // The link selects the 「助手任务」 form on the settings page.
  const catalog = buildSettingsCatalog({}, ['assistant'], { assistant: ['assistant'] })
  const { selection } = settingsLocationFromParams(new URL(ASSISTANT_SETTINGS_HREF, 'https://console').searchParams, {})
  assert.equal(resolveSettingsSelection(selection, catalog).entry.title, '助手任务')
})

test('no button until the reason is known; English copy is complete', () => {
  assert.equal(scheduleAiGuide(undefined).action, undefined)
  for (const state of [off('agent-not-installed'), off('assistant-disabled')]) {
    const guide = scheduleAiGuide(state, 'en')
    assert.doesNotMatch(guide.description + guide.action.label, /[一-鿿]/u)
  }
})

test('both schedule pages use the guide, only for people who may write, and drop the internal wording', () => {
  for (const page of ['pages/schedules.tsx', 'pages/cron.tsx']) {
    const source = read(page)
    assert.doesNotMatch(source, /持久化 AI 调度|暂无持久化/u, page)
    assert.match(source, /!readOnly && !persistentAvailable && aiGuide\.action \? [(\s]*<Button size="sm" asChild>\s*<Link to=\{aiGuide\.action\.to\}>\{aiGuide\.action\.label\}<\/Link>/u, page)
  }
  assert.match(read('pages/schedules.tsx'), /setScheduleOff\(featureDisabledState\(status, i18n\.locale\)\)/u)
  // 「还没有定时任务」 and the 「AI 定时任务」 section beside plugin tasks both carry the button.
  assert.equal(read('pages/schedules.tsx').match(/(?:: |action=\{)aiGuideAction\b/gu).length, 2)
})
