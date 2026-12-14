import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { createElement } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { installEnglishCatalog, translate } from '../console-ui/src/i18n/locale.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'
import * as model from '../console-ui/src/pages/inference/model.mjs'

installEnglishCatalog(englishMessages)

function text(node) {
  return Array.isArray(node)
    ? node.map(text).join('')
    : node && typeof node === 'object'
      ? text(node.props?.children)
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : ''
}

test('harnessProfile parameter helpers preserve other parameters and omit harnessProfile on auto', () => {
  assert.equal(model.readHarnessProfile(undefined), 'auto')
  assert.equal(model.readHarnessProfile({}), 'auto')
  assert.equal(model.readHarnessProfile({ harnessProfile: 'unknown' }), 'auto')
  assert.equal(model.readHarnessProfile({ harnessProfile: 'minimal' }), 'minimal')
  assert.equal(model.readHarnessProfile({ harnessProfile: 'standard' }), 'standard')
  assert.equal(model.readHarnessProfile({ harnessProfile: 'guided' }), 'guided')

  assert.deepEqual(
    model.omitHarnessProfile({ temperature: 0.7, harnessProfile: 'guided' }),
    { temperature: 0.7 },
  )
  assert.deepEqual(
    model.withHarnessProfile({ temperature: 0.7, harnessProfile: 'guided' }, 'auto'),
    { temperature: 0.7 },
  )
  assert.equal(
    Object.hasOwn(model.withHarnessProfile({ temperature: 0.7, harnessProfile: 'guided' }, 'auto'), 'harnessProfile'),
    false,
  )
  assert.deepEqual(
    model.withHarnessProfile({ temperature: 0.7 }, 'minimal'),
    { temperature: 0.7, harnessProfile: 'minimal' },
  )

  const originalSchema = {
    type: 'object',
    properties: {
      temperature: { type: 'number' },
      harnessProfile: { type: 'string' },
    },
    required: ['temperature', 'harnessProfile'],
  }
  const stripped = model.stripHarnessProfileFromSchema(originalSchema)
  assert.deepEqual(Object.keys(stripped.properties), ['temperature'])
  assert.deepEqual(stripped.required, ['temperature'])
  assert.ok(Object.hasOwn(originalSchema.properties, 'harnessProfile'), 'original schema is not mutated')
})

test('harnessProfileOptions and harnessProfileHelperText localize cleanly and handle missing benchmark', () => {
  assert.deepEqual(
    model.harnessProfileOptions('zh-CN'),
    [
      { value: 'auto', label: '自动（按权威榜单推荐）' },
      { value: 'minimal', label: '极简（强模型 · 精简提示词）' },
      { value: 'standard', label: '均衡（标准默认）' },
      { value: 'guided', label: '护航（弱模型 · 强约束与纠偏）' },
    ],
  )
  assert.equal(model.harnessProfileOptions('en')[0].label, 'Auto (recommended by benchmarks)')

  assert.equal(
    model.harnessProfileHelperText(undefined, 'zh-CN'),
    '默认按权威榜单自动分档；安全护栏（权限、审批、脱敏、预算）三档保持一致。',
  )
  assert.match(model.harnessProfileHelperText(undefined, 'en'), /Selected automatically from public benchmarks/)

  const benchmark = {
    effectiveProfile: 'minimal',
    recommendedProfile: 'minimal',
    matched: true,
    family: 'claude-sonnet-4',
    sources: ['artificial-analysis', 'bfcl', 'tau-bench', 'livebench'],
    updatedAt: '2026-12-01',
  }
  assert.equal(
    model.harnessProfileHelperText(benchmark, 'zh-CN'),
    '榜单推荐：极简（依据 Artificial Analysis / BFCL / τ-bench / LiveBench，更新于 2026-12-01）· 安全护栏三档一致',
  )
  assert.equal(
    model.harnessProfileHelperText(benchmark, 'en'),
    'Benchmark recommendation: Minimal (based on Artificial Analysis / BFCL / τ-bench / LiveBench, updated 2026-12-01) · safety guardrails identical across tiers',
  )
  assert.equal(
    model.harnessProfileHelperText({ ...benchmark, sources: ['bfcl', 'custom-bench'] }, 'zh-CN'),
    '榜单推荐：极简（依据 BFCL / custom-bench，更新于 2026-12-01）· 安全护栏三档一致',
  )

  assert.equal(
    model.harnessProfileHelperText({ ...benchmark, matched: false, recommendedProfile: 'standard' }, 'zh-CN'),
    '未匹配到权威榜单，默认均衡 · 安全护栏三档一致',
  )
})

test('profileBenchmark prefers view.profileBenchmarks and falls back to profile.benchmark', () => {
  const fromView = {
    effectiveProfile: 'minimal',
    recommendedProfile: 'minimal',
    matched: true,
    family: 'from-view',
    sources: ['artificial-analysis'],
    updatedAt: '2026-12-01',
  }
  const fromProfile = {
    effectiveProfile: 'guided',
    recommendedProfile: 'guided',
    matched: true,
    family: 'from-profile',
    sources: ['bfcl'],
    updatedAt: '2026-11-01',
  }
  assert.strictEqual(
    model.profileBenchmark({ profileBenchmarks: { p1: fromView } }, { id: 'p1', benchmark: fromProfile }),
    fromView,
  )
  assert.strictEqual(
    model.profileBenchmark({ profileBenchmarks: {} }, { id: 'p1', benchmark: fromProfile }),
    fromProfile,
  )
  assert.equal(model.profileBenchmark({}, { id: 'p1' }), undefined)
})

test('profileHarnessTag stays clean: omits legacy & auto-standard, shows minimal/guided and manual standard', () => {
  // Older Host with neither parameters.harnessProfile nor benchmark
  assert.equal(model.profileHarnessTag({ parameters: {} }, 'zh-CN'), null)

  // Auto standard stays hidden to keep rows uncluttered
  assert.equal(
    model.profileHarnessTag({
      parameters: {},
      benchmark: {
        effectiveProfile: 'standard',
        recommendedProfile: 'standard',
        matched: true,
        family: 'mid-tier',
        sources: ['BFCL'],
        updatedAt: '2026-12-01',
      },
    }, 'zh-CN'),
    null,
  )

  // Manual standard override IS shown
  const manualStandard = model.profileHarnessTag({
    parameters: { harnessProfile: 'standard' },
  }, 'zh-CN')
  assert.equal(manualStandard.tier, 'standard')
  assert.equal(manualStandard.label, '均衡')
  assert.equal(manualStandard.manual, true)
  assert.equal(manualStandard.title, '推理策略：均衡（手动指定）')

  // Auto minimal shows benchmark tooltip (formatting kebab-case source IDs)
  const autoMinimal = model.profileHarnessTag({
    parameters: {},
    benchmark: {
      effectiveProfile: 'minimal',
      recommendedProfile: 'minimal',
      matched: true,
      family: 'opus',
      sources: ['artificial-analysis', 'bfcl', 'livebench'],
      updatedAt: '2026-12-01',
    },
  }, 'zh-CN')
  assert.equal(autoMinimal.tier, 'minimal')
  assert.equal(autoMinimal.label, '极简')
  assert.equal(autoMinimal.manual, false)
  assert.equal(autoMinimal.title, '推理策略：极简（按榜单自动分档：Artificial Analysis / BFCL / LiveBench，更新于 2026-12-01）')

  // Manual guided overriding a minimal recommendation
  const manualGuided = model.profileHarnessTag({
    parameters: { harnessProfile: 'guided' },
  }, 'en', {
    effectiveProfile: 'guided',
    recommendedProfile: 'minimal',
    override: 'guided',
    matched: true,
    family: 'opus',
    sources: ['artificial-analysis', 'tau-bench'],
    updatedAt: '2026-12-01',
  })
  assert.equal(manualGuided.tier, 'guided')
  assert.equal(manualGuided.label, 'Guided')
  assert.equal(manualGuided.manual, true)
  assert.equal(
    manualGuided.title,
    'Harness profile: Guided (manual override; benchmark recommends Minimal based on Artificial Analysis / τ-bench)',
  )
})

function makeView() {
  return {
    rootId: '/host',
    ownerId: 'host',
    revision: 1,
    hostAdministrator: true,
    deployment: [],
    drivers: [
      {
        owner: 'root',
        id: 'openai',
        contractVersion: '1',
        label: 'OpenAI Compatible',
        authentication: ['api-key'],
        modelContracts: [{ protocol: 'chat', kinds: ['language'] }],
      },
    ],
    services: {
      s1: {
        id: 's1',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        label: 'Primary Cloud',
        driver: { owner: 'root', id: 'openai', contractVersion: '1' },
        options: {},
        models: {
          'frontier-model': { id: 'frontier-model', protocol: 'chat', kinds: ['language'], toolCalling: true },
          'mid-model': { id: 'mid-model', protocol: 'chat', kinds: ['language'] },
          'small-model': { id: 'small-model', protocol: 'chat', kinds: ['language'] },
          'legacy-model': { id: 'legacy-model', protocol: 'chat', kinds: ['language'] },
        },
      },
    },
    accounts: {
      a1: {
        id: 'a1',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        serviceId: 's1',
        incarnation: 'inc-1',
        label: 'Main Key',
        authentication: { method: 'api-key' },
      },
    },
    profiles: {
      p_minimal: {
        id: 'p_minimal',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'a1',
        model: 'frontier-model',
        label: 'Frontier',
        parameters: { temperature: 0.3 },
      },
      p_auto_standard: {
        id: 'p_auto_standard',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'a1',
        model: 'mid-model',
        label: 'Mid Auto',
        parameters: {},
      },
      p_manual_guided: {
        id: 'p_manual_guided',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'a1',
        model: 'small-model',
        label: 'Small Guided',
        parameters: { temperature: 0.2, harnessProfile: 'guided' },
      },
      p_legacy: {
        id: 'p_legacy',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'a1',
        model: 'legacy-model',
        label: 'Legacy Host Model',
        parameters: {},
      },
    },
    profileBenchmarks: {
      p_minimal: {
        effectiveProfile: 'minimal',
        recommendedProfile: 'minimal',
        matched: true,
        family: 'frontier',
        sources: ['artificial-analysis', 'bfcl', 'tau-bench'],
        updatedAt: '2026-12-01',
      },
      p_auto_standard: {
        effectiveProfile: 'standard',
        recommendedProfile: 'standard',
        matched: true,
        family: 'mid',
        sources: ['bfcl'],
        updatedAt: '2026-12-01',
      },
    },
    statuses: {},
    purposes: { defaults: { chat: 'p_minimal' } },
  }
}

async function renderProfiles(view, { locale = 'zh-CN', savePlan } = {}) {
  const runtime = pageRuntime()
  const savedPlans = []
  const dependencies = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    '../../i18n': { useI18n: () => ({ locale, t: (message, values, context) => translate(locale, message, values, context) }) },
    '@zhin.js/console-ui': {
      Badge: 'badge',
      Button: 'button',
      Input: 'input',
      SelectField: 'select',
      Card: 'card',
      ErrorAlert: 'error',
      Dialog: props => (props.open ? createElement('dialog', props) : null),
      DialogContent: 'content',
      DialogHeader: 'header',
      DialogTitle: 'title',
      DialogDescription: 'description',
      useConfirm: () => ({ confirm: async () => false, ConfirmDialog: null }),
    },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../../components/toast': { useToast: () => ({ success: () => {} }) },
    './SchemaFields': { SchemaFields: 'schema' },
    './ModelCapabilities': { ModelCapabilities: 'capabilities' },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    './model.mjs': model,
  }
  async function load(file) {
    const output = ts.transpileModule(
      await readFile(new URL(`../console-ui/src/pages/inference/${file}`, import.meta.url), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
    ).outputText
    const mod = { exports: {} }
    new Function('require', 'module', 'exports', output)(name => {
      assert.ok(name in dependencies, name)
      return dependencies[name]
    }, mod, mod.exports)
    return mod.exports
  }
  dependencies['./SupportInfo'] = await load('SupportInfo.tsx')
  const { Profiles } = await load('Profiles.tsx')
  const management = {
    view,
    source: { view },
    busy: false,
    pending: null,
    canConfigure: true,
    error: '',
    active: () => true,
    setError: assert.fail,
    request: async () => ({ inputSchema: { type: 'object', properties: { temperature: { type: 'number' } } } }),
    savePlan: async (plan) => {
      savedPlans.push(plan)
      return savePlan ? savePlan(plan) : true
    },
  }
  runtime.mount(() => createElement(Profiles, { management, onCreateAccount: () => {} }))
  await runtime.settle()
  return { runtime, savedPlans, all: () => nodes(runtime.value), text: () => text(runtime.value) }
}

test('Profiles list displays harness tags only for minimal/guided or manual override, and ProfileForm edits & saves cleanly', async () => {
  const f = await renderProfiles(makeView())

  // Only p_minimal (auto minimal) and p_manual_guided (manual guided) render harness tags
  const harnessTags = f.all().filter(node => node.props?.['data-profile-tag'] === 'harness')
  assert.equal(harnessTags.length, 2)
  assert.deepEqual(
    harnessTags.map(tag => [tag.props['data-harness-profile'], tag.props['data-harness-source'], text(tag)]),
    [
      ['minimal', 'auto', '极简'],
      ['guided', 'manual', '护航'],
    ],
  )
  assert.match(harnessTags[0].props.title, /Artificial Analysis \/ BFCL \/ τ-bench/)

  // Open edit dialog for p_minimal (has benchmark, no manual override)
  const editFrontier = f.all().find(node => node.type === 'button' && node.props?.['aria-label'] === '编辑 Frontier')
  assert.ok(editFrontier)
  editFrontier.props.onClick()
  await f.runtime.settle()

  const selects = f.all().filter(node => node.type === 'select')
  const harnessSelect = selects.find(s => s.props.options?.some(opt => opt.value === 'minimal'))
  assert.ok(harnessSelect, 'harness profile SelectField is rendered')
  assert.equal(harnessSelect.props.value, 'auto')
  assert.deepEqual(harnessSelect.props.options.map(opt => opt.value), ['auto', 'minimal', 'standard', 'guided'])

  const hint = f.all().find(node => node.props?.['data-harness-profile-hint'] !== undefined)
  assert.ok(hint)
  assert.equal(
    text(hint),
    '榜单推荐：极简（依据 Artificial Analysis / BFCL / τ-bench，更新于 2026-12-01）· 安全护栏三档一致',
  )

  // Switch to explicit 'guided' and submit
  harnessSelect.props.onValueChange('guided')
  await f.runtime.settle()
  const form = f.all().find(node => node.type === 'form')
  await form.props.onSubmit({ preventDefault() {} })
  await f.runtime.settle()

  assert.equal(f.savedPlans.length, 1)
  assert.deepEqual(f.savedPlans[0].profiles.p_minimal.parameters, {
    temperature: 0.3,
    harnessProfile: 'guided',
  })

  // Now edit p_manual_guided (has parameters.harnessProfile = 'guided', no benchmark)
  const editSmall = f.all().find(node => node.type === 'button' && node.props?.['aria-label'] === '编辑 Small Guided')
  assert.ok(editSmall)
  editSmall.props.onClick()
  await f.runtime.settle()

  // SchemaFields must NOT receive harnessProfile as an extra parameter
  const schemaNode = f.all().find(node => node.type === 'schema')
  assert.ok(schemaNode)
  assert.deepEqual(schemaNode.props.value, { temperature: 0.2 })

  // Helper note falls back to generic copy when host omits benchmark
  const genericHint = f.all().find(node => node.props?.['data-harness-profile-hint'] !== undefined)
  assert.equal(
    text(genericHint),
    '默认按权威榜单自动分档；安全护栏（权限、审批、脱敏、预算）三档保持一致。',
  )

  // Reset to 'auto' and save -> harnessProfile is omitted from saved parameters
  const harnessSelect2 = f.all().filter(node => node.type === 'select').find(s => s.props.options?.some(opt => opt.value === 'minimal'))
  assert.equal(harnessSelect2.props.value, 'guided')
  harnessSelect2.props.onValueChange('auto')
  await f.runtime.settle()

  const form2 = f.all().find(node => node.type === 'form')
  await form2.props.onSubmit({ preventDefault() {} })
  await f.runtime.settle()

  assert.equal(f.savedPlans.length, 2)
  assert.deepEqual(f.savedPlans[1].profiles.p_manual_guided.parameters, { temperature: 0.2 })
  assert.equal(Object.hasOwn(f.savedPlans[1].profiles.p_manual_guided.parameters, 'harnessProfile'), false)

  f.runtime.unmount()
})
