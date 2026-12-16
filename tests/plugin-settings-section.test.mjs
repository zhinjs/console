import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  filterExcludedValidation,
  preserveExcludedFields,
  resolveExcludedFields,
  shouldAutoApplyConfig,
  validationPathRootField,
} from '../console-ui/src/components/PluginConfigForm/exclude-fields-model.mjs'
import { SCOPE_TABS, SCOPE_TAB_LABELS, SCOPE_TAB_PERMISSIONS, resolveScopeTab, scopeHref } from '../console-ui/src/scope/scope-tree.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

const src = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

test('resolveExcludedFields deduplicates fields and auto-excludes endpoints for adapters when enabled', () => {
  assert.deepEqual(resolveExcludedFields(['overrides'], ['endpoints', 'overrides']), ['overrides', 'endpoints'])
  assert.deepEqual(resolveExcludedFields([], undefined, { isAdapter: true, excludeAdapterEndpoints: true }), ['endpoints'])
  assert.deepEqual(resolveExcludedFields([], undefined, { isAdapter: true, excludeAdapterEndpoints: false }), [])
  assert.deepEqual(resolveExcludedFields([], undefined, { isAdapter: false, excludeAdapterEndpoints: true }), [])
})

test('preserveExcludedFields keeps YAML endpoints untouched and never invents absent excluded keys', () => {
  const yamlBaseline = {
    reconnectDelay: 3000,
    endpoints: [{ name: 'bot-1', token: '${BOT_TOKEN}' }],
  }
  // Draft changed reconnectDelay and accidentally dropped or mutated endpoints.
  const draftWithoutEndpoints = { reconnectDelay: 5000 }
  assert.deepEqual(
    preserveExcludedFields(draftWithoutEndpoints, yamlBaseline, ['endpoints']),
    { reconnectDelay: 5000, endpoints: [{ name: 'bot-1', token: '${BOT_TOKEN}' }] },
  )

  const draftWithMutatedEndpoints = { reconnectDelay: 5000, endpoints: [] }
  assert.deepEqual(
    preserveExcludedFields(draftWithMutatedEndpoints, yamlBaseline, ['endpoints']),
    { reconnectDelay: 5000, endpoints: [{ name: 'bot-1', token: '${BOT_TOKEN}' }] },
  )

  // Baseline had no endpoints key: draft-invented endpoints default is stripped.
  const baselineWithoutEndpoints = { reconnectDelay: 3000 }
  assert.deepEqual(
    preserveExcludedFields({ reconnectDelay: 5000, endpoints: [] }, baselineWithoutEndpoints, ['endpoints']),
    { reconnectDelay: 5000 },
  )

  // Primitive configs (e.g. log_level) pass through untouched.
  assert.equal(preserveExcludedFields('debug', 'info', ['endpoints']), 'debug')
})

test('filterExcludedValidation ignores errors on excluded fields across path formats but keeps other errors', () => {
  assert.equal(validationPathRootField('endpoints'), 'endpoints')
  assert.equal(validationPathRootField('endpoints.0.token'), 'endpoints')
  assert.equal(validationPathRootField('endpoints[0].token'), 'endpoints')
  assert.equal(validationPathRootField('$.endpoints'), 'endpoints')
  assert.equal(validationPathRootField('$.endpoints[0].token'), 'endpoints')
  assert.equal(validationPathRootField('$["endpoints"][0]'), 'endpoints')
  assert.equal(validationPathRootField('/endpoints/0/token'), 'endpoints')
  assert.equal(validationPathRootField('$.reconnectDelay'), 'reconnectDelay')
  assert.equal(validationPathRootField(''), null)

  // Only excluded field failed -> becomes valid.
  const onlyEndpointsInvalid = {
    valid: false,
    schemaAvailable: true,
    errors: [
      { path: '$.endpoints[0].token', message: 'Required' },
      { path: '/endpoints/0/name', message: 'Invalid' },
    ],
    missingEnv: [],
  }
  assert.deepEqual(filterExcludedValidation(onlyEndpointsInvalid, ['endpoints']), {
    valid: true,
    schemaAvailable: true,
    errors: [],
    missingEnv: [],
  })

  // Mixed errors -> excluded field stripped, real global field error kept.
  const mixedInvalid = {
    valid: false,
    schemaAvailable: true,
    errors: [
      { path: '$.endpoints[0].token', message: 'Required' },
      { path: '$.reconnectDelay', message: 'Must be >= 0' },
    ],
    missingEnv: [],
  }
  assert.deepEqual(filterExcludedValidation(mixedInvalid, ['endpoints']), {
    valid: false,
    schemaAvailable: true,
    errors: [{ path: '$.reconnectDelay', message: 'Must be >= 0' }],
    missingEnv: [],
  })
})

test('shouldAutoApplyConfig dispatches config:apply only when Host supports apply and save is not settled', () => {
  const rev = 'rev-2'
  assert.equal(shouldAutoApplyConfig({ revision: rev }, false), false)
  assert.equal(shouldAutoApplyConfig({ revision: rev }, true), true)

  // Stale application from older revision -> needs config:apply.
  const staleSave = {
    revision: rev,
    application: { operationId: 'op-1', sourceRevision: 'rev-1', saved: true, generation: 1, applicationRevision: 1, groups: [] },
  }
  assert.equal(shouldAutoApplyConfig(staleSave, true), true)

  // Already applied for the new revision -> no redundant apply needed.
  const appliedSave = {
    revision: rev,
    application: {
      operationId: 'op-2',
      sourceRevision: rev,
      saved: true,
      generation: 2,
      applicationRevision: 2,
      groups: [{ id: 'plugin-host:icqq', effect: 'in-place', status: 'applied', paths: [['icqq']], dependsOn: [] }],
    },
  }
  assert.equal(shouldAutoApplyConfig(appliedSave, true), false)

  // Already settled as restart-pending for the new revision -> no redundant apply needed.
  const restartPendingSave = {
    revision: rev,
    application: {
      operationId: 'op-3',
      sourceRevision: rev,
      saved: true,
      generation: 2,
      applicationRevision: 2,
      groups: [{ id: 'plugin-host:icqq', effect: 'restart-process', status: 'restart-pending', paths: [['icqq']], dependsOn: [] }],
    },
  }
  assert.equal(shouldAutoApplyConfig(restartPendingSave, true), false)
})

test('SCOPE_TABS.adapter includes settings tab and PluginSettingsSection is wired across Adapter, Config, Plugins, and Global Feature pages', async () => {
  assert.deepEqual(SCOPE_TABS.adapter, ['overview', 'features', 'roles', 'settings', 'records'])
  assert.equal(SCOPE_TAB_LABELS.settings, '设置')
  assert.deepEqual(SCOPE_TAB_PERMISSIONS.settings, ['ops.config.read', 'endpoint.view', 'endpoint.manage', 'endpoint.operate'])
  assert.equal(resolveScopeTab('adapter', 'settings'), 'settings')
  assert.equal(scopeHref({ adapter: 'slack' }, 'settings'), '/scope/slack?tab=settings')
  assert.equal(englishMessages['设置'], 'Settings')
  assert.equal(englishMessages['保存并生效'], 'Save & apply')

  const [section, adapterPage, configPage, pluginsPage, globalConfigPage] = await Promise.all([
    src('components/PluginSettingsSection.tsx'),
    src('pages/scope/adapter-page.tsx'),
    src('pages/config.tsx'),
    src('pages/plugins.tsx'),
    src('pages/features/global-config.tsx'),
  ])

  assert.match(section, /export function PluginSettingsSection/)
  assert.match(section, /autoApply = true/)
  assert.match(section, /excludeAdapterEndpoints=\{!includeAdapterEndpoints\}/)

  assert.match(adapterPage, /PluginSettingsSection/)
  assert.match(adapterPage, /excludeFields=\{\['endpoints'\]\}/)
  assert.match(adapterPage, /adapterContext="scope-tab"/)
  assert.doesNotMatch(adapterPage, /\/ops\/config\?plugin=/)

  assert.match(configPage, /<PluginSettingsSection/)
  assert.match(pluginsPage, /<PluginSettingsSection/)
  assert.match(globalConfigPage, /<PluginSettingsSection/)
})
