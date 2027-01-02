// The dashboard「快速上手」checklist and the「开始使用」page count the same onboarding progress:
// one Sandbox-only project once showed 0/3 on the dashboard and 1/3 (channel ticked) on the page,
// and a /hello sent in the Sandbox never ticked「发第一条测试消息」.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { localeModule } from './locale-fixture.mjs'
import { CONSOLE_PATHS } from '../console-ui/src/console-routes.mjs'
import * as onboardingModel from '../console-ui/src/pages/onboarding/onboarding-model.mjs'
import * as onboardingReads from '../console-ui/src/pages/onboarding/onboarding-reads.mjs'

// What the Host reports for `npx create-zhin-app bot -y`: the adapter-sandbox plugin makes the
// gateway auto-detect the `adapters` step as done; AI is not configured.
const sandboxOnlyHostState = () => ({
  version: 1,
  steps: { database: 'done', owner: 'done', ai: 'pending', adapters: 'done' },
})
const sandboxRow = received => ({
  adapter: 'sandbox', status: 'online', connected: true, messageStats: { sent: received, received },
})

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    map,
  }
}

function withWindow(storage, fn) {
  const previous = globalThis.window
  globalThis.window = { localStorage: storage, location: { assign: to => navigations.push(to) } }
  return Promise.resolve().then(fn).finally(() => {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  })
}

const navigations = []

const jsxRuntime = {
  jsx: (type, props, key) => ({ type, props, key }),
  jsxs: (type, props, key) => ({ type, props, key }),
  Fragment: 'fragment',
}

function compile(source, deps) {
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    name => {
      assert.ok(name in deps, `unexpected dep: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )
  return mod.exports
}

const noAiFetch = async () => Response.json({ success: true, data: {} })

async function dashboardProgress(endpoints, hostState, listState = { endpointsLoaded: true }) {
  const runtime = pageRuntime()
  const source = await readFile(new URL('../console-ui/src/components/FirstRunChecklist.tsx', import.meta.url), 'utf8')
  const { FirstRunChecklist } = compile(source, {
    react: { ...runtime.api, useCallback: fn => fn },
    'react/jsx-runtime': jsxRuntime,
    'react-router-dom': { Link: 'link' },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '@zhin.js/ui': { cn: (...names) => names.filter(Boolean).join(' ') },
    '../i18n': localeModule,
    '../hooks/use-console-session': { useConsoleSession: () => null },
    '../hooks/use-console-access': { useConsoleAccess: () => null },
    '../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../utils/console-session.mjs': { currentOnboarding: () => hostState },
    '../utils/auth': { apiFetch: noAiFetch },
    '../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' } },
    '../pages/onboarding/onboarding-model.mjs': onboardingModel,
  })
  runtime.mount(() => ({ type: FirstRunChecklist, props: { endpoints, ...listState } }))
  try {
    await runtime.settle()
    const all = nodes(runtime.value)
    const bar = all.find(n => n.props?.role === 'progressbar')
    const items = all.filter(n => n.type === 'li')
    // A done step's title is struck through.
    const done = items.map(li => nodes(li).some(n => /line-through/.test(n.props?.className ?? '')))
    const sandboxLink = nodes(items[0]).find(n => n.type === 'link').props.to
    return { completed: bar.props['aria-valuenow'], done, sandboxLink }
  } finally {
    runtime.unmount()
  }
}

async function onboardingPageProgress(endpoints, hostState, requestConsole = async () => endpoints, inspect = async () => {}, apiFetch = noAiFetch) {
  const runtime = pageRuntime()
  const source = await readFile(new URL('../console-ui/src/pages/onboarding/index.tsx', import.meta.url), 'utf8')
  const page = compile(source, {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'react-router-dom': { Link: 'link', useHref: to => `/base${to}`, useNavigate: () => () => {} },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '../../i18n': localeModule,
    '@zhin.js/ui': {
      Button: 'button', Card: 'card', CardContent: 'card-content', CardHeader: 'card-header', CardTitle: 'card-title',
      PageHeader: 'page-header', PageShell: 'page-shell', StatusBadge: 'status-badge', Tile: 'tile',
    },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../../hooks/use-console-session': { useConsoleSession: () => null },
    '../../hooks/use-console-access': { useConsoleAccess: () => null },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../../utils/console-session.mjs': { currentOnboarding: () => hostState },
    '../../utils/onboarding-store': { markOnboarding: async () => ({ saved: 'host' }) },
    '../../utils/auth': { apiFetch },
    '../../utils/console-rpc': { requestConsole },
    '../../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' }, ENDPOINT_RPC: { LIST: 'endpoint.list' } },
    '../../console-routes.mjs': { CONSOLE_PATHS, adapterHref: id => `/scope/${id}` },
    '../../hooks/use-instance-recovery': { useInstanceRecovery: () => {} },
    './adapter-install': { AdapterInstallSection: 'adapter-install', SandboxInstall: 'sandbox-install' },
    './onboarding-model.mjs': onboardingModel,
    './onboarding-reads.mjs': onboardingReads,
    './onboarding.css': {},
    '../admin-pages.css': {},
  })
  runtime.mount(() => ({ type: page.default, props: {} }))
  try {
    await runtime.settle()
    const steps = nodes(runtime.value).filter(n => n.type === 'li' && n.props?.['data-onboarding-step'])
    const done = steps.map(li => li.props['data-done'] === 'true')
    await inspect(runtime)
    return { completed: done.filter(Boolean).length, done }
  } finally {
    runtime.unmount()
  }
}

test('repro: Sandbox-only project after /hello — both cards show 1/3 with only the test-message step done', async () => {
  const endpoints = [sandboxRow(1)]
  // Separate storage per card: each must detect the Host counter on its own.
  const dashboard = await withWindow(memoryStorage(), () => dashboardProgress(endpoints, sandboxOnlyHostState()))
  const page = await withWindow(memoryStorage(), () => onboardingPageProgress(endpoints, sandboxOnlyHostState()))
  {
    // Order on both cards: test message, AI, channel.
    assert.deepEqual(dashboard.done, [true, false, false])
    assert.deepEqual(page.done, [true, false, false])
    assert.equal(dashboard.completed, 1)
    assert.equal(page.completed, 1)
  }
})

test('before any Sandbox message both cards show 0/3, even though the Host saved the adapters step', async () => {
  await withWindow(memoryStorage(), async () => {
    const endpoints = [sandboxRow(0)]
    assert.deepEqual((await dashboardProgress(endpoints, sandboxOnlyHostState())).done, [false, false, false])
    assert.deepEqual((await onboardingPageProgress(endpoints, sandboxOnlyHostState())).done, [false, false, false])
  })
})

test('a seen Sandbox message is remembered after the Host restarts and resets its counters', async () => {
  const storage = memoryStorage()
  await withWindow(storage, async () => {
    await dashboardProgress([sandboxRow(2)], sandboxOnlyHostState())
    assert.equal(storage.getItem(onboardingModel.SANDBOX_MESSAGED_STORAGE_KEY), '1')
    assert.deepEqual((await dashboardProgress([sandboxRow(0)], sandboxOnlyHostState())).done, [true, false, false])
    assert.deepEqual((await onboardingPageProgress([sandboxRow(0)], sandboxOnlyHostState())).done, [true, false, false])
  })
})

test('model: Sandbox step follows the Host counter; opening the Sandbox counts only without counters', () => {
  const base = sandboxOnlyHostState()
  const step = (live, id = 'sandbox') => onboardingModel.buildOnboardingSteps(base, live).steps.find(s => s.id === id)
  // Clicking the card is not sending a message.
  assert.equal(step({ sandboxVisited: true, sandboxMessageCount: 0, onlineChannelCount: 0 }).done, false)
  // Not loaded yet: wait for the Host instead of trusting the click.
  assert.equal(step({ sandboxVisited: true }).done, false)
  // Older Host without counters (or no Sandbox row): the click is the only signal left.
  assert.equal(step({ sandboxVisited: true, sandboxMessageCount: null, onlineChannelCount: 0 }).done, true)
  assert.equal(step({ sandboxMessageCount: 3, onlineChannelCount: 0 }).liveDetected, true)

  assert.equal(onboardingModel.summarizeLiveChannels([sandboxRow(2), { adapter: 'sandbox', messageStats: { received: 1 } }]).sandboxMessageCount, 3)
  assert.equal(onboardingModel.summarizeLiveChannels([{ adapter: 'sandbox', status: 'online' }]).sandboxMessageCount, null)
})

test('model: channel step needs a real channel online once the list is known; saved progress only as fallback', () => {
  const base = sandboxOnlyHostState()
  const channel = live => onboardingModel.buildOnboardingSteps(base, live).steps.find(s => s.id === 'channel')
  assert.equal(channel({ onlineChannelCount: 0 }).done, false)
  assert.equal(channel({ onlineChannelCount: 1 }).done, true)
  assert.equal(channel({}).done, true, 'list unknown (no permission / not loaded): Host saved state')
  const skipped = { ...base, steps: { ...base.steps, adapters: 'skipped' } }
  assert.equal(onboardingModel.buildOnboardingSteps(skipped, { onlineChannelCount: 0 }).steps[2].skipped, true)
})

test('without an account list both cards fall back to the opened-Sandbox flag; on the page a failed read does not count', async () => {
  const storage = () => {
    const value = memoryStorage()
    value.setItem(onboardingModel.SANDBOX_VISITED_STORAGE_KEY, '1')
    return value
  }
  const dashboard = await withWindow(storage(), () => dashboardProgress([], sandboxOnlyHostState(), {
    endpointsLoaded: false,
    endpointsUnavailable: true,
  }))
  assert.equal(dashboard.done[0], true)
  const page = await withWindow(storage(), () => onboardingPageProgress([], sandboxOnlyHostState(), async () => {
    throw rpcError('Unknown RPC type: endpoint.list', { httpStatus: 400 })
  }))
  assert.equal(page.done[0], true)
  await withWindow(storage(), () => onboardingPageProgress([], sandboxOnlyHostState(), async () => {
    throw rpcError('boom', { httpStatus: 500 })
  }, async runtime => {
    await settle(runtime)
    assert.deepEqual(look(runtime).badges, ['状态未知', '可选', '状态未知'])
    // Installing a channel here does not answer the read: its error and retry stay.
    nodes(runtime.value).find(n => n.type === 'adapter-install').props.onAdapterReady(['@zhin.js/adapter-qq'])
    runtime.render()
    assert.deepEqual(look(runtime).badges, ['状态未知', '可选', '1 个渠道在线'])
    assert.equal(look(runtime).state.kind, 'error')
  }))
  const loading = await withWindow(storage(), () => dashboardProgress([], sandboxOnlyHostState(), { endpointsLoaded: false }))
  assert.equal(loading.done[0], false, 'still loading: wait for the Host counter')
})

test('a project without the Sandbox is offered the install instead of a page that does not exist', async () => {
  const storage = memoryStorage()
  // The earlier click that led to the 404 must not tick the step.
  storage.setItem(onboardingModel.SANDBOX_VISITED_STORAGE_KEY, '1')
  const hostState = { version: 1, steps: { database: 'done', owner: 'done', ai: 'pending', adapters: 'pending' } }
  await withWindow(storage, async () => {
    const dashboard = await dashboardProgress([], hostState)
    assert.deepEqual(dashboard.done, [false, false, false])
    assert.equal(dashboard.sandboxLink, '/onboarding')
    assert.equal((await dashboardProgress([sandboxRow(0)], hostState)).sandboxLink, '/chat')

    navigations.length = 0
    const page = await onboardingPageProgress([], hostState, undefined, async runtime => {
      const find = type => nodes(runtime.value).find(n => n.type === type)
      assert.ok(!nodes(runtime.value).some(n => n.type === 'link' && n.props?.to === '/sandbox'))
      // Installing the Sandbox by hand in the channel field is not a connected channel either.
      find('adapter-install').props.onAdapterReady(['@zhin.js/adapter-sandbox'])
      runtime.render()
      const channel = nodes(runtime.value).find(n => n.props?.['data-onboarding-step'] === 'channel')
      assert.equal(channel.props['data-done'], 'false')
      const steps = nodes(runtime.value)
      assert.equal(find('sandbox-install'), undefined)
      assert.equal(steps.find(n => n.props?.['data-onboarding-step'] === 'sandbox').props['data-done'], 'false', 'the 404 visit does not count')
      // The routes of this page load predate the plugin.
      assert.equal(steps.find(n => n.type === 'link' && n.props?.to === '/sandbox').props.reloadDocument, true)
    })
    assert.deepEqual(page.done, [false, false, false])

    await onboardingPageProgress([], hostState, undefined, async runtime => {
      nodes(runtime.value).find(n => n.type === 'sandbox-install').props.onReady()
      assert.deepEqual(navigations, ['/base/sandbox'])
    })
  })
})

test('SandboxInstall enables the plugin after installing it, and stays quiet once the user left', async () => {
  const source = await readFile(new URL('../console-ui/src/pages/onboarding/adapter-install.tsx', import.meta.url), 'utf8')
  const install = async ({ replies, leave = false }) => {
    const runtime = pageRuntime()
    const calls = []
    let ready = 0
    const busy = []
    const { SandboxInstall } = compile(source, {
      react: runtime.api,
      'react/jsx-runtime': jsxRuntime,
      'lucide-react': new Proxy({}, { get: () => 'icon' }),
      '../../i18n': localeModule,
      '@zhin.js/ui': { Button: 'button', ConfirmDialog: 'confirm', Input: 'input' },
      '../../components/toast': { useToast: () => ({ success() {} }) },
      '../ops/gateway-model.mjs': {
        GATEWAY_RPC: { PACKAGES_INSTALL: 'install', PLUGINS_ENABLE: 'enable' },
        gatewayErrorKind: error => error?.kind ?? null, parsePackageSpecs: () => ({}), transactionSummary: () => ({}),
      },
      '../ops/ops-components': { GatewayLoadError: 'load-error', TransactionProgress: 'progress' },
      '../ops/plugin-declare': { ConfigurationNeedsPanel: 'needs' },
      '../ops/use-gateway': { useGatewayTransaction: options => {
        assert.equal(options?.keepPageUntilReset, true)
        return { running: false, progress: {}, error: null, run: async type => { calls.push(type); return replies[type] } }
      } },
      './onboarding-model.mjs': onboardingModel,
    })
    runtime.mount(() => ({ type: SandboxInstall, props: { onReady: () => { ready += 1 }, onBusyChange: value => busy.push(value) } }))
    await runtime.settle()
    nodes(runtime.value).find(n => n.type === 'button').props.onClick()
    runtime.render()
    nodes(runtime.value).find(n => n.type === 'confirm').props.onConfirm()
    if (leave) runtime.unmount()
    for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve))
    if (!leave) runtime.unmount()
    return { calls, ready, busy }
  }
  const ok = { result: { status: 'succeeded' }, error: null }
  assert.deepEqual(await install({ replies: { install: ok, enable: ok } }), { calls: ['install', 'enable'], ready: 1, busy: [true] })
  assert.equal((await install({ replies: { install: ok, enable: { result: null, error: { kind: 'unsupported' } } } })).ready, 1)
  assert.deepEqual(await install({ replies: { install: { result: { status: 'rolledBack' }, error: null } } }), { calls: ['install'], ready: 0, busy: [true, false] })
  assert.equal((await install({ replies: { install: ok, enable: ok }, leave: true })).ready, 0)
})

test('model: only Sandbox packages count as a Sandbox-only install', () => {
  assert.equal(onboardingModel.installsOnlySandbox(['@zhin.js/adapter-sandbox@^1.3.0']), true)
  assert.equal(onboardingModel.installsOnlySandbox(['@zhin.js/adapter-sandbox', '@zhin.js/adapter-qq']), false)
  assert.equal(onboardingModel.installsOnlySandbox([]), false)
})

// The read-failure cases below: everything is really done (3/3), but the Host cannot be read.
const savedState = (ai, adapters) => ({ version: 1, steps: { database: 'done', owner: 'done', ai, adapters } })
const qqRow = { adapter: 'qq', status: 'online', connected: true }
const aiFetch = async () => Response.json({ success: true, data: { profiles: { main: {} } } })
const rpcError = (message, details) => Object.assign(new Error(message), { details })
const settle = async runtime => {
  // Response.json() and AbortSignal need real turns of the event loop, not only microtasks.
  for (let i = 0; i < 10; i += 1) { await new Promise(resolve => setImmediate(resolve)); await runtime.settle() }
}
const flatText = node => (Array.isArray(node) ? node.map(flatText).join('')
  : node && typeof node === 'object' ? flatText(node.props?.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '')
const look = runtime => {
  const all = nodes(runtime.value)
  return {
    header: flatText(nodes(all.find(n => n.type === 'card-header')).find(n => n.type === 'status-badge')),
    badges: all.filter(n => n.type === 'li' && n.props?.['data-onboarding-step'])
      .map(li => flatText(nodes(li).find(n => n.type === 'status-badge'))),
    bar: all.find(n => n.props?.role === 'progressbar').props['aria-valuenow'],
    state: all.find(n => n.type === 'status-state')?.props,
    skipAi: all.some(n => n.type === 'button' && flatText(n) === '暂不需要'),
  }
}

test('repro: a Host that answers 500 shows unknown steps and a retry, not 0/3 and 已跳过', async () => {
  let broken = true
  const list = async () => {
    if (broken) throw rpcError('boom', { httpStatus: 500 })
    return [sandboxRow(1), qqRow]
  }
  const fetchAi = async () => (broken ? Response.json({ success: false, error: 'boom' }, { status: 500 }) : aiFetch())
  await withWindow(memoryStorage(), () => onboardingPageProgress([], savedState('skipped', 'pending'), list, async runtime => {
    await settle(runtime)
    const failed = look(runtime)
    assert.deepEqual(failed.badges, ['状态未知', '状态未知', '状态未知'])
    assert.equal(failed.header, '状态未知')
    assert.equal(failed.bar, undefined)
    assert.equal(failed.skipAi, false)
    assert.equal(failed.state.kind, 'error')

    broken = false
    failed.state.onRetry()
    runtime.render()
    assert.equal(look(runtime).state.kind, 'loading')
    await settle(runtime)
    const ready = look(runtime)
    assert.equal(ready.header, '已完成 3/3')
    assert.deepEqual(ready.badges, ['已完成', '已完成', '1 个渠道在线'])
    assert.equal(ready.state, undefined)
  }, fetchAi))
})

test('while the Host has not answered the page says it is reading instead of counting 0/3', async () => {
  const never = () => new Promise(() => {})
  await withWindow(memoryStorage(), () => onboardingPageProgress([], savedState('skipped', 'pending'), never, async runtime => {
    await settle(runtime)
    const view = look(runtime)
    assert.deepEqual(view.badges, ['正在读取…', '正在读取…', '正在读取…'])
    assert.equal(view.header, '正在读取…')
    assert.equal(view.state.kind, 'loading')
    assert.equal(typeof view.state.onRetry, 'function')
  }, never))
})

test('only the step whose read failed is unknown; a lost connection is a retryable read failure', async () => {
  const offline = async () => { throw new TypeError('Failed to fetch') }
  await withWindow(memoryStorage(), () => onboardingPageProgress([], savedState('skipped', 'pending'), async () => [sandboxRow(1), qqRow], async runtime => {
    await settle(runtime)
    const view = look(runtime)
    assert.deepEqual(view.badges, ['已完成', '状态未知', '1 个渠道在线'])
    assert.equal(view.state.kind, 'disconnected')
    assert.match(view.state.description, /没有收到 Host 的有效答复/)
  }, offline))
})

test('a Host without these reads still falls back to the saved progress, without an error', async () => {
  const storage = memoryStorage()
  storage.setItem(onboardingModel.SANDBOX_VISITED_STORAGE_KEY, '1')
  const unknownRpc = async () => { throw rpcError('Unknown RPC type: endpoint.list', { httpStatus: 400 }) }
  const missing = async () => Response.json({ success: false, error: 'Not found' }, { status: 404 })
  await withWindow(storage, () => onboardingPageProgress([], savedState('skipped', 'done'), unknownRpc, async runtime => {
    await settle(runtime)
    const view = look(runtime)
    assert.equal(view.header, '已完成 2/3')
    assert.deepEqual(view.badges, ['已完成', '已跳过', '已完成'])
    assert.equal(view.state, undefined)
  }, missing))
})

test('reads: a missing feature is null, a failure rejects with its cause', async () => {
  const signal = new AbortController().signal
  const read = (body, status) => onboardingReads.readOnboardingAi(async () => (typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status })), '/x', signal)
  assert.equal(await read({ success: false }, 404), null)
  assert.equal(await read({ success: false, code: 'forbidden', error: 'forbidden' }, 403), null)
  assert.equal(await read({ success: true, data: { status: 'disabled', reason: 'agent-not-installed' } }, 200), null)
  assert.equal(await read({ success: false, error: 'Agent Runtime 尚未就绪' }, 503), null)
  for (const status of [401, 500, 502, 503]) {
    await assert.rejects(read({ success: false, error: 'x' }, status), error => error.details.httpStatus === status)
  }
  await assert.rejects(read('<html>login</html>', 200), error => onboardingReads.onboardingReadFailure(error).noAnswer)
  assert.equal(onboardingReads.onboardingReadUnavailable(rpcError('HTTP 401', { httpStatus: 401 })), false)
  assert.equal(onboardingReads.onboardingReadUnavailable(rpcError('x', { httpStatus: 403 })), true)
  // The text of a server error does not make it a missing feature or permission.
  for (const error of ['permission denied, open /data', '未安装', 'not supported', 'boom']) {
    await assert.rejects(read({ success: false, error }, 500), failure => onboardingReads.onboardingReadFailure(failure).kind === 'error')
  }
  await assert.rejects(read({ success: false, code: 'instance_unavailable', error: 'x' }, 503), failure => onboardingReads.onboardingReadFailure(failure).kind === 'instance-unavailable')
  assert.equal(onboardingReads.onboardingReadUnavailable(rpcError('not supported', { httpStatus: 502 })), false)
})

test('reads: a Host that never answers is a timed-out read, not an endless one', async t => {
  const limit = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => limit.signal)
  const hang = (path, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const pending = onboardingReads.readOnboardingAi(hang, '/x', new AbortController().signal)
  limit.abort(new DOMException('timed out', 'TimeoutError'))
  await assert.rejects(pending, error => {
    assert.equal(error.details.transport, 'timeout')
    assert.deepEqual(onboardingReads.onboardingReadFailure(error), { kind: 'error', noAnswer: true })
    return true
  })
})
