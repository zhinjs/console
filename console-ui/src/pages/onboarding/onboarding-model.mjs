/**
 * Pure 3-step onboarding model (ADR 0063 soft-card flow).
 * No DOM, no fetch — shared by `onboarding/index.tsx` and unit tests.
 */
import { CONSOLE_PATHS } from '../../console-routes.mjs'

export const SANDBOX_VISITED_STORAGE_KEY = 'zhin.console.onboarding.sandbox-visited'
/** Set once the Host has reported a message received on the Sandbox (its counters reset on restart). */
export const SANDBOX_MESSAGED_STORAGE_KEY = 'zhin.console.onboarding.sandbox-messaged'

/** The built-in try-it chat. Projects created before it became a default may not have it installed. */
export const SANDBOX_PACKAGE = '@zhin.js/adapter-sandbox'

/** True when an install only brought the Sandbox: that is not a connected chat channel. */
export function installsOnlySandbox(packages) {
  return packages.length > 0 && packages.every(spec => spec === SANDBOX_PACKAGE || spec.startsWith(`${SANDBOX_PACKAGE}@`))
}

export const POPULAR_CHANNELS = Object.freeze([
  Object.freeze({ id: 'qq', label: 'QQ', packageName: '@zhin.js/adapter-qq', hint: '官方机器人' }),
  Object.freeze({ id: 'icqq', label: 'ICQQ', packageName: '@zhin.js/adapter-icqq', hint: 'QQ 个人号' }),
  Object.freeze({ id: 'telegram', label: 'Telegram', packageName: '@zhin.js/adapter-telegram', hint: 'Bot Token' }),
  Object.freeze({ id: 'discord', label: 'Discord', packageName: '@zhin.js/adapter-discord', hint: '服务器机器人' }),
  Object.freeze({ id: 'slack', label: 'Slack', packageName: '@zhin.js/adapter-slack', hint: '工作区应用' }),
  Object.freeze({ id: 'lark', label: '飞书', packageName: '@zhin.js/adapter-lark', hint: '企业自建应用' }),
  Object.freeze({ id: 'wecom', label: '企微', packageName: '@zhin.js/adapter-wecom', hint: '企业微信应用' }),
])

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Inspects an `/api/agent/inference` payload (or bindings count) and returns true
 * when at least one chat model or model profile is already configured.
 */
export function hasConfiguredAiModel(inferencePayload, bindingsPayload) {
  const data = isRecord(inferencePayload) && isRecord(inferencePayload.data)
    ? inferencePayload.data
    : isRecord(inferencePayload)
      ? inferencePayload
      : null
  if (data) {
    if (isRecord(data.purposes) && isRecord(data.purposes.defaults) && typeof data.purposes.defaults.chat === 'string' && data.purposes.defaults.chat.trim()) {
      return true
    }
    if (isRecord(data.profiles) && Object.keys(data.profiles).length > 0) {
      return true
    }
  }
  const bindings = isRecord(bindingsPayload) && 'data' in bindingsPayload ? bindingsPayload.data : bindingsPayload
  if (Array.isArray(bindings) && bindings.length > 0) return true
  if (isRecord(bindings)) {
    if (typeof bindings.total === 'number' && bindings.total > 0) return true
    if (Array.isArray(bindings.items) && bindings.items.length > 0) return true
  }
  return false
}

/**
 * Summarizes live channel state from `endpoint.list` rows. Real channels exclude the built-in
 * `sandbox`; `sandboxMessageCount` is the messages the Sandbox received (`messageStats.received`),
 * or `null` when no Sandbox row reports counters (older Host, no Sandbox). `sandboxInstalled` is
 * whether any Sandbox row exists.
 */
export function summarizeLiveChannels(endpoints) {
  if (!Array.isArray(endpoints)) {
    return { onlineChannelCount: 0, installedAdapters: [], sandboxInstalled: false, sandboxMessageCount: null }
  }
  let onlineChannelCount = 0
  let sandboxInstalled = false
  let sandboxMessageCount = null
  const adapters = new Set()
  for (const item of endpoints) {
    if (!isRecord(item)) continue
    const adapter = typeof item.adapter === 'string' ? item.adapter.trim().toLowerCase() : ''
    if (adapter === 'sandbox') {
      sandboxInstalled = true
      const received = isRecord(item.messageStats) ? item.messageStats.received : undefined
      if (typeof received === 'number' && Number.isFinite(received) && received >= 0) {
        sandboxMessageCount = (sandboxMessageCount ?? 0) + received
      }
      continue
    }
    if (!adapter) continue
    adapters.add(adapter)
    if (item.status === 'online' || item.connected === true) {
      onlineChannelCount += 1
    }
  }
  return {
    onlineChannelCount,
    installedAdapters: [...adapters].sort(),
    sandboxInstalled,
    sandboxMessageCount,
  }
}

/**
 * Builds the 3-step onboarding progress model combining Host/local onboarding state
 * with live Host status (Sandbox tried, AI model configured, real channel online).
 * Shared by the「开始使用」page and the dashboard checklist so both count the same steps.
 *
 * - Sandbox: done once the Host reports a message received on the Sandbox
 *   (`sandboxMessageCount > 0`, remembered as `sandboxMessaged`). Only when the Host reports
 *   no counters (`sandboxMessageCount === null`) does opening the Sandbox (`sandboxVisited`) count.
 *   `undefined` means not loaded yet. When the list shows no Sandbox (`sandboxInstalled === false`)
 *   opening it cannot count (the page is a 404) and the step asks to install it (`needsInstall`).
 * - Channel: when the live endpoint list is known (`onlineChannelCount` is a number), a real
 *   channel must be online; the Host's saved `adapters` step also counts a Sandbox-only project,
 *   so it is only the fallback when the list is unknown.
 * - `aiRead` / `channelsRead`: the live read is still `'loading'` or has `'failed'`. A step it would
 *   have decided is then `unresolved` (neither done, skipped nor to do) unless something else
 *   already proves it done; leave them out to fall back to the saved progress.
 */
export function buildOnboardingSteps(onboardingState, live = {}) {
  const aiConfigured = Boolean(live.aiConfigured)
  const channelsKnown = typeof live.onlineChannelCount === 'number'
  const onlineChannelCount = channelsKnown && live.onlineChannelCount > 0
    ? live.onlineChannelCount
    : 0
  const sandboxMessageCount = live.sandboxMessageCount
  const sandboxMessaged = Boolean(live.sandboxMessaged)
    || (typeof sandboxMessageCount === 'number' && sandboxMessageCount > 0)
  const sandboxTried = sandboxMessaged 
    || (live.sandboxInstalled !== false && sandboxMessageCount === null && Boolean(live.sandboxVisited))

  const aiSaved = onboardingState?.steps?.ai
  const adaptersSaved = onboardingState?.steps?.adapters

  const aiDone = aiConfigured || aiSaved === 'done'
  const aiUnresolved = aiDone ? undefined : live.aiRead
  const aiSkipped = !aiDone && !aiUnresolved && aiSaved === 'skipped'

  const channelUnresolved = channelsKnown ? undefined : live.channelsRead
  const channelDone = channelsKnown ? onlineChannelCount > 0 : !channelUnresolved && adaptersSaved === 'done'
  const channelSkipped = !channelDone && !channelUnresolved && adaptersSaved === 'skipped'

  const sandboxDone = sandboxTried || (aiDone && channelDone)
  const sandboxUnresolved = sandboxDone || (channelsKnown && sandboxMessageCount !== undefined) ? undefined : live.channelsRead

  const sandboxNeedsInstall = live.sandboxInstalled === false

  const steps = [
    {
      id: 'sandbox',
      stepNumber: 1,
      tone: 1,
      title: '先聊一句试试',
      // Without an AI model the bot answers commands only: free text such as 「你好」 is not
      // addressed (inbound outcome `not_addressed`), so the first step must point at a command.
      description: sandboxNeedsInstall
        ? '这个项目还没有装沙盒（浏览器里的模拟聊天窗口）。装上后不用任何平台账号，就能直接和机器人对话。'
        : aiDone
        ? '在内置体验区发一句「你好」，立刻确认机器人正常回复。'
        : '还没接入 AI 时机器人只回应命令：在内置体验区发送 hello 命令（如 /hello，实际前缀见体验区「快捷操作与语法」），确认机器人正常回复。',
      to: CONSOLE_PATHS.sandbox,
      cta: sandboxNeedsInstall ? '安装沙盒' : '打开试聊',
      done: sandboxDone,
      unresolved: sandboxUnresolved,
      needsInstall: sandboxNeedsInstall,
      skipped: false,
      optional: false,
      liveDetected: sandboxMessaged,
    },
    {
      id: 'ai',
      stepNumber: 2,
      tone: 2,
      title: '接入 AI 模型',
      description: '粘贴一个 API Key 并选定默认聊天模型，开启智能对话。',
      to: '/ai',
      cta: '前往 AI 中心',
      done: aiDone,
      unresolved: aiUnresolved,
      skipped: aiSkipped,
      optional: true,
      liveDetected: aiConfigured,
    },
    {
      id: 'channel',
      stepNumber: 3,
      tone: 3,
      title: '连上你的聊天渠道',
      description: '选一个常用聊天平台安装并登录，让机器人进入群聊或私聊。',
      to: CONSOLE_PATHS.marketplace,
      cta: '浏览更多渠道',
      done: channelDone,
      unresolved: channelUnresolved,
      skipped: channelSkipped,
      optional: false,
      liveDetected: onlineChannelCount > 0,
      onlineChannelCount,
    },
  ]

  const completedCount = steps.filter(step => step.done).length
  const totalCount = steps.length
  const progressPercent = Math.round((completedCount / totalCount) * 100)
  // An unresolved step may already be done, so nothing after it can be called the next one.
  const next = steps.find(step => !step.done && !step.skipped)
  const nextStepId = next && !next.unresolved ? next.id : null
  const unresolved = steps.some(step => step.unresolved === 'failed')
    ? 'failed'
    : steps.some(step => step.unresolved === 'loading') ? 'loading' : undefined

  return {
    steps,
    completedCount,
    totalCount,
    progressPercent,
    allDone: completedCount === totalCount,
    nextStepId,
    unresolved,
  }
}
