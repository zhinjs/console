import test from 'node:test'
import assert from 'node:assert/strict'
import {
  marketplaceListView, isCardActivationKey, classifyUpdateCheck, updateCheckFeedback,
  readInstalledPackages, marketplacePluginStatus, pluginManageUrl, pluginConfigUrl,
  activeReleaseCooldown, releaseCooldownDuration, releaseCooldownNotice, releaseCooldownTime,
  nextReleaseCooldownExpiry, releaseCooldownTimerDelay, MAX_TIMER_DELAY_MS,
} from '../console-ui/src/pages/marketplace-view-model.mjs'

test('the list shows loading first, then an error instead of the empty state, then empty or results', () => {
  assert.equal(marketplaceListView({ loading: true, error: 'boom', count: 0 }), 'loading')
  assert.equal(marketplaceListView({ loading: true, error: null, count: 3 }), 'loading')
  assert.equal(marketplaceListView({ loading: false, error: '搜索失败', count: 0 }), 'error')
  // A failed page change must not keep presenting the previous query's plugins as current results.
  assert.equal(marketplaceListView({ loading: false, error: '搜索失败', count: 4 }), 'error')
  assert.equal(marketplaceListView({ loading: false, error: null, count: 0 }), 'empty')
  assert.equal(marketplaceListView({ loading: false, error: '', count: 0 }), 'empty')
  assert.equal(marketplaceListView({ loading: false, error: null, count: 2 }), 'results')
})

test('cards activate on Enter and Space only', () => {
  for (const key of ['Enter', ' ', 'Spacebar']) assert.equal(isCardActivationKey(key), true, key)
  for (const key of ['Tab', 'Escape', 'a', 'ArrowDown', '']) assert.equal(isCardActivationKey(key), false, key)
})

test('update checks are classified as current, available or failed', () => {
  const ok = data => ({ ok: true, status: 200, body: { success: true, data } })
  assert.deepEqual(classifyUpdateCheck(ok([])), { kind: 'current', updates: [] })
  assert.deepEqual(classifyUpdateCheck(ok([{ name: 'a', current: '1.0.0', latest: '1.0.0' }, { name: 'b', current: '', latest: '2.0.0' }])), { kind: 'current', updates: [] })
  const available = classifyUpdateCheck(ok([{ name: 'a', current: '1.0.0', latest: '1.1.0' }, { name: 'b', current: '2.0.0', latest: '2.0.0' }, null]))
  assert.equal(available.kind, 'available')
  assert.deepEqual(available.updates.map(item => item.name), ['a'])

  assert.deepEqual(classifyUpdateCheck({ ok: false, status: 500, body: null }), { kind: 'failed', updates: [], reason: 'HTTP 500' })
  assert.equal(classifyUpdateCheck({ ok: false, status: 403, body: { success: false, error: '无权限' } }).reason, '无权限')
  assert.equal(classifyUpdateCheck({ ok: true, status: 200, body: { success: false, error: 'npm 超时' } }).reason, 'npm 超时')
  assert.equal(classifyUpdateCheck({ ok: true, status: 200, body: { success: false } }).reason, '数据格式错误')
  assert.equal(classifyUpdateCheck({ ok: true, status: 200, body: null }).reason, '数据格式错误')
  assert.equal(classifyUpdateCheck({ ok: true, status: 200, body: { success: true, data: 'x' } }).reason, '数据格式错误')
  assert.equal(classifyUpdateCheck({ error: new Error('network down') }).reason, 'network down')
  assert.equal(classifyUpdateCheck({ error: 'timeout' }).reason, 'timeout')
  assert.equal(classifyUpdateCheck({ error: undefined }).reason, '未知错误')
  assert.equal(classifyUpdateCheck({ error: undefined }, 'en').reason, 'Unknown error')
})

test('update check feedback distinguishes up to date from failure, in both languages', () => {
  assert.deepEqual(updateCheckFeedback({ kind: 'current', updates: [] }), { variant: 'success', description: '已是最新，没有可更新的插件' })
  assert.deepEqual(updateCheckFeedback({ kind: 'available', updates: [{}, {}] }), { variant: 'info', description: '发现 2 个可更新插件' })
  assert.deepEqual(updateCheckFeedback({ kind: 'failed', updates: [], reason: 'HTTP 500' }), { variant: 'error', description: '检查失败：HTTP 500' })
  assert.equal(updateCheckFeedback({ kind: 'current', updates: [] }, 'en').description, 'Already up to date. No plugin updates available.')
  assert.equal(updateCheckFeedback({ kind: 'available', updates: [{}] }, 'en').description, 'Found 1 plugin update(s)')
  assert.equal(updateCheckFeedback({ kind: 'failed', updates: [], reason: 'HTTP 500' }, 'en').description, 'Update check failed: HTTP 500')
})

test('the installed index maps packages to their instances and refuses unreadable lists', () => {
  for (const body of [null, {}, { success: false, data: [] }, { success: true, data: {} }]) assert.equal(readInstalledPackages(body), null)
  assert.equal(readInstalledPackages({ success: true, data: [] }).size, 0)
  const index = readInstalledPackages({ success: true, data: [
    { name: 'a-main', packageName: '@x/a', instanceKey: 'a-main', management: { installed: true, version: '1.0.0' } },
    { name: 'a-second', packageName: '@x/a', instanceKey: 'a-second' },
    { name: 'a-main', packageName: '@x/a', instanceKey: 'a-main' },
    // Loaded plugins may only carry identity inside the management evidence.
    { name: 'b-main', management: { packageName: '@x/b', instanceKey: 'b-main', installed: true, version: '2.0.0' } },
    // Declared, but the Host reports the package missing on disk.
    { name: 'c-main', packageName: '@x/c', instanceKey: 'c-main', management: { installed: false, version: null } },
    { name: 'no-package' }, null, 'junk',
  ] })
  assert.deepEqual([...index.keys()], ['@x/a', '@x/b'])
  assert.deepEqual(index.get('@x/a'), { instanceKeys: ['a-main', 'a-second'], version: '1.0.0' })
  assert.deepEqual(index.get('@x/b'), { instanceKeys: ['b-main'], version: '2.0.0' })
})

test('plugin status prefers a real update, then installed, and separates unknown from not installed', () => {
  const installed = new Map([['@x/a', { instanceKeys: ['a-main', 'a-2'], version: '1.0.0' }]])
  const updates = [{ name: '@x/a', current: '1.0.0', latest: '1.2.0' }, { name: '@x/same', current: '1.0.0', latest: '1.0.0' }]
  assert.deepEqual(marketplacePluginStatus('@x/a', installed, updates),
    { kind: 'update', current: '1.0.0', latest: '1.2.0', version: '1.0.0', instanceKey: 'a-main', instanceCount: 2, releaseCooldown: null })
  assert.deepEqual(marketplacePluginStatus('@x/a', installed, []), { kind: 'installed', version: '1.0.0', instanceKey: 'a-main', instanceCount: 2 })
  // An update entry implies the package is declared even before the installed list arrives.
  assert.equal(marketplacePluginStatus('@x/a', null, updates).kind, 'update')
  assert.equal(marketplacePluginStatus('@x/a', null, updates).instanceKey, null)
  assert.equal(marketplacePluginStatus('@x/same', installed, updates).kind, 'not-installed')
  assert.equal(marketplacePluginStatus('@x/other', null, []).kind, 'unknown')
})

test('navigation targets use the routes that handle updates and settings', () => {
  assert.equal(pluginManageUrl('@x/a', 'a-main'), '/plugins/a-main')
  assert.equal(pluginManageUrl('@x/a', null), '/plugins/%40x%2Fa')
  assert.equal(pluginConfigUrl('a main/1'), '/features/global/a%20main%2F1')
})

test('releaseCooldown (zhinjs/zhin#1250) is read only while it still applies, and malformed markers are ignored', () => {
  const now = Date.parse('2026-12-05T00:00:00.000Z')
  const releaseCooldown = { publishedAt: '2026-12-04T12:00:00.000Z', availableAt: '2026-12-05T12:00:00.000Z', minimumReleaseAge: 1440 }
  const item = { name: '@x/a', current: '1.0.0', latest: '1.2.0', releaseCooldown }
  assert.deepEqual(activeReleaseCooldown(item, now), releaseCooldown)
  // availableAt has passed since the check: the update can be installed now.
  assert.equal(activeReleaseCooldown(item, Date.parse('2026-12-05T12:00:00.000Z')), null)
  for (const marker of [undefined, null, 'soon', {}, { ...releaseCooldown, availableAt: 'later' }, { ...releaseCooldown, minimumReleaseAge: 0 }, { ...releaseCooldown, minimumReleaseAge: '1440' }]) {
    assert.equal(activeReleaseCooldown({ ...item, releaseCooldown: marker }, now), null, JSON.stringify(marker))
  }
  assert.deepEqual(activeReleaseCooldown({ ...item, releaseCooldown: { ...releaseCooldown, publishedAt: undefined } }, now), { ...releaseCooldown, publishedAt: null })

  const installed = new Map([['@x/a', { instanceKeys: ['a-main'], version: '1.0.0' }]])
  assert.deepEqual(marketplacePluginStatus('@x/a', installed, [item], now).releaseCooldown, releaseCooldown)
  assert.equal(marketplacePluginStatus('@x/a', installed, [item], Date.parse('2027-01-01T00:00:00.000Z')).releaseCooldown, null)
  // classifyUpdateCheck keeps the marker on the update it belongs to.
  const available = classifyUpdateCheck({ ok: true, status: 200, body: { success: true, data: [item, { name: '@x/b', current: '1.0.0', latest: '2.0.0' }] } })
  assert.deepEqual(available.updates[0].releaseCooldown, releaseCooldown)
  assert.deepEqual(updateCheckFeedback(available, 'zh-CN', now), { variant: 'info', description: '发现 2 个可更新插件，其中 1 个仍在发布冷却期、暂时装不上' })
  assert.equal(updateCheckFeedback(available, 'en', now).description, 'Found 2 plugin updates; 1 still in the release cooldown and cannot be installed yet')
  assert.deepEqual(updateCheckFeedback(available, 'zh-CN', Date.parse('2027-01-01T00:00:00.000Z')), { variant: 'info', description: '发现 2 个可更新插件' })
})

test('the cooldown notice names the version, the project minimumReleaseAge and when it can be installed, in both languages', () => {
  assert.equal(releaseCooldownDuration(1440), '1 天')
  assert.equal(releaseCooldownDuration(2880, 'en'), '2 days')
  assert.equal(releaseCooldownDuration(60, 'en'), '1 hour')
  assert.equal(releaseCooldownDuration(180), '3 小时')
  assert.equal(releaseCooldownDuration(90, 'en'), '90 min')
  const cooldown = { publishedAt: null, availableAt: '2026-12-05T12:00:00.000Z', minimumReleaseAge: 1440 }
  const at = (iso, locale) => `${locale}@${iso}`
  assert.equal(releaseCooldownNotice('1.2.0', cooldown, 'zh-CN', at),
    '1.2.0 仍在发布冷却期（pnpm minimumReleaseAge 1 天），预计 zh-CN@2026-12-05T12:00:00.000Z 之后才能安装；在此之前更新装不上这个版本。')
  assert.equal(releaseCooldownNotice('1.2.0', cooldown, 'en', at),
    '1.2.0 is still in the release cooldown (pnpm minimumReleaseAge 1 day) and can be installed from about en@2026-12-05T12:00:00.000Z; until then an update cannot install this version.')
  // The default formatter renders a real date, not the raw ISO string.
  assert.doesNotMatch(releaseCooldownNotice('1.2.0', cooldown), /2026-12-05T12/)
})

test('the cooldown timer targets the earliest active availableAt and never exceeds the setTimeout limit', () => {
  const now = Date.parse('2026-12-05T00:00:00.000Z')
  const cooling = availableAt => ({ name: availableAt, current: '1.0.0', latest: '2.0.0', releaseCooldown: { publishedAt: '2026-12-04T00:00:00.000Z', availableAt, minimumReleaseAge: 60 } })
  const items = [cooling('2026-12-06T00:00:00.000Z'), cooling('2026-12-05T01:00:00.000Z'), cooling('2026-12-04T23:00:00.000Z'), { name: 'plain', current: '1.0.0', latest: '2.0.0' }]
  assert.equal(nextReleaseCooldownExpiry(items, now), '2026-12-05T01:00:00.000Z')
  assert.equal(nextReleaseCooldownExpiry([], now), null)
  assert.equal(nextReleaseCooldownExpiry(null, now), null)
  assert.equal(releaseCooldownTimerDelay('2026-12-05T01:00:00.000Z', now), 3_600_000)
  assert.equal(releaseCooldownTimerDelay('2026-12-04T00:00:00.000Z', now), 0)
  assert.equal(MAX_TIMER_DELAY_MS, 2 ** 31 - 1)
  assert.equal(releaseCooldownTimerDelay('2027-12-05T00:00:00.000Z', now), MAX_TIMER_DELAY_MS)
})

test('the installable time names its time zone', () => {
  const text = releaseCooldownTime('2026-12-05T12:00:00.000Z', 'en')
  const zone = new Intl.DateTimeFormat('en', { timeZoneName: 'short' }).formatToParts(new Date('2026-12-05T12:00:00.000Z')).find(part => part.type === 'timeZoneName').value
  assert.ok(text.includes(zone), text)
  assert.ok(text.includes('2026'), text)
})
