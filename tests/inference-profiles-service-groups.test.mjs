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

function makeRichView({ extraUnused = 0, includePurposes = true } = {}) {
  const services = {
    s_alpha: {
      id: 's_alpha',
      label: 'Alpha Cloud',
      driver: { owner: 'root', id: 'openai', contractVersion: '1' },
      options: {},
      models: {
        'gpt-vision-think': {
          id: 'gpt-vision-think',
          protocol: 'chat',
          kinds: ['language', 'decision'],
          input: ['text', 'image', 'audio', 'video'],
          toolCalling: true,
          thinking: true,
        },
        'img-gen': {
          id: 'img-gen',
          protocol: 'image',
          kinds: ['image'],
        },
        'name-only-vision-thinking-image': {
          id: 'name-only-vision-thinking-image',
          protocol: 'chat',
          kinds: ['language'],
          input: ['text'],
        },
      },
    },
    s_beta: {
      id: 's_beta',
      label: 'Beta Router',
      driver: { owner: 'root', id: 'anthropic', contractVersion: '1' },
      options: {},
      models: {
        'claude-main': {
          id: 'claude-main',
          protocol: 'chat',
          kinds: ['language'],
          toolCalling: true,
        },
        'claude-fast': {
          id: 'claude-fast',
          protocol: 'chat',
          kinds: ['language'],
          thinking: false,
        },
      },
    },
    s_idle: {
      id: 's_idle',
      label: 'Idle Provider',
      driver: { owner: 'root', id: 'openai', contractVersion: '1' },
      options: {},
      models: Object.fromEntries(
        Array.from({ length: Math.max(1, extraUnused) }, (_, i) => [
          `idle-${i}`,
          { id: `idle-${i}`, protocol: 'chat', kinds: ['language'] },
        ]),
      ),
    },
  }
  const accounts = {
    a_alpha: { id: 'a_alpha', serviceId: 's_alpha', label: 'Alpha Key', authentication: { method: 'api-key' } },
    a_beta: { id: 'a_beta', serviceId: 's_beta', label: 'Beta Key', authentication: { method: 'api-key' } },
    a_idle: { id: 'a_idle', serviceId: 's_idle', label: 'Idle Key', authentication: { method: 'api-key' } },
  }
  const profiles = {
    p_unused_alpha: { id: 'p_unused_alpha', accountId: 'a_alpha', model: 'name-only-vision-thinking-image', label: 'Plain Named' },
    p_alpha_img: { id: 'p_alpha_img', accountId: 'a_alpha', model: 'img-gen', label: 'Painter' },
    p_alpha_multi: { id: 'p_alpha_multi', accountId: 'a_alpha', model: 'gpt-vision-think', label: 'Omni Model' },
    p_beta_fast: { id: 'p_beta_fast', accountId: 'a_beta', model: 'claude-fast', label: 'Claude Fast' },
    p_beta_main: { id: 'p_beta_main', accountId: 'a_beta', model: 'claude-main', label: 'Claude Main' },
    p_orphan: { id: 'p_orphan', accountId: 'a_missing', model: 'ghost', label: 'Ghost Model' },
  }
  for (let i = 0; i < Math.max(1, extraUnused); i += 1) {
    profiles[`p_idle_${i}`] = { id: `p_idle_${i}`, accountId: 'a_idle', model: `idle-${i}`, label: `Idle ${i}` }
  }
  const drivers = [
    { owner: 'root', id: 'openai', contractVersion: '1', label: 'OpenAI Compatible', authentication: ['api-key'], modelContracts: [] },
    { owner: 'root', id: 'anthropic', contractVersion: '1', label: 'Anthropic', authentication: ['api-key'], modelContracts: [] },
  ]
  const purposes = {
    defaults: { chat: 'p_alpha_multi', summary: 'p_alpha_multi', image: 'p_alpha_img' },
    decisions: { skills: { profile: 'p_alpha_multi', mode: 'active' } },
    agents: { writer: 'p_alpha_multi', reviewer: 'p_beta_main' },
    adapters: { sandbox: { chat: 'p_alpha_multi' } },
  }
  return {
    rootId: '/host',
    ownerId: 'host',
    revision: 1,
    hostAdministrator: includePurposes,
    deployment: [],
    services,
    accounts,
    profiles,
    statuses: {},
    drivers,
    ...(includePurposes ? { purposes } : {}),
  }
}

test('profileCapabilities reads declared capabilities only and never guesses from model names', () => {
  const view = makeRichView()
  assert.deepEqual(
    model.profileCapabilities(view, view.profiles.p_alpha_multi, 'zh-CN').map(c => c.label),
    ['决策', '识图', '音频', '视频', '工具', '思考'],
  )
  assert.deepEqual(
    model.profileCapabilities(view, view.profiles.p_alpha_img, 'zh-CN').map(c => c.label),
    ['生图'],
  )
  assert.deepEqual(
    model.profileCapabilities(view, view.profiles.p_alpha_img, 'en').map(c => c.label),
    ['Image gen'],
  )
  assert.deepEqual(
    model.profileCapabilities(view, view.profiles.p_unused_alpha, 'zh-CN'),
    [],
    'model name containing vision/thinking/image must not produce capability tags when undeclared',
  )
  assert.deepEqual(
    model.profileCapabilities(view, view.profiles.p_beta_fast, 'zh-CN'),
    [],
    'explicit false booleans are omitted',
  )
})

test('profileServiceGroups groups by service, sorts active first, and collapses unused groups when > 8 models', () => {
  const large = makeRichView({ extraUnused: 5 }) // 11 total profiles
  const groups = model.profileServiceGroups(large, 'zh-CN')
  assert.deepEqual(
    groups.map(g => [g.serviceId, g.inUseCount, g.entries.length, g.defaultExpanded]),
    [
      ['s_alpha', 2, 3, true],
      ['s_beta', 1, 2, true],
      ['s_idle', 0, 5, false],
      [null, 0, 1, false],
    ],
  )
  assert.equal(groups[0].driverLabel, 'OpenAI Compatible')
  assert.equal(groups[3].label, '其他服务')
  // Within s_alpha: default:chat (p_alpha_multi) first, then default:image (p_alpha_img), then unused
  assert.deepEqual(
    groups[0].entries.map(e => e.profile.id),
    ['p_alpha_multi', 'p_alpha_img', 'p_unused_alpha'],
  )
  // Within s_beta: in-use before unused
  assert.deepEqual(
    groups[1].entries.map(e => e.profile.id),
    ['p_beta_main', 'p_beta_fast'],
  )

  // Small list (<= 8 profiles): every group expands by default
  const small = makeRichView({ extraUnused: 1 }) // 7 total profiles
  assert.equal(model.profileServiceGroups(small).every(g => g.defaultExpanded), true)

  // No profile in use (e.g. personal identity without purposes): every group expands by default
  const noPurposes = makeRichView({ extraUnused: 5, includePurposes: false })
  assert.equal(model.profileServiceGroups(noPurposes).every(g => g.defaultExpanded), true)
})

async function renderProfiles(view, { locale = 'zh-CN', onOpenPurpose } = {}) {
  const runtime = pageRuntime()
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
    './SchemaFields': { SchemaFields: 'schema' }, '../../components/toast': { useToast: () => ({ success: () => {} }) },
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
    request: async () => ({ inputSchema: {} }),
    savePlan: async () => true,
  }
  runtime.mount(() => createElement(Profiles, { management, onCreateAccount: () => {}, onOpenPurpose }))
  await runtime.settle()
  return { runtime, all: () => nodes(runtime.value), text: () => text(runtime.value) }
}

test('Profiles renders collapsible service cards with status, capability, and clickable usage tags + overflow', async () => {
  const opened = []
  const view = makeRichView({ extraUnused: 5 })
  const f = await renderProfiles(view, { onOpenPurpose: focus => opened.push(focus) })
  const cards = f.all().filter(node => node.type === 'card' && node.props?.['data-service-group'])
  assert.deepEqual(cards.map(c => c.props['data-service-group']), ['s_alpha', 's_beta', 's_idle', 'unknown'])

  // Group headers show summary counts and collapse state
  const details = f.all().filter(node => node.type === 'details')
  assert.deepEqual(details.map(d => d.props.open), [true, true, false, false])
  // shell.css #console-main-content summary::before renders the disclosure chevron; summary must not render a duplicate icon
  const summaries = f.all().filter(node => node.type === 'summary')
  assert.equal(summaries.length, 4)
  for (const summary of summaries) {
    assert.equal(nodes(summary).filter(node => node.type === 'icon').length, 0, 'summary must not render a duplicate chevron icon')
  }
  assert.match(text(cards[0]), /Alpha Cloud/)
  assert.match(text(cards[0]), /OpenAI Compatible/)
  assert.match(text(cards[0]), /2 在用 · 共 3 个模型/)
  assert.match(text(cards[2]), /共 5 个模型/)

  // Status tags: active and unused
  const statusTags = f.all().filter(node => node.props?.['data-profile-tag'] === 'status')
  assert.ok(statusTags.some(t => t.props['data-status'] === 'active' && text(t) === '在用'))
  assert.ok(statusTags.some(t => t.props['data-status'] === 'unused' && text(t) === '未引用'))

  // Capability tags present for Omni Model
  const capTags = f.all().filter(node => node.props?.['data-profile-tag'] === 'capability')
  assert.ok(capTags.some(t => t.props['data-capability'] === 'vision' && text(t) === '识图'))
  assert.ok(capTags.some(t => t.props['data-capability'] === 'tools' && text(t) === '工具'))
  assert.ok(capTags.some(t => t.props['data-capability'] === 'thinking' && text(t) === '思考'))
  assert.ok(capTags.some(t => t.props['data-capability'] === 'image-gen' && text(t) === '生图'))

  // Omni Model has 5 usages -> 4 clickable buttons + +1 overflow tag with title listing all 5
  const overflow = f.all().find(node => node.props?.['data-profile-tag'] === 'usage-overflow')
  assert.ok(overflow, 'overflow badge rendered for > 4 usages')
  assert.equal(text(overflow), '+1')
  assert.match(overflow.props.title, /默认聊天/)
  assert.match(overflow.props.title, /适配器 sandbox/)

  // Clicking a usage pill invokes onOpenPurpose
  const usageBtn = f.all().find(node => node.type === 'button' && node.props?.['data-profile-tag'] === 'usage' && text(node) === '默认聊天')
  assert.ok(usageBtn)
  usageBtn.props.onClick()
  assert.deepEqual(opened, ['defaults'])
  f.runtime.unmount()
})

test('Profiles without purposes (personal identity) omits status tags and translates cleanly in English', async () => {
  const view = makeRichView({ extraUnused: 1, includePurposes: false })
  const f = await renderProfiles(view, { locale: 'en' })
  assert.equal(f.all().filter(node => node.props?.['data-profile-tag'] === 'status').length, 0)
  assert.match(f.text(), /Other services/)
  assert.match(f.text(), /3 models/)
  assert.match(f.text(), /1 model/)
  f.runtime.unmount()
})
