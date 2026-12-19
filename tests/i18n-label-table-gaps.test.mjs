import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'
import { verifySubmission } from '../console-ui/src/pages/scope/login-flow-model.mjs'

// #64 `i18n-label-table-gaps`: two tables keep Chinese text and hand it to `i18n.t()` only when
// rendering, so localization.test (which checks literals written inside `t()`) never saw them. Each
// had one entry without English: the English UI showed 「Stop retrying: 执行超时」 and a Chinese
// sentence on the login card.
const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const CJK = /[一-鿿]/u
const missing = texts => texts.filter(text => !Object.hasOwn(englishMessages, text))

test('every retry reason of the schedule execution record has English', () => {
  const source = read('pages/ScheduleExecutions.tsx')
  const table = source.match(/const retryReasons: Record<string, string> = \{([^}]*)\}/)
  assert.ok(table, 'retryReasons table found')
  const values = [...table[1].matchAll(/:\s*'([^']+)'/g)].map(match => match[1])
  assert.ok(values.length >= 8)
  assert.ok(values.includes('执行超时'))
  assert.deepEqual(missing(values), [])
  assert.equal(translate('en', '停止重试：{0}', [translate('en', '执行超时')]).match(CJK), null)
})

test('every message verifySubmission returns for the login card has English', () => {
  const source = read('pages/scope/login-flow-model.mjs')
  const body = source.slice(source.indexOf('export function verifySubmission('), source.indexOf('\n}\n', source.indexOf('export function verifySubmission(')))
  const messages = [...body.matchAll(/message: '([^']+)'/g)].map(match => match[1])
  assert.ok(messages.includes('这次验证已超时，请按当前步骤重新验证。'))
  assert.deepEqual(missing(messages), [])
  // The abandoned-verification case itself (the flow expired and was reopened) reads in English.
  const flow = { state: 'waiting', steps: [{ id: 's1', kind: 'challenge', status: 'done' }, { id: 'v1', kind: 'verifying', status: 'skipped' }, { id: 's2', kind: 'challenge', status: 'active' }] }
  const verdict = verifySubmission(flow, 's1')
  assert.equal(verdict.message, '这次验证已超时，请按当前步骤重新验证。')
  assert.equal(translate('en', verdict.message).match(CJK), null)
})

// english-label-table-gaps (12-19): the same pattern in the command center, the plugin status
// badge, schedule presets / action modes, ambient behaviour hints and the settings section titles.
const tableValues = (source, start, end, pattern) => {
  const from = source.indexOf(start)
  assert.ok(from >= 0, `${start} found`)
  const body = source.slice(from, source.indexOf(end, from))
  return [...body.matchAll(pattern)].map(match => match[1])
}
const assertEnglish = (values, minimum) => {
  assert.ok(values.length >= minimum, `expected at least ${minimum} values, got ${values.length}`)
  // Values that are already English (e.g. 'Webhook') need no entry.
  assert.deepEqual(missing(values.filter(value => CJK.test(value))), [])
  assert.deepEqual(values.filter(value => CJK.test(translate('en', value))), [])
}

test('every command center route description and quick action has English', () => {
  const source = read('components/ConsoleCommandCenter.tsx')
  assertEnglish(tableValues(source, 'const ROUTE_DESCRIPTIONS', '\n}\n', /'[^']+':\s*'([^']+)'/g), 30)
  // Titles, groups and descriptions of the quick actions, the log panel action and the system actions;
  // `keywords` are search terms and stay untranslated.
  const fields = /\b(?:title|group|description):\s*'([^']+)'/g
  assertEnglish(tableValues(source, 'const LOG_PANEL_ACTION', '\n}\n', fields), 3)
  assertEnglish(tableValues(source, 'const QUICK_ACTIONS', '\n]\n', fields), 24)
  assertEnglish(tableValues(source, 'const systemActions', 'return [', /group:\s*'([^']+)'/g), 3)
  assert.equal(translate('en', '管理已安装插件、配置与功能商店').match(CJK), null)
  // Route search hints supply the description when ROUTE_DESCRIPTIONS has none.
  const hints = read('components/command-center-model.mjs')
  assertEnglish(tableValues(hints, 'export const ROUTE_SEARCH_HINTS', '\n})', /description:\s*'([^']+)'/g), 30)
})

test('every plugin management status badge has English, and missing config reads as plugin status', async () => {
  const source = read('pages/plugin-management-model.mjs')
  assertEnglish(tableValues(source, 'const statuses', '});', /:\s*'([^']+)'/g), 7)
  const { managementLabel } = await import('../console-ui/src/pages/plugin-management-model.mjs')
  assert.equal(managementLabel({ status: 'enabled' }, 'en'), 'Applied')
  assert.equal(managementLabel({ status: 'missing-config' }, 'en'), 'Not configured')
  assert.equal(managementLabel({ status: 'missing-config' }, 'zh-CN'), '未配置')
  // The AI page keeps its own wording for the same Chinese text.
  assert.equal(translate('en', '未配置'), 'Not set')
})

test('every schedule preset, action mode and calendar option has English', () => {
  const source = read('pages/schedules.tsx')
  assertEnglish(tableValues(source, 'const CRON_PRESETS', '] as const', /labelKey:\s*'([^']+)'/g), 5)
  assertEnglish(tableValues(source, 'const ACTION_MODES', '\n]\n', /labelKey:\s*'([^']+)'/g), 4)
  assertEnglish(tableValues(source, 'const SCHEDULE_KIND_OPTIONS', '\n]\n', /(?:labelKey|badgeKey):\s*'([^']+)'/g), 8)
})

test('every ambient behaviour choice and settings section title has English', () => {
  const ambient = read('pages/ambient-engagement-model.mjs')
  assertEnglish(tableValues(ambient, 'export const BEHAVIOR_CHOICES', '])', /(?:label|hint):\s*'([^']+)'/g), 6)
  const settings = read('pages/settings-model.mjs')
  assertEnglish(tableValues(settings, 'const SECTIONS = {', '\n}\n', /\[\s*'([^']+)'/g), 4)
})
