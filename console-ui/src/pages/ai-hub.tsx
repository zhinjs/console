import type React from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, Brain, MessageSquare, Sparkles } from 'lucide-react'
import { useI18n } from '../i18n'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { isDemoMode } from '../utils/demo-mode'
import { PageShell } from '../components/PageShell'
import { PageHeader } from '../components/PageHeader'
import { Card } from '../components/ui/card'
import { ModelPolicySettings } from './ModelPolicySettings'
import PersonalModelsPage from './personal-models'
import AmbientEngagementPage from './ambient-engagement'
import SkillsAssistantPage from './skills-assistant'
import AgentWorkbenchPage from './agent-workbench'
import TokenUsagePage from './token-usage'
import BotReplayPage from './bot-replay'
import WorkroomsPage from './workrooms'

type AiHubTab = 'models' | 'ambient' | 'skills' | 'status'
type ModelsSubView = 'policy' | 'personal'
type StatusSubView = 'workbench' | 'usage' | 'replay' | 'workrooms'

const VALID_TABS: readonly AiHubTab[] = ['models', 'ambient', 'skills', 'status']
const VALID_MODELS_VIEWS: readonly ModelsSubView[] = ['policy', 'personal']
const VALID_STATUS_VIEWS: readonly StatusSubView[] = ['workbench', 'usage', 'replay', 'workrooms']

function resolveTab(raw: string | null): AiHubTab {
  if (raw && (VALID_TABS as readonly string[]).includes(raw)) {
    return raw as AiHubTab
  }
  return 'models'
}

function resolveModelsView(raw: string | null): ModelsSubView {
  if (raw && (VALID_MODELS_VIEWS as readonly string[]).includes(raw)) {
    return raw as ModelsSubView
  }
  return 'policy'
}

function resolveStatusView(raw: string | null): StatusSubView {
  if (raw && (VALID_STATUS_VIEWS as readonly string[]).includes(raw)) {
    return raw as StatusSubView
  }
  return 'workbench'
}

function ModelsTabContent() {
  const i18n = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const subView = resolveModelsView(searchParams.get('view'))
  const scope = useInboxCacheScope()
  const readOnly = isDemoMode()

  const handleSubViewChange = (nextView: ModelsSubView) => {
    if (nextView === subView && searchParams.get('view') === nextView) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', 'models')
    nextParams.set('view', nextView)
    setSearchParams(nextParams, { replace: true })
  }

  return (
    <div className="min-w-0 w-full max-w-full space-y-5">
      <div
        className="console-glass-pill inline-flex max-w-full flex-wrap items-center gap-1 rounded-full p-1"
        role="tablist"
        aria-label={i18n.t('模型配置视角')}
      >
        <button
          type="button"
          role="tab"
          id="ai-models-subtab-policy"
          aria-selected={subView === 'policy'}
          aria-controls="ai-models-subpanel-policy"
          onClick={() => handleSubViewChange('policy')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            subView === 'policy'
              ? 'bg-white/95 text-foreground shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-border/60 dark:bg-white/15'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {i18n.t('全局模型策略')}
        </button>
        <button
          type="button"
          role="tab"
          id="ai-models-subtab-personal"
          aria-selected={subView === 'personal'}
          aria-controls="ai-models-subpanel-personal"
          onClick={() => handleSubViewChange('personal')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            subView === 'personal'
              ? 'bg-white/95 text-foreground shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-border/60 dark:bg-white/15'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {i18n.t('个人会话模型')}
        </button>
      </div>

      <div
        id={`ai-models-subpanel-${subView}`}
        role="tabpanel"
        aria-labelledby={`ai-models-subtab-${subView}`}
        className="min-w-0 w-full max-w-full"
      >
        {subView === 'policy' ? (
          readOnly ? (
            <Card className="p-5 text-sm text-muted-foreground" role="status">
              {i18n.t('演示模式下暂不支持修改全局模型策略，连接自己的 Host 后可进行配置。')}
            </Card>
          ) : !scope || !isInboxCacheScopeActive(scope) ? (
            <Card className="p-5 text-sm text-muted-foreground" role="status">
              {i18n.t('连接身份已变化，请登录当前 Host 后重新读取配置。')}
            </Card>
          ) : (
            <ModelPolicySettings key={scope} connectionScope={scope} />
          )
        ) : (
          <PersonalModelsPage />
        )}
      </div>
    </div>
  )
}

function StatusTabContent() {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const [searchParams, setSearchParams] = useSearchParams()
  const subView = resolveStatusView(searchParams.get('view'))

  const handleSubViewChange = (nextView: StatusSubView) => {
    if (nextView === subView && searchParams.get('view') === nextView) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', 'status')
    nextParams.set('view', nextView)
    setSearchParams(nextParams, { replace: true })
  }

  const allSubViews: Array<{ id: StatusSubView; label: string; developerOnly?: boolean }> = [
    { id: 'workbench', label: i18n.t('AI 状态') },
    { id: 'usage', label: i18n.t('Token 用量') },
    { id: 'replay', label: i18n.t('决策回放'), developerOnly: true },
    { id: 'workrooms', label: i18n.t('Workroom'), developerOnly: true },
  ]
  const subViews = allSubViews.filter((item) => !item.developerOnly || developerMode || subView === item.id)

  return (
    <div className="min-w-0 w-full max-w-full space-y-5">
      <div
        className="console-glass-pill inline-flex max-w-full flex-wrap items-center gap-1 rounded-full p-1"
        role="tablist"
        aria-label={i18n.t('运行与用量视角')}
      >
        {subViews.map((item) => {
          const selected = subView === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`ai-status-subtab-${item.id}`}
              aria-selected={selected}
              aria-controls={`ai-status-subpanel-${item.id}`}
              onClick={() => handleSubViewChange(item.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                selected
                  ? 'bg-white/95 text-foreground shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-border/60 dark:bg-white/15'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {item.label}
            </button>
          )
        })}
      </div>

      <div
        id={`ai-status-subpanel-${subView}`}
        role="tabpanel"
        aria-labelledby={`ai-status-subtab-${subView}`}
        className="min-w-0 w-full max-w-full"
      >
        {subView === 'workbench' ? <AgentWorkbenchPage embedded /> : null}
        {subView === 'usage' ? <TokenUsagePage /> : null}
        {subView === 'replay' ? <BotReplayPage embedded /> : null}
        {subView === 'workrooms' ? <WorkroomsPage embedded /> : null}
      </div>
    </div>
  )
}

export default function AiHubPage(): React.ReactElement {
  const i18n = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = resolveTab(searchParams.get('tab'))

  const handleTabChange = (nextTab: AiHubTab) => {
    if (nextTab === activeTab && searchParams.get('tab') === nextTab) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', nextTab)
    if (nextTab !== activeTab || (nextTab !== 'status' && nextTab !== 'models')) {
      nextParams.delete('view')
    }
    setSearchParams(nextParams, { replace: true })
  }

  const tabs: Array<{ id: AiHubTab; label: string; icon: typeof Brain }> = [
    { id: 'models', label: i18n.t('模型与用途'), icon: Brain },
    { id: 'ambient', label: i18n.t('群聊插话'), icon: MessageSquare },
    { id: 'skills', label: i18n.t('技能助手'), icon: Sparkles },
    { id: 'status', label: i18n.t('运行与用量'), icon: Activity },
  ]

  return (
    <PageShell className="mx-auto min-w-0 w-full max-w-[1260px] overflow-x-hidden">
      <PageHeader
        title={i18n.t('AI 中心')}
        description={i18n.t('统一管理模型分配、群聊插话、技能与运行状态')}
      />

      <div
        className="console-hub-tabs console-glass-pill inline-flex max-w-full flex-nowrap items-center gap-1 self-start overflow-x-auto rounded-full p-1"
        role="tablist"
        aria-label={i18n.t('AI 中心导航')}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`ai-hub-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`ai-hub-panel-${tab.id}`}
              onClick={() => handleTabChange(tab.id)}
              className={`console-hub-tab inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                selected
                  ? 'is-active bg-white/95 text-foreground shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-border/60 dark:bg-white/15'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      <div
        id={`ai-hub-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`ai-hub-tab-${activeTab}`}
        className="min-w-0 w-full max-w-full overflow-x-hidden [&_.console-page]:min-w-0 [&_.console-page]:max-w-full [&_.console-page]:gap-5 [&_header.console-page-header]:items-center [&_header.console-page-header]:gap-3 [&_header.console-page-header_h1]:hidden [&_.console-page-description]:mt-0 [&_.console-page-description]:text-xs"
      >
        {activeTab === 'models' ? <ModelsTabContent /> : null}
        {activeTab === 'ambient' ? <AmbientEngagementPage /> : null}
        {activeTab === 'skills' ? <SkillsAssistantPage /> : null}
        {activeTab === 'status' ? <StatusTabContent /> : null}
      </div>
    </PageShell>
  )
}
