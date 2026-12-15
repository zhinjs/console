import { Navigate, useLocation, useParams } from 'react-router-dom'
import { type AddRouteInput } from '@zhin.js/client'
import { app } from './utils/console-client'
import HomePage from './pages/dashboard'
import { REPLAY_PERMISSION } from './pages/bot-replay-model.mjs'
import { AMBIENT_STATUS_PERMISSION } from './pages/ambient-engagement-model.mjs'
import { SKILLS_STATUS_PERMISSION } from './pages/skills-assistant-model.mjs'
import { LegacyRedirect } from './components/legacy-redirect'
import { CONSOLE_PATHS as P, LEGACY_ROUTE_REDIRECTS } from './console-routes.mjs'
import { NAV_GROUPS } from './navigation-taxonomy'
import { lazyPage } from './lazy-page'

// Loaded when first opened (#64 `route-code-splitting` / `route-code-splitting-rest`):
// Only 首页 (`./pages/dashboard`) stays in the first screen so `scripts/first-screen-size.mjs` stays within budget.
const AttentionPage = lazyPage(() => import('./pages/attention'))
const AiHubPage = lazyPage(() => import('./pages/ai-hub'))
const PluginsPage = lazyPage(() => import('./pages/plugins'))
const PluginDetailPage = lazyPage(() => import('./pages/plugin-detail'))
const EndpointDetailPage = lazyPage(() => import('./pages/endpoint-detail'))
const ScopeObjectRoute = lazyPage(() => import('./pages/scope'))
const LogsPage = lazyPage(() => import('./pages/logs'))
const ConfigPage = lazyPage(() => import('./pages/config'))
const EnvManagePage = lazyPage(() => import('./pages/env'))
const FileManagePage = lazyPage(() => import('./pages/files'))
const DatabasePage = lazyPage(() => import('./pages/database/database-page'))
const SchedulesPage = lazyPage(() => import('./pages/schedules'))
const TaskHubPage = lazyPage(() => import('./pages/task-hub'))
const MarketplacePage = lazyPage(() => import('./pages/marketplace'))
const TaskCenterPage = lazyPage(() => import('./pages/task-center'))
const WelcomeUseCasePage = lazyPage(() => import('./pages/welcome-use-case'))
const IntrospectionPage = lazyPage(() => import('./pages/introspection'))
const ScenarioLabPage = lazyPage(() => import('./pages/scenario-lab'))
const CommandPermissionsPage = lazyPage(() => import('./pages/command-permissions'))
const AgentWorkbenchPage = lazyPage(() => import('./pages/agent-workbench'))
const PersonalModelsPage = lazyPage(() => import('./pages/personal-models'))
const AgentSessionsPage = lazyPage(() => import('./pages/agent-sessions'))
const BotReplayPage = lazyPage(() => import('./pages/bot-replay'))
const AmbientEngagementPage = lazyPage(() => import('./pages/ambient-engagement'))
const TokenUsagePage = lazyPage(() => import('./pages/token-usage'))
const SkillsAssistantPage = lazyPage(() => import('./pages/skills-assistant'))
const WorkroomsPage = lazyPage(() => import('./pages/workrooms'))
const WorkroomCatalogPage = lazyPage(() => import('./pages/workroom-catalog'))
const FeatureMatrixPage = lazyPage(() => import('./pages/features/feature-matrix'))
const GlobalFeatureConfigPage = lazyPage(() => import('./pages/features/global-config'))
const OnboardingPage = lazyPage(() => import('./pages/onboarding'))
const AccountPage = lazyPage(() => import('./pages/account'))
const OpsInstancePage = lazyPage(() => import('./pages/ops/instance'))
const SelfCheckPage = lazyPage(() => import('./pages/ops/self-check'))
const OpsTerminalPage = lazyPage(() => import('./pages/ops/terminal'))
const AccessUsersPage = lazyPage(() => import('./pages/access/users'))
const AccessRolesPage = lazyPage(() => import('./pages/access/roles'))
const AccessTokensPage = lazyPage(() => import('./pages/access/tokens'))
const AccessAuditPage = lazyPage(() => import('./pages/access/audit'))
const ChatMembersPage = lazyPage(() => import('./pages/chat-members'))

let builtinPagesRegistered = false

function developerMeta(meta: NonNullable<AddRouteInput['meta']>): AddRouteInput['meta'] {
  return { ...meta, developerOnly: true } as AddRouteInput['meta']
}

function sectionMeta(section: string, meta: NonNullable<AddRouteInput['meta']>): AddRouteInput['meta'] {
  return { ...meta, section } as AddRouteInput['meta']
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
    path: P.dashboard,
    name: '总览',
    parent: null,
    icon: 'LayoutDashboard',
    element: <HomePage />,
    meta: { group: NAV_GROUPS.OVERVIEW, order: 0, fullWidth: true, section: 'overview' },
  })

  app.addRoute({
    path: P.attention,
    name: '需要你处理',
    parent: P.dashboard,
    icon: 'Bell',
    element: <AttentionPage />,
    meta: { group: NAV_GROUPS.OVERVIEW, order: 0.5, hideInMenu: true, section: 'overview' },
  })

  app.addRoute({
    path: P.agentSessions,
    name: '聊天记录',
    parent: null,
    icon: 'MessagesSquare',
    element: <AgentSessionsPage />,
    meta: developerMeta({ group: NAV_GROUPS.WORK, order: 5, fullWidth: true }),
  })

  app.addRoute({
    path: '/schedules',
    name: '定时任务',
    parent: null,
    icon: 'Clock',
    element: <SchedulesPage />,
    requiredPermissions: ['ops.schedule.read'],
    meta: { group: NAV_GROUPS.WORK, order: 2, fullWidth: true, section: 'ops' },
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
    parent: P.dashboard,
    element: <Navigate to="/dashboard" replace />,
    meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true },
  })

  app.addRoute({
    path: '/endpoints/:adapter/:endpointId',
    name: '账号会话',
    parent: P.dashboard,
    element: <LegacyEndpointRedirect />,
    meta: { hideInMenu: true, group: NAV_GROUPS.OVERVIEW },
  })

  app.addRoute({
    path: '/ai',
    name: 'AI 中心',
    parent: null,
    icon: 'Sparkles',
    element: <AiHubPage />,
    meta: { group: NAV_GROUPS.AI, order: 0, fullWidth: true, section: 'features' },
  })

  app.addRoute({
    path: P.plugins,
    name: '插件中心',
    parent: null,
    icon: 'Package',
    element: <PluginsPage />,
    meta: { group: NAV_GROUPS.PLUGINS, order: 0, fullWidth: true, section: 'plugins' },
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

  // --- Footer entry (always visible when permitted) ---

  app.addRoute({
    path: '/config',
    name: '系统设置',
    parent: null,
    icon: 'Settings',
    element: <ConfigPage />,
    meta: { group: NAV_GROUPS.SETTINGS, order: 0, fullWidth: true, section: 'ops' },
  })

  app.addRoute({
    path: P.logs,
    name: '运行日志',
    parent: null,
    icon: 'FileText',
    element: <LogsPage />,
    meta: { group: NAV_GROUPS.SETTINGS, order: 1, fullWidth: true, section: 'overview' },
  })

  // --- Consolidated AI Hub sub-pages (redirected via LEGACY_ROUTE_REDIRECTS -> /features/ai*) ---

  app.addRoute({
    path: P.agentWorkbench,
    name: '机器人状态',
    parent: '/ai',
    icon: 'Brain',
    element: <AgentWorkbenchPage />,
    meta: { group: NAV_GROUPS.AI, hideInMenu: true, section: 'overview' },
  })

  app.addRoute({
    path: P.agentUsage,
    name: 'Token 用量',
    parent: '/ai',
    icon: 'BarChart3',
    element: <TokenUsagePage />,
    requiredPermissions: ['control:read'],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true, section: 'overview' },
  })

  // --- Consolidated Plugins sub-pages (deep-linkable, breadcrumbs under /plugins) ---

  app.addRoute({
    path: P.pluginDetail,
    name: '插件详情',
    parent: P.plugins,
    element: <PluginDetailPage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true, section: 'plugins' },
  })

  app.addRoute({
    path: P.marketplace,
    name: '功能商店',
    parent: P.plugins,
    icon: 'Store',
    element: <MarketplacePage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true, section: 'plugins' },
  })

  app.addRoute({
    path: '/tasks',
    name: '场景向导',
    parent: P.plugins,
    icon: 'ClipboardList',
    element: <TaskCenterPage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true, section: 'features' },
  })

  app.addRoute({
    path: P.groupWelcome,
    name: '群欢迎配置流程',
    parent: P.plugins,
    element: <WelcomeUseCasePage />,
    meta: { group: NAV_GROUPS.PLUGINS, hideInMenu: true, section: 'features' },
  })

  // --- ADR 0052 / 0053 / 0060 deep-linkable routes (from origin/main) ---

  app.addRoute({
    path: P.scope,
    name: '账号与会话',
    parent: null,
    icon: 'Bot',
    element: <ScopeObjectRoute />,
    meta: sectionMeta('sessions', { group: NAV_GROUPS.ACCOUNTS, hideInMenu: true }),
  })

  app.addRoute({
    path: P.scopeAdapter,
    name: '适配器详情',
    parent: P.scope,
    element: <ScopeObjectRoute />,
    meta: sectionMeta('sessions', { group: NAV_GROUPS.ACCOUNTS, hideInMenu: true }),
  })

  app.addRoute({
    path: P.scopeEndpoint,
    name: '聊天账号详情',
    parent: P.scopeAdapter,
    element: <ScopeObjectRoute />,
    meta: sectionMeta('sessions', { group: NAV_GROUPS.ACCOUNTS, hideInMenu: true, fullWidth: true }),
  })

  app.addRoute({
    path: P.scopeConversation,
    name: '会话详情',
    parent: P.scopeEndpoint,
    element: <ScopeObjectRoute />,
    meta: sectionMeta('sessions', { group: NAV_GROUPS.ACCOUNTS, hideInMenu: true, fullWidth: true }),
  })

  app.addRoute({
    path: P.chatMembers,
    name: '聊天成员',
    parent: P.dashboard,
    icon: 'UserRound',
    element: <ChatMembersPage />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: P.features,
    name: '功能矩阵',
    parent: P.plugins,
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
    meta: { group: NAV_GROUPS.AI, hideInMenu: true, section: 'features' },
  })

  app.addRoute({
    path: P.aiSkills,
    name: '技能助手',
    parent: '/ai',
    icon: 'Sparkles',
    element: <SkillsAssistantPage />,
    requiredPermissions: [SKILLS_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true, section: 'features' },
  })

  app.addRoute({
    path: P.aiAmbient,
    name: '群聊插话',
    parent: '/ai',
    icon: 'MessagesSquare',
    element: <AmbientEngagementPage />,
    requiredPermissions: [AMBIENT_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.AI, hideInMenu: true, section: 'features' },
  })

  app.addRoute({
    path: P.aiWorkrooms,
    name: 'Workroom',
    parent: '/ai',
    icon: 'Workflow',
    element: <WorkroomsPage />,
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true, section: 'features' }),
  })

  app.addRoute({
    path: P.aiWorkroomCatalog,
    name: 'Workroom 配置',
    parent: P.aiWorkrooms,
    icon: 'Network',
    element: <WorkroomCatalogPage />,
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true, section: 'features' }),
  })

  app.addRoute({
    path: P.onboarding,
    name: '开始使用',
    parent: null,
    icon: 'Rocket',
    element: <OnboardingPage />,
    meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true, section: 'plugins' },
  })

  app.addRoute({
    path: P.account,
    name: '个人设置',
    parent: null,
    icon: 'UserRound',
    element: <AccountPage />,
    meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true, section: 'overview' },
  })

  // --- Developer Mode routes (5 visible sidebar items: /introspection, /files, /database, /terminal, /agent/sessions) ---

  app.addRoute({
    path: P.introspection,
    name: '运行时能力',
    parent: null,
    icon: 'Blocks',
    element: <IntrospectionPage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, order: 1, fullWidth: true, section: 'features' }),
  })

  app.addRoute({
    path: '/files',
    name: '项目文件',
    parent: null,
    icon: 'FolderOpen',
    element: <FileManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, order: 2, fullWidth: true, section: 'ops' }),
  })

  app.addRoute({
    path: '/database',
    name: '数据库',
    parent: null,
    icon: 'Database',
    element: <DatabasePage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, order: 3, fullWidth: true, section: 'ops' }),
  })

  app.addRoute({
    path: '/terminal',
    name: '终端',
    parent: null,
    icon: 'Terminal',
    element: <OpsTerminalPage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, order: 4, fullWidth: true, section: 'ops' }),
  })

  // Hidden developer / ops deep links

  app.addRoute({
    path: P.permissions,
    name: '命令权限说明',
    parent: P.introspection,
    icon: 'Shield',
    element: <CommandPermissionsPage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, hideInMenu: true, section: 'features' }),
  })

  app.addRoute({
    path: P.scenarioLab,
    name: '消息试验台',
    parent: P.introspection,
    icon: 'FlaskConical',
    element: <ScenarioLabPage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, fullWidth: true, hideInMenu: true, section: 'features' }),
  })

  app.addRoute({
    path: P.agentReplay,
    name: '决策回放',
    parent: '/ai',
    icon: 'Brain',
    element: <BotReplayPage />,
    requiredPermissions: [REPLAY_PERMISSION],
    meta: developerMeta({ group: NAV_GROUPS.AI, fullWidth: true, hideInMenu: true, section: 'overview' }),
  })

  app.addRoute({
    path: '/env',
    name: '环境变量',
    parent: '/config',
    icon: 'KeyRound',
    element: <EnvManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.SETTINGS, fullWidth: true, hideInMenu: true, section: 'ops' }),
  })

  app.addRoute({
    path: P.opsInstance,
    name: '实例',
    parent: '/config',
    icon: 'Server',
    element: <OpsInstancePage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsSelfCheck,
    name: '连接自检',
    parent: '/config',
    icon: 'Stethoscope',
    element: <SelfCheckPage />,
    meta: { group: NAV_GROUPS.SETTINGS, hideInMenu: true },
  })

  app.addRoute({
    path: P.opsTerminal,
    name: '终端',
    parent: '/terminal',
    icon: 'Terminal',
    element: <OpsTerminalPage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, fullWidth: true, hideInMenu: true }),
  })

  app.addRoute({
    path: P.opsDatabase,
    name: '数据库',
    parent: '/database',
    icon: 'Database',
    element: <DatabasePage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, fullWidth: true, hideInMenu: true }),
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
    element: <TaskHubPage />,
    meta: { group: NAV_GROUPS.WORK, hideInMenu: true },
  })

  app.addRoute({
    path: P.opsFiles,
    name: '项目文件',
    parent: '/files',
    icon: 'FolderOpen',
    element: <FileManagePage />,
    meta: developerMeta({ group: NAV_GROUPS.DEVELOPER, fullWidth: true, hideInMenu: true }),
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
    parent: P.dashboard,
    element: <EndpointDetailPage />,
    meta: sectionMeta('sessions', { hideInMenu: true, fullWidth: true, group: NAV_GROUPS.OVERVIEW }),
  })
}
