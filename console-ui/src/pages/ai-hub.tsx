import { useEffect, useRef, useState, type ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  History,
  Layers,
  MoreHorizontal,
  Package,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from 'lucide-react'
import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PageHeader,
  PageShell,
} from '@zhin.js/ui'
import { useI18n } from '../i18n'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { apiFetch } from '../utils/auth'
import { copyText } from './clipboard-copy.mjs'
import { StatusState } from '../components/StatusState'
import { PageTabs, type PageTabItem } from '../components/PageTabs'
import {
  aiHubViewParams,
  probeAgentAvailability,
  resolveAiHubView,
  type AgentAvailability,
  type AiHubViewId,
} from './ai-hub-model.mjs'
import type { Owner } from './inference/model.mjs'
import { OneScreenConfig } from './inference/OneScreenConfig'
import { ModelPolicySettings } from './ModelPolicySettings'
import PersonalModelsPage from './personal-models'
import SkillsAssistantPage from './skills-assistant'
import AgentWorkbenchPage from './agent-workbench'
import TokenUsagePage from './token-usage'
import { PackageActionPanel, usePackageAction } from './PackageAction'
import { hasConsolePermission } from '../utils/console-access.mjs'
import BotReplayPage from './bot-replay'
import WorkroomsPage from './workrooms'
import './ai-hub.css'

/** Installing it through the gateway also adds the AI dependencies and the `ai` section. */
const AGENT_PACKAGE = '@zhin.js/agent'
const SETUP_AI_COMMAND = 'npx zhin setup --ai'

export default function AiHubPage(): ReactElement {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = useInboxCacheScope()
  const activeView = resolveAiHubView(searchParams)
  const scopeActive = Boolean(scope && isInboxCacheScopeActive(scope))

  const [availability, setAvailability] = useState<'checking' | AgentAvailability>(
    () => (scopeActive ? 'checking' : 'installed'),
  )
  const [probeEpoch, setProbeEpoch] = useState(0)
  const [copiedCli, setCopiedCli] = useState(false)

  const install = usePackageAction({
    confirmInstalled: async () => await probeAgentAvailability(apiFetch, undefined, i18n.locale, { requireAnswer: true }) === 'installed',
  })
  const installPhase = install.receipt.state.phase
  // Until the install has a known outcome its receipt stays on screen: the stopped instance answers
  // nothing a probe could read, and an unknown outcome is settled by the receipt's own check.
  const installing = install.inFlight || installPhase === 'unknown'
  const attempted = install.operation !== null
  // The owners the probe just read, taken once by the view that opens on its result.
  const probedOwners = useRef<{ scope: typeof scope; owners: Owner[] } | null>(null)
  const takeOwners = () => {
    const probed = probedOwners.current
    probedOwners.current = null
    return probed && probed.scope === scope ? probed.owners : undefined
  }

  useEffect(() => {
    if (!scopeActive) {
      setAvailability('installed')
      return
    }
    // Runs again when the install ends, whether it succeeded or was rolled back.
    if (installing) return
    const controller = new AbortController()
    setAvailability('checking')
    void probeAgentAvailability(apiFetch, controller.signal, i18n.locale, { 
      requireAnswer: attempted && installPhase !== 'succeeded',
      onOwners: (owners) => { if (!controller.signal.aborted) probedOwners.current = { scope, owners } },
    }).then((result) => {
      if (!controller.signal.aborted) setAvailability(result)
    })
    return () => controller.abort()
  }, [scope, scopeActive, probeEpoch, i18n.locale, installing]) // eslint-disable-line react-hooks/exhaustive-deps

  // Child effects run first: a view opened later (e.g. from 用量) reads the owners itself.
  useEffect(() => {
    if (availability === 'installed') probedOwners.current = null
  }, [availability])

  // The receipt keeps the page from reloading into the restarted instance; once AI is there, let it.
  // `operation` outlives a receipt the user closed, and `reset` clears it.
  const installed = availability === 'installed' && attempted && !installing
  useEffect(() => {
    if (installed) install.reset()
  }, [installed]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleCopyCli = async () => {
    const ok = await copyText(SETUP_AI_COMMAND, globalThis.navigator?.clipboard, globalThis.document)
    if (ok) {
      setCopiedCli(true)
      setTimeout(() => setCopiedCli(false), 1800)
    }
  }

  const navigateView = (nextView: AiHubViewId, extra?: { tab?: string; account?: string; purpose?: string }) => {
    const nextParams = aiHubViewParams(searchParams, nextView, extra)
    setSearchParams(nextParams, { replace: true })
  }

  // While installing stay on the card, so the progress and a rollback are not hidden.
  if (availability === 'checking' && !installing) {
    return (
      <PageShell className="min-w-0 w-full overflow-x-clip">
        <PageHeader
          title={i18n.t('AI 中心')}
          description={i18n.t('模型配置与用量统计')}
        />
        <StatusState kind="loading" compact title={i18n.t('正在检查 AI 智能体状态…')} />
      </PageShell>
    )
  }

  if (availability === 'not-installed' || installing) {
    const canInstall = hasConsolePermission('plugin.manage')
    return (
      <PageShell className="min-w-0 w-full overflow-x-clip">
        <PageHeader
          title={i18n.t('AI 中心')}
          description={i18n.t('按需启用大模型对话与技能')}
        />
        <Card className="console-aihub-activation" data-ai-hub-activation="agent-not-installed">
          <div className="console-aihub-activation-head">
            <span className="console-aihub-activation-badge font-medium">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {i18n.t('轻量 IM 模式')}
            </span>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {i18n.t('按需开启 AI 智能体')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {i18n.t('当前为轻量 IM 模式，命令与插件照常运行。安装 @zhin.js/agent 即可开启 AI 能力。')}
            </p>
          </div>

          {canInstall ? <PackageActionPanel action={install} /> : null}

          <div className="space-y-2">
            <span className="block text-xs font-medium text-muted-foreground">
              {canInstall ? i18n.t('也可以在项目目录运行命令行向导') : i18n.t('在项目目录运行命令行向导')}
            </span>
            <div className="console-aihub-cli-pill">
              <code className="console-aihub-cli-code">
                <Terminal className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{SETUP_AI_COMMAND}</span>
              </code>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleCopyCli()}
                aria-label={copiedCli ? i18n.t('已复制安装命令') : i18n.t('复制安装命令')}
              >
                {copiedCli ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{copiedCli ? i18n.t('已复制') : i18n.t('复制')}</span>
              </Button>
            </div>
          </div>

          <div className="console-aihub-activation-actions">
            {canInstall ? (
              <Button
                type="button"
                variant="primary"
                disabled={install.busy}
                data-ai-hub-install=""
                onClick={() => void install.prepare('install', { name: AGENT_PACKAGE })}
              >
                <Package className="h-4 w-4" aria-hidden="true" />
                {i18n.t('一键安装 AI')}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">{i18n.t('安装需要 plugin.manage 权限，请让管理员操作。')}</p>
            )}
            <Button
              type="button"
              variant="ghost"
              disabled={installing}
              onClick={() => setProbeEpoch((value) => value + 1)}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {i18n.t('重新检测')}
            </Button>
          </div>
        </Card>
      </PageShell>
    )
  }

  const tabs: PageTabItem<AiHubViewId>[] = [
    {
      id: 'config',
      label: i18n.t('配置'),
      icon: <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'usage',
      label: i18n.t('用量'),
      icon: <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
  ]

  if (developerMode) {
    tabs.push(
      {
        id: 'replay',
        label: i18n.t('决策回放'),
        icon: <History className="h-4 w-4 shrink-0" aria-hidden="true" />,
      },
      {
        id: 'workrooms',
        label: i18n.t('Workrooms'),
        icon: <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />,
      },
    )
  }

  const selectedTab: AiHubViewId = tabs.some((tab) => tab.id === activeView) ? activeView : 'config'
  const isSecondaryView =
    activeView === 'advanced' ||
    activeView === 'personal' ||
    activeView === 'skills' ||
    activeView === 'workbench' ||
    (!developerMode && (activeView === 'replay' || activeView === 'workrooms'))

  const trailingMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={i18n.t('更多管理入口')}
          data-ai-hub-more=""
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => navigateView('advanced')}>
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          {i18n.t('高级管理')}
        </DropdownMenuItem>
        {developerMode ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigateView('replay')}>
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              {i18n.t('决策回放')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigateView('workrooms')}>
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              {i18n.t('Workrooms')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <PageShell className="min-w-0 w-full overflow-x-clip">
      <PageHeader
        title={i18n.t('AI 中心')}
        description={i18n.t('模型配置与用量统计')}
      />

      <PageTabs
        items={tabs}
        value={selectedTab}
        onChange={(next) => navigateView(next)}
        ariaLabel={i18n.t('AI 中心导航')}
        trailing={trailingMenu}
      />

      {isSecondaryView ? (
        <div className="console-aihub-backbar">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigateView('config')}
            data-ai-hub-back-config=""
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {i18n.t('返回简洁配置')}
          </Button>
          <span className="text-xs text-muted-foreground">
            {activeView === 'advanced'
              ? i18n.t('高级管理：服务 / 账号 / 模型 / 完整用途与 YAML 导入导出')
              : null}
          </span>
        </div>
      ) : null}

      <section
        aria-label={i18n.t('AI 中心')}
        className="min-w-0 w-full max-w-full overflow-x-clip"
      >
        {activeView === 'config' ? (
          !scopeActive ? (
            <Card className="p-5 text-sm text-muted-foreground" role="status">
              {i18n.t('连接身份已变化，请登录当前 Host 后重新读取配置。')}
            </Card>
          ) : (
            <OneScreenConfig
              key={scope}
              connectionScope={scope!}
              takeOwners={takeOwners}
              onOpenAdvanced={(extra) => navigateView('advanced', extra)}
            />
          )
        ) : null}

        {activeView === 'usage' ? <TokenUsagePage embedded /> : null}

        {activeView === 'advanced' ? (
          !scopeActive ? (
            <Card className="p-5 text-sm text-muted-foreground" role="status">
              {i18n.t('连接身份已变化，请登录当前 Host 后重新读取配置。')}
            </Card>
          ) : (
            <ModelPolicySettings key={scope} connectionScope={scope!} takeOwners={takeOwners} />
          )
        ) : null}

        {activeView === 'replay' ? <BotReplayPage embedded /> : null}
        {activeView === 'workrooms' ? <WorkroomsPage embedded /> : null}
        {activeView === 'personal' ? <PersonalModelsPage embedded /> : null}
        {activeView === 'skills' ? <SkillsAssistantPage embedded /> : null}
        {activeView === 'workbench' ? <AgentWorkbenchPage embedded /> : null}
      </section>
    </PageShell>
  )
}
