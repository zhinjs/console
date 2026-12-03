import assert from 'node:assert/strict'
import test from 'node:test'
import { consoleRpcPermission } from '@zhin.js/console-protocol'
import { ambientSettingsPermissions, ambientSettingsWriteAccess } from '../console-ui/src/pages/ambient-engagement-model.mjs'

// #64 `ambient-settings-write-gating`: the 群聊插话 settings save with config:patch (and write 「只观察」
// to /agent/inference); both need agent.configure in protocol 1.10, reading needs ops.config.read.
// The page now asks the protocol table instead of assuming 「只有管理员」.
const only = (...names) => name => names.includes(name)

test('saving needs what config:patch needs, per the protocol table', () => {
  const patch = consoleRpcPermission('config:patch')
  assert.equal(patch, 'agent.configure')
  assert.deepEqual(ambientSettingsWriteAccess(only('ops.config.read')), { allowed: false, missing: [patch] })
  assert.deepEqual(ambientSettingsWriteAccess(only(patch)), { allowed: true, missing: [] })
})

test('changing 「只观察」 also needs the /agent/inference write permission, named once', () => {
  assert.deepEqual(ambientSettingsWriteAccess(only(), { judgeMode: true }), { allowed: false, missing: ['agent.configure'] })
  assert.deepEqual(ambientSettingsWriteAccess(only('agent.configure'), { judgeMode: true }), { allowed: true, missing: [] })
})

test('the 「无权限」 text names the read and write permissions', () => {
  assert.deepEqual(ambientSettingsPermissions(), { read: 'ops.config.read', write: 'agent.configure' })
})
