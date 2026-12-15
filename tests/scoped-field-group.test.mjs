import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_DIRECT_EDITABLE_LIMIT, bucketScopedFields, readOnlyEditTarget, sameFieldValue,
} from '../console-ui/src/pages/features/scoped-field-group-model.mjs'

const field = (name, over = {}) => ({
  name,
  editable: true,
  schema: { type: 'string' },
  overridden: false,
  source: 'global',
  badge: 'global',
  effective: `${name}-val`,
  stored: undefined,
  ...over,
})

test('bucketScopedFields: ≤ 3 editable fields with none customized show directly in primary', () => {
  assert.equal(DEFAULT_DIRECT_EDITABLE_LIMIT, 3)
  const fields = [field('a'), field('b'), field('c')]
  const buckets = bucketScopedFields(fields)
  assert.deepEqual(buckets.primary.map(item => item.name), ['a', 'b', 'c'])
  assert.deepEqual(buckets.more, [])
  assert.deepEqual(buckets.readOnly, [])
})

test('bucketScopedFields: > 3 unmodified editable fields tuck into more', () => {
  const fields = [field('a'), field('b'), field('c'), field('d')]
  const buckets = bucketScopedFields(fields)
  assert.deepEqual(buckets.primary, [])
  assert.deepEqual(buckets.more.map(item => item.name), ['a', 'b', 'c', 'd'])
  assert.deepEqual(buckets.readOnly, [])
})

test('bucketScopedFields: mixed customized + unmodified puts customized in primary and unmodified in more', () => {
  const fields = [
    field('a'),
    field('b', { overridden: true, stored: 'custom-b', effective: 'custom-b', source: 'endpoint' }),
    field('c'),
  ]
  const buckets = bucketScopedFields(fields)
  assert.deepEqual(buckets.primary.map(item => item.name), ['b'])
  assert.deepEqual(buckets.more.map(item => item.name), ['a', 'c'])
  assert.deepEqual(buckets.readOnly, [])
})

test('bucketScopedFields: read-only fields are always separated from editable buckets', () => {
  const fields = [
    field('text'),
    field('mention', { editable: false }),
    field('token', { editable: false }),
    field('limit', { editable: false }),
  ]
  const buckets = bucketScopedFields(fields)
  assert.deepEqual(buckets.primary.map(item => item.name), ['text'])
  assert.deepEqual(buckets.more, [])
  assert.deepEqual(buckets.readOnly.map(item => item.name), ['mention', 'token', 'limit'])
})

test('bucketScopedFields: handles empty list and all-customized fields cleanly', () => {
  assert.deepEqual(bucketScopedFields([]), { primary: [], more: [], readOnly: [] })
  const allCustom = [
    field('a', { overridden: true }),
    field('b', { overridden: true }),
    field('c', { overridden: true }),
    field('d', { overridden: true }),
  ]
  const buckets = bucketScopedFields(allCustom)
  assert.deepEqual(buckets.primary.map(item => item.name), ['a', 'b', 'c', 'd'])
  assert.deepEqual(buckets.more, [])
})

test('readOnlyEditTarget links conversation read-only fields to parent when editable there, else global', () => {
  const convScope = { level: 'conversation', adapter: 'qq', endpoint: 'bot1', kind: 'group', id: '100' }
  assert.deepEqual(
    readOnlyEditTarget('conversation', convScope, 'welcome', ['global', 'adapter', 'endpoint', 'conversation']),
    { kind: 'parent', href: '/scope/qq/bot1?tab=features' },
  )
  assert.deepEqual(
    readOnlyEditTarget('conversation', convScope, 'welcome', ['global', 'adapter', 'conversation']),
    { kind: 'parent', href: '/scope/qq?tab=features' },
  )
  assert.deepEqual(
    readOnlyEditTarget('conversation', convScope, 'welcome', ['global', 'conversation']),
    { kind: 'global', href: '/features/global/welcome' },
  )
  assert.deepEqual(
    readOnlyEditTarget('endpoint', { level: 'endpoint', adapter: 'qq', endpoint: 'bot1' }, 'welcome', ['global', 'endpoint']),
    { kind: 'global', href: '/features/global/welcome' },
  )
})

test('sameFieldValue compares primitives, objects, arrays and undefined accurately', () => {
  assert.equal(sameFieldValue('a', 'a'), true)
  assert.equal(sameFieldValue(undefined, undefined), true)
  assert.equal(sameFieldValue(undefined, ''), false)
  assert.equal(sameFieldValue({ a: 1, b: [2] }, { a: 1, b: [2] }), true)
  assert.equal(sameFieldValue({ a: 1 }, { a: 2 }), false)
})

test('FeatureLevelPanel uses zero-jargon copy and delegates field layout to ScopedFieldGroup', () => {
  const panel = readFileSync(new URL('../console-ui/src/pages/features/feature-level-panel.tsx', import.meta.url), 'utf8')
  const group = readFileSync(new URL('../console-ui/src/pages/features/ScopedFieldGroup.tsx', import.meta.url), 'utf8')
  // Zero inheritance jargon in panel
  for (const jargon of ['没有覆盖的字段继承', '本层有覆盖', '移除此层全部覆盖', '本层覆盖开关', '继承自{0}', '被 {0} 锁定']) {
    assert.ok(!panel.includes(jargon), `panel should not contain jargon: ${jargon}`)
  }
  // Clean plain-language labels and ScopedFieldGroup wiring
  assert.match(panel, /<ScopedFieldGroup/)
  assert.match(panel, /i18n\.t\('已自定义'\)/)
  assert.match(panel, /i18n\.t\('恢复默认'\)/)
  assert.match(panel, /i18n\.t\('由全局关闭'\)/)
  assert.match(panel, /i18n\.t\('由适配器关闭'\)/)
  assert.match(panel, /i18n\.t\('由账号关闭'\)/)
  assert.match(panel, /i18n\.t\('去修改 →'\)/)
  assert.match(group, /bucketScopedFields\(fields\)/)
  assert.match(group, /i18n\.t\('更多设置 \(\{0\}\)'/)
  assert.match(group, /i18n\.t\('当前生效值（只读）'\)/)
})
