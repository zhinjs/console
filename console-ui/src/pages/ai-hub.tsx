import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  Brain,
  Check,
  Copy,
  History,
  Layers,
  MessageSquare,
  Package,
  RefreshCw,
  Sparkles,
  Terminal,
  UserCog,
} from 'lucide-react'
import { Alert, AlertDescription, Button, Card, cn, PageHeader, PageShell } from '@zhin.js/console-ui'
import { useI18n } from '../i18n'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { useConsoleAccess } from '../hooks/use-console-access'
import { apiFetch } from '../utils/auth'
import { copyText } from './clipboard-copy.mjs'
import { CONSOLE_PATHS as P } from '../console-routes.mjs'
import { StatusState } from '../components/StatusState'
import { probeAgentAvailability, type AgentAvailability } from './ai-hub-model.mjs'
import { ModelPolicySettings } from './ModelPolicySettings'
import PersonalModelsPage from './personal-models'
import AmbientEngagementPage from './ambient-engagement'
import SkillsAssistantPage from './skills-assistant'
import AgentWorkbenchPage from './agent-workbench'
import TokenUsagePage from './token-usage'
import BotReplayPage from './bot-replay'
import WorkroomsPage from './workrooms'
import './ai-hub.css'

type AiSectionId =
  | 'policy'
  | 'personal'
  | 'ambient'
  | 'skills'
  | 'workbench'
  | 'usage'
  | 'replay'
  | 'workrooms'

interface NavItem {
  readonly id: AiSectionId
  readonly label: string
  readonly icon: typeof Brain
  readonly developerOnly?: boolean
}

interface NavGroup {
  readonly id: string
  readonly label: string
  readonly items: readonly NavItem[]
}

const SETUP_AI_COMMAND = 'npx zhin setup --ai'

function resolveSection(params: URLSearchParams): AiSectionId {
  const section = params.get('section')
  if (
    section === 'policy' ||
    section === 'personal' ||
    section === 'ambient' ||
    section === 'skills' ||
    section === 'workbench' ||
    section === 'usage' ||
    section === 'replay' ||
    section === 'workrooms'
  ) {
    return section
  }
  const tab = params.get('tab')
  const view = params.get('view')
  if (tab === 'ambient') return 'ambient'
  if (tab === 'skills') return 'skills'
  if (tab === 'status') {
    if (view === 'usage' || view === 'replay' || view === 'workrooms') return view
    return 'workbench'
  }
  if (view === 'personal') return 'personal'
  return 'policy'
}

export default function AiHubPage(): ReactElement {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = useInboxCacheScope()
  const access = useConsoleAccess()
  const readOnly = !hasConsolePermission('agent.configure', access)
  const activeSection = resolveSection(searchParams)
  const scopeActive = Boolean(scope && isInboxCacheScopeActive(scope))

  const [availability, setAvailability] = useState<'checking' | AgentAvailability>(
    () => (scopeActive ? 'checking' : 'installed'),
  )
  const [probeEpoch, setProbeEpoch] = useState(0)
  const [copiedCli, setCopiedCli] = useState(false)

  useEffect(() => {
    if (!scopeActive) {
      setAvailability('installed')
      return
    }
    const controller = new AbortController()
    setAvailability('checking')
    void probeAgentAvailability(apiFetch, controller.signal, i18n.locale).then((result) => {
      if (!controller.signal.aborted) setAvailability(result)
    })
    return () => controller.abort()
  }, [scope, scopeActive, probeEpoch, i18n.locale])

  const handleCopyCli = async () => {
    const ok = await copyText(SETUP_AI_COMMAND, globalThis.navigator?.clipboard, globalThis.document)
    if (ok) {
      setCopiedCli(true)
      setTimeout(() => setCopiedCli(false), 1800)
    }
  }

  const groups: readonly NavGroup[] = [
    {
      id: 'models',
      label: i18n.t('模型与策略'),
      items: [
        { id: 'policy', label: i18n.t('全局模型策略'), icon: Brain },
        { id: 'personal', label: i18n.t('个人会话模型'), icon: UserCog },
      ],
    },
    {
      id: 'capabilities',
      label: i18n.t('智能体能力'),
      items: [
        { id: 'ambient', label: i18n.t('群聊插话'), icon: MessageSquare },
        { id: 'skills', label: i18n.t('技能助手'), icon: Sparkles },
      ],
    },
    {
      id: 'observability',
      label: i18n.t('运行与观测'),
      items: [
        { id: 'workbench', label: i18n.t('AI 状态'), icon: Activity },
        { id: 'usage', label: i18n.t('Token 用量'), icon: BarChart3 },
        { id: 'replay', label: i18n.t('决策回放'), icon: History, developerOnly: true },
        { id: 'workrooms', label: i18n.t('Workroom'), icon: Layers, developerOnly: true },
      ],
    },
  ]

  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.developerOnly || developerMode || activeSection === item.id,
      ),
    }))
    .filter((group) => group.items.length > 0)

  const selectSection = (next: AiSectionId) => {
    if (next === activeSection && searchParams.get('section') === next) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('section', next)
    nextParams.delete('tab')
    nextParams.delete('view')
    setSearchParams(nextParams, { replace: true })
  }

  const allVisibleItems = visibleGroups.flatMap((g) => g.items)

  const mobileNavObserver = useRef<ResizeObserver | null>(null)
  const mobileNavRef = useCallback((node: HTMLElement | null) => {
    mobileNavObserver.current?.disconnect()
    mobileNavObserver.current = null
    if (!node) return
    const syncOffset = () => node.parentElement?.style.setProperty('--zc-sticky-offset', `${node.offsetHeight}px`)
    syncOffset()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncOffset)
    observer.observe(node)
    mobileNavObserver.current = observer
  }, [])

  if (availability === 'checking') {
    return (
      <PageShell className="min-w-0 w-full overflow-x-clip">
        <PageHeader
          title={i18n.t('AI 中心')}
          description={i18n.t('统一管理模型池、用途分配、群聊插话、技能与运行观测。')}
        />
        <StatusState kind="loading" compact title={i18n.t('正在检查 AI 智能体状态…')} />
      </PageShell>
    )
  }

  if (availability === 'not-installed') {
    return (
      <PageShell className="min-w-0 w-full overflow-x-clip">
        <PageHeader
          title={i18n.t('AI 中心')}
          description={i18n.t('按需启用大模型对话、智能体技能与群聊插话。')}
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
              {i18n.t('当前仅运行轻量 IM 核心，命令、插件与多平台消息均可独立使用。需要大模型对话、技能或群聊插话时，安装 @zhin.js/agent 即可启用。')}
            </p>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-muted-foreground">
              {i18n.t('在项目目录运行命令行向导')}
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
            <Button asChild variant="primary">
              <Link to={P.marketplace}>
                <Package className="h-4 w-4" aria-hidden="true" />
                {i18n.t('前往插件市场安装')}
              </Link>
            </Button>
            <Button
              type="button"
              variant="ghost"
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

  return (
    <PageShell className="min-w-0 w-full overflow-x-clip">
      <PageHeader
        title={i18n.t('AI 中心')}
        description={i18n.t('统一管理模型池、用途分配、群聊插话、技能与运行观测。')}
      />

      {/* Mobile compact horizontal pills (< 1024px) */}
      <nav
        ref={mobileNavRef}
        aria-label={i18n.t('AI 中心导航')}
        className="console-aihub-mobile-nav flex flex-wrap items-center gap-1.5 lg:hidden"
      >
        {allVisibleItems.map((item) => {
          const Icon = item.icon
          const selected = item.id === activeSection
          return (
            <button
              key={item.id}
              type="button"
              aria-current={selected ? 'page' : undefined}
              onClick={() => selectSection(item.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                selected
                  ? 'border-primary/35 bg-primary/10 text-primary'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      {/* Archetype D: 2-column focused policy & settings layout */}
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
        <aside
          aria-label={i18n.t('AI 中心导航')}
          className="console-aihub-aside hidden lg:sticky lg:top-4 lg:flex lg:flex-col lg:gap-4"
        >
          {visibleGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {group.label}
              </div>
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const selected = item.id === activeSection
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => selectSection(item.id)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        selected
                          ? 'bg-primary/10 text-primary ring-1 ring-primary/20'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </aside>

        <section
          aria-label={allVisibleItems.find((i) => i.id === activeSection)?.label ?? i18n.t('AI 中心')}
          className="min-w-0 w-full max-w-full overflow-x-clip [&_.console-page]:min-w-0 [&_.console-page]:max-w-full [&_.console-page]:gap-5 [&_header.console-page-header]:items-center [&_header.console-page-header]:gap-3 [&_header.console-page-header_h1]:hidden [&_.console-page-description]:mt-0 [&_.console-page-description]:text-xs"
        >
          {activeSection === 'policy' ? (
            !scopeActive ? (
              <Card className="p-5 text-sm text-muted-foreground" role="status">
                {i18n.t('连接身份已变化，请登录当前 Host 后重新读取配置。')}
              </Card>
            ) : (
              <>
                {readOnly ? (
                  <Alert className="mb-4" role="status">
                    <AlertDescription>{i18n.t('当前身份没有执行此操作的权限。')}</AlertDescription>
                  </Alert>
                ) : null}
                <ModelPolicySettings key={scope} connectionScope={scope!} />
              </>
            )
          ) : null}
          {activeSection === 'personal' ? <PersonalModelsPage /> : null}
          {activeSection === 'ambient' ? <AmbientEngagementPage /> : null}
          {activeSection === 'skills' ? <SkillsAssistantPage /> : null}
          {activeSection === 'workbench' ? <AgentWorkbenchPage embedded /> : null}
          {activeSection === 'usage' ? <TokenUsagePage /> : null}
          {activeSection === 'replay' ? <BotReplayPage embedded /> : null}
          {activeSection === 'workrooms' ? <WorkroomsPage embedded /> : null}
        </section>
      </div>
    </PageShell>
  )
}
