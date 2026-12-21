import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  scheduleAddApplied,
  scheduleRemoveApplied,
  scheduleRunApplied,
  scheduleToggleApplied,
  scheduleUpdateApplied,
} from '../console-ui/src/pages/schedule-write-model.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const job = (fields) => ({ id: 'console-a', label: 'console-a', cronExpression: '0 0 9 * * *', scheduleKind: 'solar', actionKind: 'agent', prompt: '早报', enabled: true, ...fields })

test('add: only a job that was not listed before and does what was sent counts as created', () => {
  const request = { type: 'schedule:add', cronExpression: '0 0 9 * * *', prompt: '早报', label: '早报 ' }
  assert.equal(scheduleAddApplied(request, ['console-a'], [job({ label: '早报' })]), false, 'a job listed before is not the new one')
  assert.equal(scheduleAddApplied(request, [], [job({ label: '早报' })]), true)
  assert.equal(scheduleAddApplied(request, [], [job({ label: '晚报' })]), false, 'another label')
  assert.equal(scheduleAddApplied(request, [], [job({ label: '早报', prompt: '别的' })]), false, 'another prompt')
  assert.equal(scheduleAddApplied(request, [], [job({ label: '早报', cronExpression: '0 0 8 * * *' })]), false, 'another time')
  // An unlabelled job is listed under its id.
  assert.equal(scheduleAddApplied({ ...request, label: '' }, [], [job({})]), true)
  // A calendar job's cron is rewritten by the Host: compared by what it does and its kind.
  assert.equal(scheduleAddApplied({ ...request, scheduleKind: 'workday', cronExpression: '0 30 8' }, [], [job({ label: '早报', scheduleKind: 'workday', cronExpression: '0 30 8 * * *' })]), true)
  assert.equal(scheduleAddApplied({ type: 'schedule:add', actionKind: 'webhook', webhook: { url: 'https://a.example/x', method: 'POST' }, label: 'w', cronExpression: '0 0 9 * * *' }, [],
    [job({ label: 'w', actionKind: 'webhook', prompt: '', webhook: { url: 'https://a.example/x', method: 'GET' } })]), false, 'another method')
  assert.equal(scheduleAddApplied(request, [], null), undefined, 'no list → cannot tell')
})

test('update: every field that was sent is stored', () => {
  const before = { cronExpression: '0 0 9 * * *' }
  const request = { type: 'schedule:update', id: 'console-a', cronExpression: '0 0 10 * * *', prompt: '早报', label: '早报' }
  assert.equal(scheduleUpdateApplied(request, before, [job({ label: '早报', cronExpression: '0 0 10 * * *' })]), true)
  assert.equal(scheduleUpdateApplied(request, before, [job({ label: '早报' })]), false, 'old time still stored')
  assert.equal(scheduleUpdateApplied(request, before, []), false, 'job gone')
  assert.equal(scheduleUpdateApplied({ ...request, agent: 'ops' }, before, [job({ label: '早报', cronExpression: '0 0 10 * * *' })]), false, 'agent not applied')
  // Calendar job: the stored cron moved away from the old one.
  const lunar = { ...request, scheduleKind: 'lunar', cronExpression: '0 0 10' }
  assert.equal(scheduleUpdateApplied(lunar, before, [job({ label: '早报', scheduleKind: 'lunar', cronExpression: '0 0 10 * * *' })]), true)
  assert.equal(scheduleUpdateApplied(lunar, before, [job({ label: '早报', scheduleKind: 'lunar', cronExpression: '0 0 9 * * *' })]), undefined, 'still the old cron: cannot tell')
  // Only the calendar changed (cron sent unchanged): the Host rewrote it, so it moved away from the old one.
  assert.equal(scheduleUpdateApplied({ ...request, cronExpression: '0 0 9 * * 1', scheduleKind: 'holiday' }, { cronExpression: '0 0 9 * * 1' }, [job({ label: '早报', scheduleKind: 'holiday', cronExpression: '0 0 9 * * *' })]), true)
})

test('remove, pause and resume read the list', () => {
  assert.equal(scheduleRemoveApplied('console-a', [job({})]), false)
  assert.equal(scheduleRemoveApplied('console-a', [job({ id: 'other' })]), true)
  assert.equal(scheduleToggleApplied('console-a', false, [job({ enabled: false })]), true)
  assert.equal(scheduleToggleApplied('console-a', false, [job({ enabled: true })]), false)
  assert.equal(scheduleToggleApplied('console-a', true, [job({})]), true)
})

test('run: only a manual execution record that was not there before proves it; otherwise unknown', () => {
  const runs = [{ runId: 'r1', jobId: 'console-a', source: 'manual' }]
  assert.equal(scheduleRunApplied({ id: 'console-a', knownRunIds: ['r1'] }, { runs: [...runs, { runId: 'r2', jobId: 'console-a', source: 'manual' }] }), true)
  assert.equal(scheduleRunApplied({ id: 'console-a', knownRunIds: ['r1'] }, { runs: [...runs, { runId: 'r3', jobId: 'console-a', source: 'scheduled' }] }), false, 'a scheduled run is not this one')
  assert.equal(scheduleRunApplied({ id: 'console-a', knownRunIds: ['r1'] }, { runs: [...runs, { runId: 'r4', jobId: 'other', source: 'manual' }] }), false, 'another job')
  assert.equal(scheduleRunApplied({ id: 'console-a', knownRunIds: ['r1'], heartbeat: true }, { runs }), undefined, 'an idle heartbeat leaves no record')
  assert.equal(scheduleRunApplied({ id: 'console-a', knownRunIds: null }, { runs }), undefined, 'no baseline')
  assert.equal(scheduleRunApplied({ id: 'console-a', knownRunIds: [] }, { runs: null }), undefined, 'no records')
})

test('update: tools, tool arguments, webhook body and delivery target are compared when sent', () => {
  const before = { cronExpression: '0 0 9 * * *' }
  const base = { type: 'schedule:update', id: 'console-a', cronExpression: '0 0 9 * * *', prompt: '早报', label: '早报' }
  const stored = job({ label: '早报', tools: ['b', 'a'], context: { target: { channel: 'im', scene: { platform: 'qq', endpointKey: 'bot1', sceneId: 'g1', kind: 'group' } } } })
  assert.equal(scheduleUpdateApplied({ ...base, tools: ['a', 'b'] }, before, [stored]), true)
  assert.equal(scheduleUpdateApplied({ ...base, tools: ['a'] }, before, [stored]), false)
  assert.equal(scheduleUpdateApplied({ ...base, context: { target: { platform: 'qq', sceneId: 'g1', scene: { endpointKey: 'bot1' } } } }, before, [stored]), true)
  assert.equal(scheduleUpdateApplied({ ...base, context: { target: { platform: 'qq', sceneId: 'g2' } } }, before, [stored]), false, 'another group')
  assert.equal(scheduleUpdateApplied({ ...base, context: { target: { platform: 'qq', sceneId: 'g1' } } }, before, [job({ label: '早报' })]), false, 'no target stored')
  assert.equal(scheduleUpdateApplied({ ...base, context: { target: { platform: 'qq', sceneId: 'g1', sceneType: 'private' } } }, before, [stored]), false, 'another scene kind')
  const hook = { type: 'schedule:update', id: 'console-a', cronExpression: '0 0 9 * * *', actionKind: 'webhook', label: '早报' }
  const storedHook = (webhook) => job({ label: '早报', actionKind: 'webhook', prompt: '', webhook: { url: 'https://a.example/x', method: 'POST', ...webhook } })
  const sent = (webhook) => ({ ...hook, webhook: { url: 'https://a.example/x', method: 'POST', ...webhook } })
  assert.equal(scheduleUpdateApplied(sent({}), before, [storedHook({ body: 'old' })]), false, 'a cleared body is still stored')
  assert.equal(scheduleUpdateApplied(sent({ headers: { 'X-Env': 'prod' } }), before, [storedHook({ headers: { 'X-Env': 'prod' } })]), true)
  assert.equal(scheduleUpdateApplied(sent({ headers: { 'X-Env': 'prod' } }), before, [storedHook({ headers: { 'X-Env': 'dev' } })]), false)
  assert.equal(scheduleUpdateApplied(sent({ headers: { Authorization: 'Bearer new' } }), before, [storedHook({ headers: { Authorization: '***' } })]), undefined, 'masked value cannot be read back')
  const tool = { type: 'schedule:update', id: 'console-a', cronExpression: '0 0 9 * * *', actionKind: 'tool', tool: 'weather', label: '早报' }
  assert.equal(scheduleUpdateApplied({ ...tool, toolArgs: { city: 'sh', days: 1 } }, before, [job({ label: '早报', actionKind: 'tool', prompt: '', tool: 'weather', toolArgs: { days: 1, city: 'sh' } })]), true)
  assert.equal(scheduleUpdateApplied({ ...tool, toolArgs: { city: 'bj' } }, before, [job({ label: '早报', actionKind: 'tool', prompt: '', tool: 'weather', toolArgs: { city: 'sh' } })]), false)
})

test('schedules page sends every write through one ActionReceipt and never replays an unknown outcome', () => {
  const source = read('console-ui/src/pages/schedules.tsx')
  assert.match(source, /useActionReceipt\(\{/)
  assert.match(source, /const busy = receiptBlocksActions\(receipt\.state\)/)
  for (const type of ['schedule:run', 'schedule:remove', "'schedule:resume' : 'schedule:pause'"]) assert.ok(source.includes(type), type)
  // Writes happen only inside the receipt's submit: no direct handler sends them any more.
  assert.equal((source.match(/type: 'schedule:(?:run|remove|pause|resume)'/g) ?? []).length, 2, 'run and remove sent once each, in submit')
  assert.doesNotMatch(source, /toastSuccess|setSubmitting|setRunningId|setTogglePending|setDeleteTarget/)
  assert.match(source, /danger: true,[\s\S]{0,80}confirmLabel: i18n\.t\('删除'\)/)
  assert.match(source, /disabled=\{busy \|\| !canSubmit\}/, 'save stays disabled while a write is busy or unknown')
  assert.match(source, /verify: async/)
  // An engine that is not wired lists nothing: that proves nothing, and a fresh 「not there」 stays unknown.
  assert.match(source, /capabilities\?\.persistent === true/)
  assert.match(source, /SENT_AT\.set\(plan, Date\.now\(\)\)/, "the grace window starts when the request is sent")
  assert.match(source, /Date\.now\(\) - \(SENT_AT\.get\(plan\) \?\? 0\) < VERIFY_GRACE_MS/)
})
