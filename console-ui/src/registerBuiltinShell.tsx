import { app } from './utils/console-client'
import HomePage from './pages/dashboard'
import { REPLAY_PERMISSION } from './pages/bot-replay-model.mjs'
import { AMBIENT_STATUS_PERMISSION } from './pages/ambient-engagement-model.mjs'
import { SKILLS_STATUS_PERMISSION } from './pages/skills-assistant-model.mjs'
import { LegacyRedirect } from './components/legacy-redirect'
import { CONSOLE_PATHS as P, LEGACY_ROUTE_REDIRECTS } from './console-routes.mjs'
import { NAV_GROUPS } from './navigation-taxonomy'
import { lazyPage } from './lazy-page'

// Loaded when first opened (#64 `route-code-splitting`): large pages reached from deep in the menu —
// 终端 (xterm), 项目文件 (highlight.js), 数据库, 运行时能力, AI 与模型. 首页 and sign-in stay in the first screen.
const FileManagePage = lazyPage(() => import('./pages/files'))
const DatabasePage = lazyPage(() => import('./pages/database/database-page'))
const IntrospectionPage = lazyPage(() => import('./pages/introspection'))
const PersonalModelsPage = lazyPage(() => import('./pages/personal-models'))
const OpsTerminalPage = lazyPage(() => import('./pages/ops/terminal'))

// Every other page too (#64 `route-code-splitting-rest`): the sign-in page downloaded them all. Only 首页,
// the first page after signing in, is in the first screen; `scripts/first-screen-size.mjs` keeps it so.
const AttentionPage = lazyPage(() => import('./pages/attention'))
const PluginsPage = lazyPage(() => import('./pages/plugins'))
const PluginDetailPage = lazyPage(() => import('./pages/plugin-detail'))
const ScopeObjectRoute = lazyPage(() => import('./pages/scope'))
const LogsPage = lazyPage(() => import('./pages/logs'))
const ConfigPage = lazyPage(() => import('./pages/config'))
const EnvManagePage = lazyPage(() => import('./pages/env'))
const MarketplacePage = lazyPage(() => import('./pages/marketplace'))
const TaskHubPage = lazyPage(() => import('./pages/task-hub'))
const WelcomeUseCasePage = lazyPage(() => import('./pages/welcome-use-case'))
const ScenarioLabPage = lazyPage(() => import('./pages/scenario-lab'))
const CommandPermissionsPage = lazyPage(() => import('./pages/command-permissions'))
const AgentWorkbenchPage = lazyPage(() => import('./pages/agent-workbench'))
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
const AccessUsersPage = lazyPage(() => import('./pages/access/users'))
const AccessRolesPage = lazyPage(() => import('./pages/access/roles'))
const AccessTokensPage = lazyPage(() => import('./pages/access/tokens'))
const AccessAuditPage = lazyPage(() => import('./pages/access/audit'))
const ChatMembersPage = lazyPage(() => import('./pages/chat-members'))
const AiHubPage = lazyPage(() => import('./pages/ai-hub'))
const SchedulesPage = lazyPage(() => import('./pages/schedules'))

let builtinPagesRegistered = false

/**
 * Builtin pages in the ADR 0052 sections. `meta.group` is the section label; the order
 * inside a section follows `meta.order`.
 *
 * Width: every page sits in the content column (`--console-content-max`, 1440px). Only
 * workspaces whose panes split the screen opt out with `meta.fullWidth` and fill the canvas
 * between the same page gutters: 运行日志, the account / conversation workspace (member
 * column from 1440px), Workroom boards, 消息场景试验台, 数据库 and 终端. Tables and lists
 * (功能矩阵, 运行时能力, 审计日志) stay in the column (zhinjs/zhin#1250).
 */
export function registerBuiltinConsolePages() {
  if (builtinPagesRegistered) return
  builtinPagesRegistered = true

  // 概览 — 现在怎么样？
  app.addRoute({ path: P.dashboard, name: '首页', parent: null, icon: 'Home', element: <HomePage />, meta: { group: NAV_GROUPS.OVERVIEW, order: 0 } })
  app.addRoute({ path: P.attention, name: '需要你处理', parent: null, icon: 'Bell', element: <AttentionPage />, meta: { group: NAV_GROUPS.OVERVIEW, order: 0.5 } })
  app.addRoute({ path: P.logs, name: '运行日志', parent: null, icon: 'FileText', element: <LogsPage />, meta: { group: NAV_GROUPS.OVERVIEW, order: 1, fullWidth: true } })
  app.addRoute({ path: P.agentWorkbench, name: '机器人状态', parent: null, icon: 'Brain', element: <AgentWorkbenchPage />, meta: { group: NAV_GROUPS.OVERVIEW, order: 2 } })
  app.addRoute({
    path: P.agentReplay,
    name: '决策回放',
    parent: P.agentWorkbench,
    icon: 'Brain',
    element: <BotReplayPage />,
    requiredPermissions: [REPLAY_PERMISSION],
    meta: { group: NAV_GROUPS.OVERVIEW, order: 2, hideInMenu: true },
  })
  app.addRoute({
    path: P.agentUsage,
    name: 'Token 用量',
    parent: null,
    icon: 'BarChart3',
    element: <TokenUsagePage />,
    requiredPermissions: ['control:read'],
    meta: { group: NAV_GROUPS.OVERVIEW, order: 3 },
  })

  // 会话 — 在和谁说话？对象树 全局 ─ 适配器 ─ 账号 ─ 会话，每级一个对象页（沙盒由插件页面注册，见 PLUGIN_PAGE_PLACEMENT）
  app.addRoute({ path: P.scope, name: '账号与会话', parent: null, icon: 'Bot', element: <ScopeObjectRoute />, meta: { group: NAV_GROUPS.WORK, order: 1 } })
  app.addRoute({ path: P.scopeAdapter, name: '适配器详情', parent: P.scope, element: <ScopeObjectRoute />, meta: { group: NAV_GROUPS.WORK, hideInMenu: true } })
  app.addRoute({ path: P.scopeEndpoint, name: '聊天账号详情', parent: P.scopeAdapter, element: <ScopeObjectRoute />, meta: { group: NAV_GROUPS.WORK, hideInMenu: true, fullWidth: true } })
  app.addRoute({ path: P.scopeConversation, name: '会话详情', parent: P.scopeEndpoint, element: <ScopeObjectRoute />, meta: { group: NAV_GROUPS.WORK, hideInMenu: true, fullWidth: true } })
  // ADR 0060 §7: the people behind chat identities; every signed-in user also finds 「我的聊天身份」 here.
  app.addRoute({ path: P.chatMembers, name: '聊天成员', parent: null, icon: 'UserRound', element: <ChatMembersPage />, meta: { group: NAV_GROUPS.WORK, order: 1.5 } })
  app.addRoute({ path: P.agentSessions, name: '聊天记录', parent: null, icon: 'GitBranch', element: <AgentSessionsPage />, meta: { group: NAV_GROUPS.WORK, order: 2 } })

  // 功能 — 机器人能做什么、在哪里做？
  app.addRoute({ path: P.features, name: '功能矩阵', parent: null, icon: 'ToggleLeft', element: <FeatureMatrixPage />, meta: { group: NAV_GROUPS.FEATURES, order: 0 } })
  app.addRoute({ path: P.featureGlobal, name: '全局配置', parent: P.features, element: <GlobalFeatureConfigPage />, meta: { group: NAV_GROUPS.FEATURES, hideInMenu: true } })
  app.addRoute({ path: P.ai, name: 'AI 与模型', parent: null, icon: 'KeyRound', element: <PersonalModelsPage />, meta: { group: NAV_GROUPS.FEATURES, order: 2 } })
  app.addRoute({
    path: P.aiSkills,
    name: '技能助手',
    parent: null,
    icon: 'Sparkles',
    element: <SkillsAssistantPage />,
    requiredPermissions: [SKILLS_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.FEATURES, order: 3 },
  })
  app.addRoute({
    path: P.aiAmbient,
    name: '群聊插话',
    parent: null,
    icon: 'MessagesSquare',
    element: <AmbientEngagementPage />,
    requiredPermissions: [AMBIENT_STATUS_PERMISSION],
    meta: { group: NAV_GROUPS.FEATURES, order: 4 },
  })
  app.addRoute({ path: P.aiWorkrooms, name: 'Workroom', parent: null, icon: 'Workflow', element: <WorkroomsPage />, meta: { group: NAV_GROUPS.FEATURES, order: 5, fullWidth: true } })
  app.addRoute({
    path: P.aiWorkroomCatalog,
    name: 'Workroom 配置',
    parent: P.aiWorkrooms,
    icon: 'Network',
    element: <WorkroomCatalogPage />,
    meta: { group: NAV_GROUPS.FEATURES, order: 5, fullWidth: true, hideInMenu: true },
  })
  app.addRoute({ path: P.introspection, name: '运行时能力', parent: null, icon: 'Blocks', element: <IntrospectionPage />, meta: { group: NAV_GROUPS.FEATURES, order: 6 } })
  app.addRoute({ path: P.permissions, name: '命令权限说明', parent: P.introspection, icon: 'Shield', element: <CommandPermissionsPage />, meta: { group: NAV_GROUPS.FEATURES, order: 6, hideInMenu: true } })
  app.addRoute({ path: P.groupWelcome, name: '群欢迎配置流程', parent: P.features, element: <WelcomeUseCasePage />, meta: { hideInMenu: true, group: NAV_GROUPS.FEATURES } })

  // 插件 — 装了什么？
  app.addRoute({ path: P.plugins, name: '插件', parent: null, icon: 'Package', element: <PluginsPage />, meta: { group: NAV_GROUPS.PLUGINS, order: 0 } })
  app.addRoute({ path: P.pluginDetail, name: '插件详情', parent: P.plugins, element: <PluginDetailPage />, meta: { hideInMenu: true, group: NAV_GROUPS.PLUGINS } })
  app.addRoute({ path: P.marketplace, name: '插件市场', parent: null, icon: 'Store', element: <MarketplacePage />, meta: { group: NAV_GROUPS.PLUGINS, order: 1 } })

  // 运维 — 宿主机怎么样？（实例：ADR 0054；终端：ADR 0051）
  app.addRoute({ path: P.opsInstance, name: '实例', parent: null, icon: 'Server', element: <OpsInstancePage />, meta: { group: NAV_GROUPS.OPS, order: -1 } })
  app.addRoute({ path: P.opsDatabase, name: '数据库', parent: null, icon: 'Database', element: <DatabasePage />, meta: { group: NAV_GROUPS.OPS, order: 0, fullWidth: true } })
  app.addRoute({ path: P.opsConfig, name: '配置文件', parent: null, icon: 'Settings', element: <ConfigPage />, meta: { group: NAV_GROUPS.OPS, order: 1 } })
  app.addRoute({ path: P.opsEnv, name: '环境变量', parent: null, icon: 'KeyRound', element: <EnvManagePage />, meta: { group: NAV_GROUPS.OPS, order: 2 } })
  app.addRoute({ path: P.opsSchedules, name: '定时任务', parent: null, icon: 'ClipboardList', element: <TaskHubPage />, meta: { group: NAV_GROUPS.OPS, order: 3 } })
  app.addRoute({ path: P.opsFiles, name: '项目文件', parent: null, icon: 'FolderOpen', element: <FileManagePage />, meta: { group: NAV_GROUPS.OPS, order: 4 } })
  app.addRoute({ path: P.opsTerminal, name: '终端', parent: null, icon: 'Terminal', element: <OpsTerminalPage />, meta: { group: NAV_GROUPS.OPS, order: 5, fullWidth: true } })
  // Reached from 仍在加载… and the connection indicator; every signed-in principal may run it.
  app.addRoute({ path: P.opsSelfCheck, name: '连接自检', parent: null, icon: 'Stethoscope', element: <SelfCheckPage />, meta: { group: NAV_GROUPS.OPS, order: 6 } })
  // A developer tool (preview a plugin's messages, export a regression), not a bot feature: 运维, after 连接自检.
  // Same address and permission (feature.view) as when it sat in 功能 (#64 scenario-lab-placement).
  app.addRoute({ path: P.scenarioLab, name: '消息场景试验台', parent: null, icon: 'FlaskConical', element: <ScenarioLabPage />, meta: { group: NAV_GROUPS.OPS, order: 7, fullWidth: true } })

  // 访问控制 — 谁能做什么？（ADR 0049）
  app.addRoute({ path: P.accessUsers, name: '用户', parent: null, icon: 'Users', element: <AccessUsersPage />, meta: { group: NAV_GROUPS.ACCESS, order: 0 } })
  app.addRoute({ path: P.accessRoles, name: 'Console 角色', parent: null, icon: 'Shield', element: <AccessRolesPage />, meta: { group: NAV_GROUPS.ACCESS, order: 1 } })
  app.addRoute({ path: P.accessTokens, name: 'API 令牌', parent: null, icon: 'KeyRound', element: <AccessTokensPage />, meta: { group: NAV_GROUPS.ACCESS, order: 2 } })
  app.addRoute({ path: P.accessAudit, name: '审计日志', parent: null, icon: 'Activity', element: <AccessAuditPage />, meta: { group: NAV_GROUPS.ACCESS, order: 3 } })

  // 个人：引导（ADR 0053）与个人设置（ADR 0049），不在菜单里，从横幅与顶栏进入。
  app.addRoute({ path: P.onboarding, name: '开始使用', parent: null, icon: 'Rocket', element: <OnboardingPage />, meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true } })
  app.addRoute({ path: P.account, name: '个人设置', parent: null, icon: 'UserRound', element: <AccountPage />, meta: { group: NAV_GROUPS.OVERVIEW, hideInMenu: true } })

  // Old routes stay as hidden redirects (ADR 0052 迁移).
  for (const [path, rule] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
    app.addRoute({ path, name: path, parent: rule.to, element: <LegacyRedirect />, meta: { hideInMenu: true } })
  }

  // Compatibility / redesign direct routes preserved across merge (lazy-loaded, out of top-bar menu).
  app.addRoute({ path: '/ai', name: 'AI 中心', parent: P.ai, element: <AiHubPage />, requiredPermissions: ['feature.view'], meta: { group: NAV_GROUPS.FEATURES, hideInMenu: true } })
  app.addRoute({ path: '/schedules', name: '定时任务', parent: P.opsSchedules, element: <SchedulesPage />, requiredPermissions: ['ops.schedule.read'], meta: { group: NAV_GROUPS.OPS, hideInMenu: true } })
  app.addRoute({ path: '/terminal', name: '终端', parent: P.opsTerminal, element: <OpsTerminalPage />, requiredPermissions: ['ops.terminal'], meta: { group: NAV_GROUPS.OPS, hideInMenu: true, fullWidth: Boolean(1) } })
  app.addRoute({ path: '/chat', name: '会话', parent: P.scope, element: <LegacyRedirect fallback={P.sandbox} />, meta: { group: NAV_GROUPS.WORK, hideInMenu: true } })
}
