import { useEffect, useState } from 'react'
import { Link, useHref, useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, MessageSquare, Radio, Sparkles } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Button, Card, CardContent, CardHeader, CardTitle, PageHeader, PageShell, StatusBadge, Tile } from '@zhin.js/ui'
import { StatusState } from '../../components/StatusState'
import { useConsoleSession } from '../../hooks/use-console-session'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { useInstanceRecovery } from '../../hooks/use-instance-recovery'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { currentOnboarding } from '../../utils/console-session.mjs'
import { markOnboarding } from '../../utils/onboarding-store'
import { apiFetch } from '../../utils/auth'
import { requestConsole } from '../../utils/console-rpc'
import { CONSOLE_REST, ENDPOINT_RPC } from '../../contracts/zhin-console'
import { adapterHref, CONSOLE_PATHS as P } from '../../console-routes.mjs'
import type { OnboardingFlowStep } from '../../utils/console-auth-model.mjs'
import type { OnboardingStepStatus } from '../../contracts/console-auth'
import { AdapterInstallSection, SandboxInstall } from './adapter-install'
import {
  POPULAR_CHANNELS,
  SANDBOX_MESSAGED_STORAGE_KEY,
  SANDBOX_VISITED_STORAGE_KEY,
  buildOnboardingSteps,
  hasConfiguredAiModel,
  installsOnlySandbox,
  summarizeLiveChannels,
  type OnboardingStepItem,
} from './onboarding-model.mjs'
import { onboardingReadFailure, onboardingReadUnavailable, readOnboardingAi } from './onboarding-reads.mjs'
import './onboarding.css'
import '../admin-pages.css'

function readFlag(key: string): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, '1')
  } catch {
    // Ignore restricted storage in private browsing.
  }
}

const STEP_ICONS = {
  sandbox: MessageSquare,
  ai: Sparkles,
  channel: Radio,
} as const

/** A live read: pending, failed with its error, or settled (answered, or not offered by this Host). */
type LiveRead = { readonly state: 'loading' | 'settled' } | { readonly state: 'failed'; readonly error: unknown }

/** A new read starts; one that already had an answer keeps it until the new answer arrives. */
const reading = (read: LiveRead): LiveRead => (read.state === 'settled' ? read : { state: 'loading' })

const unresolvedRead = (read: LiveRead) => (read.state === 'settled' ? undefined : read.state)

/**
 * Streamlined 2-minute first-run onboarding (ADR 0063 soft-card progress card):
 * 1. Try a message in Sandbox
 * 2. Connect an AI model in AI Center (/ai)
 * 3. Connect a chat channel (popular channel picker + inline install)
 */
export default function OnboardingPage() {
  const i18n = useI18n()
  const navigate = useNavigate()
  const session = useConsoleSession()
  const access = useConsoleAccess()
  const state = currentOnboarding(session)

  const canInstall = hasConsolePermission('plugin.manage', access)
  const canReadAi = hasConsolePermission('agent.view', access)
  const canReadChannels = hasConsolePermission('endpoint.view', access)

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [sandboxVisited, setSandboxVisited] = useState<boolean>(() => readFlag(SANDBOX_VISITED_STORAGE_KEY))
  const [sandboxMessaged, setSandboxMessaged] = useState<boolean>(() => readFlag(SANDBOX_MESSAGED_STORAGE_KEY))
  const [aiConfigured, setAiConfigured] = useState(false)
  const [aiRead, setAiRead] = useState<LiveRead>({ state: 'loading' })
  const [channelsRead, setChannelsRead] = useState<LiveRead>({ state: 'loading' })
  // `undefined` until the endpoint list loads (saved progress is used when the Host cannot list it).
  const [onlineChannelCount, setOnlineChannelCount] = useState<number | undefined>(undefined)
  const [sandboxMessageCount, setSandboxMessageCount] = useState<number | null | undefined>(canReadChannels ? undefined : null)
  const [sandboxInstalled, setSandboxInstalled] = useState<boolean | undefined>(undefined)
  // The list once had no Sandbox: this page's routes predate it, so opening it needs a full load.
  const [sandboxRouteStale, setSandboxRouteStale] = useState(false)
  const [sandboxInstalling, setSandboxInstalling] = useState(false)
  const sandboxUrl = useHref(P.sandbox)
  const [reads, setReads] = useState(0)
  useInstanceRecovery(() => setReads(count => count + 1))
  const [installedAdapters, setInstalledAdapters] = useState<readonly string[]>([])
  const [selectedPackage, setSelectedPackage] = useState<string>('')
  const [adapterReady, setAdapterReady] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    if (canReadAi) {
      setAiRead(reading)
      void Promise.allSettled([
        readOnboardingAi(apiFetch, '/api/agent/inference', controller.signal),
        readOnboardingAi(apiFetch, `${CONSOLE_REST.INTROSPECTION}/bindings?page=1&pageSize=1`, controller.signal),
      ]).then(([inference, bindings]) => {
        if (!active) return
        const body = (result: PromiseSettledResult<unknown>) => (result.status === 'fulfilled' ? result.value : null)
        if (hasConfiguredAiModel(body(inference), body(bindings))) setAiConfigured(true)
        // Either answer may be the one that knows about a model, so「没配」needs both.
        const failed = [inference, bindings].find(result => result.status === 'rejected')
        setAiRead(failed ? { state: 'failed', error: failed.reason } : { state: 'settled' })
      })
    }

    if (!canReadChannels) setSandboxMessageCount(null)
    if (canReadChannels) {
      setChannelsRead(reading)
      requestConsole<unknown>({ type: ENDPOINT_RPC.LIST })
        .then(payload => {
          if (!active) return
          setChannelsRead({ state: 'settled' })
          const rows = Array.isArray(payload)
            ? payload
            : payload && typeof payload === 'object' && Array.isArray((payload as { endpoints?: unknown[] }).endpoints)
              ? (payload as { endpoints: unknown[] }).endpoints
              : null
          // An unknown reply says nothing about what is installed: saved progress is used.
          if (!rows) { setSandboxMessageCount(null); return }
          const summary = summarizeLiveChannels(rows)
          setOnlineChannelCount(summary.onlineChannelCount)
          setInstalledAdapters(summary.installedAdapters)
          setSandboxInstalled(summary.sandboxInstalled)
          if (!summary.sandboxInstalled) setSandboxRouteStale(true)
          setSandboxMessageCount(summary.sandboxMessageCount)
          if ((summary.sandboxMessageCount ?? 0) > 0) {
            writeFlag(SANDBOX_MESSAGED_STORAGE_KEY)
            setSandboxMessaged(true)
          }
        })
        .catch((error: unknown) => {
          if (!active) return
          // Older or restricted Host: fall back gracefully to saved progress.
          const unavailable = onboardingReadUnavailable(error)
          setChannelsRead(unavailable ? { state: 'settled' } : { state: 'failed', error })
          if (unavailable) setSandboxMessageCount(null)
        })
    }

    return () => {
      active = false
      controller.abort()
    }
  }, [canReadAi, canReadChannels, reads])

  const progress = buildOnboardingSteps(state, {
    sandboxVisited,
    sandboxMessaged,
    // Without any list the Host's counter is out of reach, so opening the Sandbox counts.
    sandboxMessageCount: channelsRead.state === 'failed' && onlineChannelCount === undefined ? null : sandboxMessageCount,
    sandboxInstalled,
    aiConfigured,
    aiRead: canReadAi ? unresolvedRead(aiRead) : undefined,
    channelsRead: canReadChannels ? unresolvedRead(channelsRead) : undefined,
    onlineChannelCount: adapterReady ? Math.max(1, onlineChannelCount ?? 0) : onlineChannelCount,
    installedAdapters,
  })

  const retryReads = () => setReads(count => count + 1)
  const failedRead = [channelsRead, aiRead].find(read => read.state === 'failed')
  const readFailure = progress.unresolved === 'failed' && failedRead?.state === 'failed'
    ? { error: failedRead.error, ...onboardingReadFailure(failedRead.error) }
    : null

  const mark = async (step: OnboardingFlowStep, status: OnboardingStepStatus) => {
    setSaving(true)
    setSaveError(null)
    const result = await markOnboarding(step, status)
    setSaving(false)
    if ('error' in result) {
      setSaveError(result.error)
      return false
    }
    if (step === 'finish') {
      navigate(P.dashboard)
    }
    return true
  }

  const handleSkipToDashboard = () => {
    if (canInstall) {
      void markOnboarding('finish', 'done')
    }
    navigate(P.dashboard)
  }

  const handleSandboxLaunch = () => {
    writeFlag(SANDBOX_VISITED_STORAGE_KEY)
    setSandboxVisited(true)
  }

  const renderStepBadge = (step: OnboardingStepItem) => {
    if (step.done) {
      if (step.id === 'channel' && (step.onlineChannelCount ?? 0) > 0) {
        return <StatusBadge status="ok">{i18n.t('{0} 个渠道在线', [step.onlineChannelCount])}</StatusBadge>
      }
      return <StatusBadge status="ok">{i18n.t('已完成')}</StatusBadge>
    }
    if (step.unresolved) {
      return <StatusBadge status="neutral">{step.unresolved === 'loading' ? i18n.t('正在读取…') : i18n.t('状态未知')}</StatusBadge>
    }
    if (step.skipped) {
      return <StatusBadge status="neutral">{i18n.t('已跳过')}</StatusBadge>
    }
    if (progress.nextStepId === step.id) {
      return <StatusBadge status="progress">{i18n.t('下一步')}</StatusBadge>
    }
    return <StatusBadge status="neutral">{step.optional ? i18n.t('可选') : i18n.t('待完成')}</StatusBadge>
  }

  const progressText = progress.unresolved === 'loading'
    ? i18n.t('正在读取…')
    : progress.unresolved === 'failed'
      ? i18n.t('状态未知')
      : i18n.t('已完成 {0}/{1}', [progress.completedCount, progress.totalCount])

  return (
    <PageShell className="console-onboarding-shell">
      <PageHeader
        title={i18n.t('开始使用')}
        description={i18n.t('3 步跑通你的机器人，随时可以跳过稍后配置。')}
        actions={
          <Button variant="ghost" onClick={handleSkipToDashboard}>
            {i18n.t('跳过，直接进入总览')}
          </Button>
        }
      />

      {saveError ? (
        <StatusState
          compact
          error={saveError}
          title={i18n.t('引导进度未保存')}
          description={i18n.t('请检查网络连接或管理员权限后重试。')}
          onRetry={() => setSaveError(null)}
        />
      ) : null}

      <Card data-onboarding-progress-card="">
        <CardHeader className="console-onboarding-card-header">
          <div className="console-onboarding-header-row">
            <CardTitle className="text-base">{i18n.t('2 分钟快速上手')}</CardTitle>
            {progress.unresolved ? (
              <StatusBadge status="neutral">{progressText}</StatusBadge>
            ) : (
              <StatusBadge status={progress.allDone ? 'ok' : 'progress'}>{progressText}</StatusBadge>
            )}
          </div>
          <div
            role="progressbar"
            aria-valuenow={progress.unresolved ? undefined : progress.completedCount}
            aria-valuetext={progress.unresolved ? progressText : undefined}
            aria-valuemin={0}
            aria-valuemax={progress.totalCount}
            aria-label={i18n.t('上手进度')}
            className="console-onboarding-progress-track"
          >
            <div
              className="console-onboarding-progress-fill"
              style={{ width: `${progress.progressPercent}%` }}
            />
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {readFailure ? (
            <StatusState
              compact
              kind={readFailure.kind}
              error={readFailure.error}
              description={readFailure.noAnswer ? i18n.t('没有收到 Host 的有效答复。请确认网络正常、Host 正在运行，然后重试。') : undefined}
              onRetry={retryReads}
            />
          ) : progress.unresolved === 'loading' ? (
            <StatusState key={reads} compact kind="loading" onRetry={retryReads} />
          ) : null}
          <ol className="console-onboarding-list" aria-label={i18n.t('引导步骤')}>
            {progress.steps.map(step => {
              const Icon = STEP_ICONS[step.id]
              const isNext = progress.nextStepId === step.id

              return (
                <li
                  key={step.id}
                  className="console-onboarding-item"
                  data-onboarding-step={step.id}
                  data-done={step.done ? 'true' : 'false'}
                  data-current={isNext ? 'true' : 'false'}
                >
                  <div className="console-onboarding-item-main">
                    <Tile tone={step.done ? 'neutral' : step.tone} size="md" className="shrink-0">
                      {step.done ? (
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      )}
                    </Tile>

                    <div className="console-onboarding-item-body">
                      <div className="console-onboarding-item-heading">
                        <span className="console-onboarding-step-index">
                          {i18n.t('第 {0} 步', [step.stepNumber])}
                        </span>
                        <h3 className="console-onboarding-item-title">{i18n.t(step.title)}</h3>
                        {renderStepBadge(step)}
                      </div>
                      <p className="console-onboarding-item-desc">{i18n.t(step.description)}</p>

                      {step.id === 'sandbox' && canInstall && (step.needsInstall || sandboxInstalling) ? (
                        <SandboxInstall onBusyChange={setSandboxInstalling} onReady={() => window.location.assign(sandboxUrl)} />
                      ) : null}

                      {step.id === 'channel' ? (
                        <div className="console-onboarding-channel-section">
                          <div className="console-onboarding-channels" role="group" aria-label={i18n.t('常用聊天渠道')}>
                            {POPULAR_CHANNELS.map(channel => {
                              const installed = installedAdapters.includes(channel.id)
                              if (installed) {
                                return (
                                  <Button
                                    key={channel.id}
                                    asChild
                                    variant="secondary"
                                    size="sm"
                                    className="console-onboarding-channel-pill"
                                  >
                                    <Link to={adapterHref(channel.id)}>
                                      <span>{i18n.t(channel.label)}</span>
                                      <span className="console-onboarding-channel-hint">{i18n.t('去配置')}</span>
                                    </Link>
                                  </Button>
                                )
                              }
                              return canInstall ? (
                                <Button
                                  key={channel.id}
                                  type="button"
                                  variant={selectedPackage === channel.packageName ? 'primary' : 'secondary'}
                                  size="sm"
                                  className="console-onboarding-channel-pill"
                                  onClick={() => setSelectedPackage(channel.packageName)}
                                >
                                  <span>{i18n.t(channel.label)}</span>
                                  <span className="console-onboarding-channel-hint">{i18n.t(channel.hint)}</span>
                                </Button>
                              ) : (
                                <Button
                                  key={channel.id}
                                  asChild
                                  variant="secondary"
                                  size="sm"
                                  className="console-onboarding-channel-pill"
                                >
                                  <Link to={P.marketplace}>
                                    <span>{i18n.t(channel.label)}</span>
                                    <span className="console-onboarding-channel-hint">{i18n.t(channel.hint)}</span>
                                  </Link>
                                </Button>
                              )
                            })}
                          </div>

                          {canInstall ? (
                            <div className="console-onboarding-installer">
                              <AdapterInstallSection
                                selectedPackage={selectedPackage}
                                onAdapterReady={packages => {
                                  if (installsOnlySandbox(packages)) {
                                    setSandboxInstalled(true)
                                    // Unknown until the list is read again: the earlier 404 visit must not count.
                                    setSandboxMessageCount(undefined)
                                    setReads(count => count + 1)
                                    return
                                  }
                                  setAdapterReady(true)
                                  void mark('adapters', 'done')
                                }}
                              />
                            </div>
                          ) : null}

                          {adapterReady ? (
                            <p role="status" className="console-onboarding-status-note">
                              {i18n.t('渠道插件已启用，点击对应平台即可登录账号。')}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="console-onboarding-item-actions">
                      {step.id === 'sandbox' && !(canInstall && (step.needsInstall || sandboxInstalling)) ? (
                        <Button asChild variant={isNext ? 'primary' : 'secondary'} size="sm">
                          <Link to={step.needsInstall ? P.marketplace : P.sandbox} reloadDocument={!step.needsInstall && sandboxRouteStale} onClick={step.needsInstall ? undefined : handleSandboxLaunch}>
                            {i18n.t(step.cta)}
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </Button>
                      ) : null}

                      {step.id === 'ai' ? (
                        <>
                          <Button asChild variant={isNext ? 'primary' : 'secondary'} size="sm">
                            <Link to="/ai">
                              {i18n.t(step.cta)}
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                          {!step.done && !step.skipped && !step.unresolved && canInstall ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={saving}
                              onClick={() => void mark('ai', 'skipped')}
                            >
                              {i18n.t('暂不需要')}
                            </Button>
                          ) : null}
                        </>
                      ) : null}

                      {step.id === 'channel' ? (
                        <>
                          <Button asChild variant={isNext && !selectedPackage ? 'primary' : 'secondary'} size="sm">
                            <Link to={P.marketplace}>
                              {i18n.t(step.cta)}
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                          {(onlineChannelCount ?? 0) > 0 ? (
                            <Button asChild variant="ghost" size="sm">
                              <Link to={P.scope}>{i18n.t('管理已连渠道')}</Link>
                            </Button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>

          <div className="console-onboarding-footer">
            <p className="text-xs text-muted-foreground">
              {progress.allDone
                ? i18n.t('基础步骤已全部就绪，现在可以进入总览开始使用。')
                : i18n.t('任何步骤都可以稍后在左侧菜单中继续配置。')}
            </p>
            <Button
              variant={progress.allDone ? 'primary' : 'secondary'}
              size="sm"
              disabled={saving}
              onClick={() => (canInstall ? void mark('finish', 'done') : navigate(P.dashboard))}
            >
              {progress.allDone ? i18n.t('完成，进入总览') : i18n.t('进入总览')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  )
}
