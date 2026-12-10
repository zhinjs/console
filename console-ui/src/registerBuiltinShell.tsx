import { Navigate, useLocation, useParams } from 'react-router-dom'
import { type AddRouteInput } from '@zhin.js/client'
import { app } from './utils/console-client'
import HomePage from './pages/dashboard'
import AttentionPage from './pages/attention'
import AiHubPage from './pages/ai-hub'
import PluginsPage from './pages/plugins'
import PluginDetailPage from './pages/plugin-detail'
import EndpointDetailPage from './pages/endpoint-detail'
import ScopeObjectRoute from './pages/scope'
import LogsPage from './pages/logs'
import ConfigPage from './pages/config'
import EnvManagePage from './pages/env'
import FileManagePage from './pages/files'
import DatabasePage from './pages/database/database-page'
import SchedulesPage from './pages/schedules'
import MarketplacePage from './pages/marketplace'
import TaskCenterPage from './pages/task-center'
import WelcomeUseCasePage from './pages/welcome-use-case'
import IntrospectionPage from './pages/introspection'
import ScenarioLabPage from './pages/scenario-lab'
import CommandPermissionsPage from './pages/command-permissions'
import AgentWorkbenchPage from './pages/agent-workbench'
import PersonalModelsPage from './pages/personal-models'
import AgentSessionsPage from './pages/agent-sessions'
import BotReplayPage from './pages/bot-replay'
import { REPLAY_PERMISSION } from './pages/bot-replay-model.mjs'
import AmbientEngagementPage from './pages/ambient-engagement'
import { AMBIENT_STATUS_PERMISSION } from './pages/ambient-engagement-model.mjs'
import TokenUsagePage from './pages/token-usage'
import SkillsAssistantPage from './pages/skills-assistant'
import { SKILLS_STATUS_PERMISSION } from './pages/skills-assistant-model.mjs'
import WorkroomsPage from './pages/workrooms'
import WorkroomCatalogPage from './pages/workroom-catalog'
import FeatureMatrixPage from './pages/features/feature-matrix'
import GlobalFeatureConfigPage from './pages/features/global-config'
import OnboardingPage from './pages/onboarding'
import AccountPage from './pages/account'
import OpsInstancePage from './pages/ops/instance'
import SelfCheckPage from './pages/ops/self-check'
import OpsTerminalPage from './pages/ops/terminal'
import AccessUsersPage from './pages/access/users'
import AccessRolesPage from './pages/access/roles'
import AccessTokensPage from './pages/access/tokens'
import AccessAuditPage from './pages/access/audit'
import ChatMembersPage from './pages/chat-members'
import { LegacyRedirect } from './components/legacy-redirect'
import { CONSOLE_PATHS as P, LEGACY_ROUTE_REDIRECTS } from './console-routes.mjs'
import { NAV_GROUPS } from './navigation-taxonomy'

let builtinPagesRegistered = false

function developerMeta(meta: NonNullable<AddRouteInput['meta']>): AddRouteInput['meta'] {
  return { ...meta, developerOnly: true } as AddRouteInput['meta']
}

function LegacyEndpointRedirect() {
  const { adapter = '', endpointId = '' } = useParams<{ adapter: string; endpointId: string }>()
  const { search } = useLocation()
  if (!adapter || !endpointId) return <Navigate to="/dashboard" replace />
  return <Navigate to={`/${encodeURIComponent(adapter)}/${encodeURIComponent(endpointId)}${search}`} replace />
}

export function registerBuiltinConsolePages() {
  if (builtinPagesRegistered) return
  builtinPagesRegistered = true

  // --- Primary Standard Mode entries ---

  app.addRoute({
    path: '/dashboard',
    name: '总览',
    parent: null,
    icon: 'LayoutDashboard',
    element: <HomePage />,
    meta: { group: NAV_GROUPS.OVERVIEW, order: 0, fullWidth: true },
  })

  app.addRoute({
    path: P.attention,
    name: '需要你处理',
    parent: '/dashboard',
    icon: 'Bell',
    element: <AttentionPage />,
    meta: { group: NAV_GROUPS.OVERVIEW, order: 0.5, hideInMenu: true },
  })

  app.addRoute({
    path: '/sandbox',
    name: '会话',
    parent: '/chat',
    element: <Navigate to="/chat" replace />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: '/agent/sessions',
    name: '聊天记录',
    parent: null,
    icon: 'MessagesSquare',
    element: <AgentSessionsPage />,
    meta: { group: NAV_GROUPS.WORK, order: 1, fullWidth: true },
  })

  app.addRoute({
    path: '/schedules',
    name: '定时任务',
    parent: null,
    icon: 'Clock',
    element: <SchedulesPage />,
    meta: { group: NAV_GROUPS.WORK, order: 2, fullWidth: true },
  })

  app.addRoute({
    path: '/cron',
    name: '定时任务',
    parent: '/schedules',
    element: <Navigate to="/schedules" replace />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: '/assistant/jobs',
    name: '定时任务',
    parent: '/schedules',
    element: <Navigate to="/schedules" replace />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: '/endpoints',
    name: '聊天账号',
    parent: '/dashboard',
    element: <Navigate to="/dashboard" replace />,
    meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true },
  })

  app.addRoute({
    path: '/endpoints/:adapter/:endpointId',
    name: '账号会话',
    parent: '/dashboard',
    element: <LegacyEndpointRedirect />,
    meta: { hideInMenu: true, group: NAV_GROUPS.OVERVIEW },
  })

  app.addRoute({
    path: '/ai',
    name: 'AI 中心',
    parent: null,
    icon: 'Sparkles',
    element: <AiHubPage />,
    meta: { group: NAV_GROUPS.AI, order: 0, fullWidth: true },
  })

  app.addRoute({
    path: '/plugins',
    name: '插件中心',
    parent: null,
    icon: 'Package',
    element: <PluginsPage />,
    meta: { group: NAV_GROUPS.AI, order: 1, fullWidth: true },
  })

  // --- IAM Access Control (ADR 0049, shown when permitted) ---

  app.addRoute({
    path: P.accessUsers,
    name: '用户',
    parent: null,
    icon: 'Users',
    element: <AccessUsersPage />,
    meta: { group: NAV_GROUPS.ACCESS, order: 0 },
  })

  app.addRoute({
    path: P.accessRoles,
    name: 'Console 角色',
    parent: null,
    icon: 'Shield',
    element: <AccessRolesPage />,
    meta: { group: NAV_GROUPS.ACCESS, order: 1 },
  })

  app.addRoute({
    path: P.accessTokens,
    name: 'API 令牌',
    parent: null,
    icon: 'KeyRound',
    element: <AccessTokensPage />,
    meta: { group: NAV_GROUPS.ACCESS, order: 2 },
  })

  app.addRoute({
    path: P.accessAudit,
    name: '审计日志',
    parent: null,
    icon: 'Activity',
    element: <AccessAuditPage />,
    meta: { group: NAV_GROUPS.ACCESS, order: 3 },
  })

  // --- Footer entry (always visible) ---

  app.addRoute({
    path: '/config',
    name: '系统设置',
    parent: null,
    icon: 'Settings',
    element: <ConfigPage />,
    meta: { group: NAV_GROUPS.SETTINGS, order: 0, fullWidth: true },
  })

  // --- Consolidated AI Hub sub-pages (deep-linkable, breadcrumbs under /ai) ---

  app.addRoute({
    path: '/agent/models',
    name: '个人模型',
    parent: '/ai',
    icon: 'KeyRound',
    element: <PersonalModelsPage />,
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: '/agent/ambient',
    name: '群聊插话',
    parent: '/ai',
    icon: 'MessagesSquare',
    element: <AmbientEngagementPage />,
    requiredPermissions: [AMBIENT_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: '/agent/skills',
    name: '技能助手',
    parent: '/ai',
    icon: 'Sparkles',
    element: <SkillsAssistantPage />,
    requiredPermissions: [SKILLS_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: '/agent/workbench',
    name: '机器人状态',
    parent: '/ai',
    icon: 'Brain',
    element: <AgentWorkbenchPage />,
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: '/agent/usage',
    name: 'Token 用量',
    parent: '/ai',
    icon: 'BarChart3',
    element: <TokenUsagePage />,
    requiredPermissions: ['control:read'],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  // --- Consolidated Plugins sub-pages (deep-linkable, breadcrumbs under /plugins) ---

  app.addRoute({
    path: '/plugins/:name',
    name: '插件详情',
    parent: '/plugins',
    element: <PluginDetailPage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true },
  })

  app.addRoute({
    path: '/marketplace',
    name: '功能商店',
    parent: '/plugins',
    icon: 'Store',
    element: <MarketplacePage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true },
  })

  app.addRoute({
    path: '/tasks',
    name: '场景向导',
    parent: '/plugins',
    icon: 'ClipboardList',
    element: <TaskCenterPage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true },
  })

  app.addRoute({
    path: '/use-cases/group-welcome',
    name: '群欢迎配置流程',
    parent: '/plugins',
    element: <WelcomeUseCasePage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true },
  })

  // --- ADR 0052 / 0053 / 0060 deep-linkable routes (from origin/main) ---

  app.addRoute({
    path: P.scope,
    name: '账号与会话',
    parent: '/dashboard',
    icon: 'Bot',
    element: <ScopeObjectRoute />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: P.scopeAdapter,
    name: '适配器详情',
    parent: P.scope,
    element: <ScopeObjectRoute />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: P.scopeEndpoint,
    name: '聊天账号详情',
    parent: P.scopeAdapter,
    element: <ScopeObjectRoute />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true, fullWidth: true },
  })

  app.addRoute({
    path: P.scopeConversation,
    name: '会话详情',
    parent: P.scopeEndpoint,
    element: <ScopeObjectRoute />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true, fullWidth: true },
  })

  app.addRoute({
    path: P.chatMembers,
    name: '聊天成员',
    parent: '/dashboard',
    icon: 'UserRound',
    element: <ChatMembersPage />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: P.features,
    name: '功能矩阵',
    parent: '/plugins',
    icon: 'ToggleLeft',
    element: <FeatureMatrixPage />,
    meta: { group: NAV_GROUPS.FEATURES, hideInMenu: true },
  })

  app.addRoute({
    path: P.featureGlobal,
    name: '全局配置',
    parent: P.features,
    element: <GlobalFeatureConfigPage />,
    meta: { group: NAV_GROUPS.FEATURES, hideInMenu: true },
  })

  app.addRoute({
    path: P.ai,
    name: 'AI 与模型',
    parent: '/ai',
    icon: 'KeyRound',
    element: <PersonalModelsPage />,
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: P.aiSkills,
    name: '技能助手',
    parent: '/ai',
    icon: 'Sparkles',
    element: <SkillsAssistantPage />,
    requiredPermissions: [SKILLS_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: P.aiAmbient,
    name: '群聊插话',
    parent: '/ai',
    icon: 'MessagesSquare',
    element: <AmbientEngagementPage />,
    requiredPermissions: [AMBIENT_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true },
  })

  app.addRoute({
    path: P.aiWorkrooms,
    name: 'Workroom',
    parent: '/ai',
    icon: 'Workflow',
    element: <WorkroomsPage />,
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.aiWorkroomCatalog,
    name: 'Workroom 配置',
    parent: P.aiWorkrooms,
    icon: 'Network',
    element: <WorkroomCatalogPage />,
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.onboarding,
    name: '开始使用',
    parent: null,
    icon: 'Rocket',
    element: <OnboardingPage />,
    meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true },
  })

  app.addRoute({
    path: P.account,
    name: '个人设置',
    parent: null,
    icon: 'UserRound',
    element: <AccountPage />,
    meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true },
  })

  // --- Developer Mode routes (5 visible sidebar items: /logs, /introspection, /files, /database, /terminal) ---

  app.addRoute({
    path: '/logs',
    name: '运行记录',
    parent: null,
    icon: 'FileText',
    element: <LogsPage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, order: 0, fullWidth: true }),
  })

  app.addRoute({
    path: '/introspection',
    name: '运行时能力',
    parent: null,
    icon: 'Blocks',
    element: <IntrospectionPage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, order: 1, fullWidth: true }),
  })

  app.addRoute({
    path: '/files',
    name: '项目文件',
    parent: null,
    icon: 'FolderOpen',
    element: <FileManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, order: 2, fullWidth: true }),
  })

  app.addRoute({
    path: '/database',
    name: '数据库',
    parent: null,
    icon: 'Database',
    element: <DatabasePage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, order: 3, fullWidth: true }),
  })

  app.addRoute({
    path: '/terminal',
    name: '终端',
    parent: null,
    icon: 'Terminal',
    element: <OpsTerminalPage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, order: 4, fullWidth: true }),
  })

  // Hidden developer / ops deep links

  app.addRoute({
    path: '/permissions',
    name: '命令权限说明',
    parent: '/introspection',
    icon: 'Shield',
    element: <CommandPermissionsPage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, hideInMenu: true }),
  })

  app.addRoute({
    path: '/scenario-lab',
    name: '消息试验台',
    parent: '/introspection',
    icon: 'FlaskConical',
    element: <ScenarioLabPage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: '/agent/workrooms',
    name: 'Workroom',
    parent: '/ai',
    icon: 'Workflow',
    element: <WorkroomsPage />,
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: '/agent/workrooms/catalog',
    name: 'Workroom 配置',
    parent: '/ai',
    icon: 'Network',
    element: <WorkroomCatalogPage />,
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: '/agent/replay',
    name: '决策回放',
    parent: '/ai',
    icon: 'Brain',
    element: <BotReplayPage />,
    requiredPermissions: [REPLAY_PERMISSION],
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: '/env',
    name: '环境变量',
    parent: '/config',
    icon: 'KeyRound',
    element: <EnvManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.SETTINGS, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsInstance,
    name: '实例',
    parent: '/config',
    icon: 'Server',
    element: <OpsInstancePage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsSelfCheck,
    name: '连接自检',
    parent: '/config',
    icon: 'Stethoscope',
    element: <SelfCheckPage />,
    meta: { group: NAV_GROUPS.OPERATIONS, hideInMenu: true },
  })

  app.addRoute({
    path: P.opsTerminal,
    name: '终端',
    parent: '/terminal',
    icon: 'Terminal',
    element: <OpsTerminalPage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsDatabase,
    name: '数据库',
    parent: '/database',
    icon: 'Database',
    element: <DatabasePage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsConfig,
    name: '配置文件',
    parent: '/config',
    icon: 'Settings',
    element: <ConfigPage />,
    meta: { group: NAV_GROUPS.SETTINGS, hideInMenu: true },
  })

  app.addRoute({
    path: P.opsEnv,
    name: '环境变量',
    parent: '/config',
    icon: 'KeyRound',
    element: <EnvManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.SETTINGS, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsSchedules,
    name: '定时任务',
    parent: '/schedules',
    icon: 'ClipboardList',
    element: <SchedulesPage />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: P.opsFiles,
    name: '项目文件',
    parent: '/files',
    icon: 'FolderOpen',
    element: <FileManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.OPERATIONS, fullWidth: true, hideInMenu: true }),
  })

  // Keep remaining ADR 0052 legacy redirects that do not collide with primary routes above.
  const registeredPaths = new Set(app.getRoutes().map((r) => r.path))
  for (const [path, rule] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
    if (registeredPaths.has(path)) continue
    app.addRoute({ path, name: path, parent: rule.to, element: <LegacyRedirect />, meta: { hideInMenu: true } })
  }

  // --- Adapter account conversation detail (registered last so static routes always take precedence) ---

  app.addRoute({
    path: '/:adapter/:endpointId',
    name: '账号会话',
    parent: '/dashboard',
    element: <EndpointDetailPage />,
    meta: { hideInMenu: true, fullWidth: true, group: NAV_GROUPS.OVERVIEW },
  })
}
