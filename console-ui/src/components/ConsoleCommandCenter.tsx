import { routeLabel } from '../i18n/navigation'
import { translate } from '../i18n/locale.mjs'
import { useI18n } from '../i18n'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Code2, CornerDownLeft, Languages, Moon, Search, Sun } from 'lucide-react'
import { cn, Dialog, DialogContent, DialogDescription, DialogTitle, ListItemButton } from '@zhin.js/ui'
import { type ConsoleRouteRecord } from '@zhin.js/client'
import { getSidebarLucideIcon } from './sidebarMenuIcons'
import { COMMAND_GROUP_ORDER, NAV_GROUPS, isDeveloperRoute } from '../navigation-taxonomy'
import {
  commandScore,
  commandSearchTargets,
  isCommandRoute,
  pluginPageCommand,
  pluginSearchTargets,
  ROUTE_SEARCH_HINTS,
} from './command-center-model.mjs'
import { CONSOLE_REST } from '../contracts/zhin-console'
import { apiFetch } from '../utils/auth'
import { pluginDirectory, readPluginDirectory, subscribePluginDirectory } from '../plugin-pages.mjs'
import { canSeeRoute } from '../navigation-sections.mjs'
import { useConsoleAccess } from '../hooks/use-console-access'
import { openLogPanel } from './log-panel/log-panel-store.mjs'
import { LOG_PANEL_SHORTCUT_LABEL, logPanelAvailable } from './log-panel/log-panel-model.mjs'

const RECENT_KEY = 'zhin.console.command-center.recent'
const RECENT_LIMIT = 5

const ROUTE_DESCRIPTIONS: Record<string, string> = {
  '/dashboard': '机器人是否正常、有什么要处理',
  '/attention': '登录、离线账号、插件与配置问题、待审批：需要你动手的事项',
  '/chat': '与 Agent 对话并处理工作',
  '/sandbox': '与 Agent 对话并处理工作',
  '/ai': '管理模型策略、群聊插话、技能助手与 AI 用量',
  '/tasks': '按常见场景快速完成配置向导',
  '/use-cases/group-welcome': '一步步配置新成员入群欢迎并到真实群验证',
  '/agent/workbench': '看看 AI 机器人是否准备好、最近做了什么',
  '/agent/workrooms': '按 Project 查看 Workroom Run、Task 与 Assignment',
  '/agent/workrooms/catalog': '配置协作空间、Bot Endpoint 与成员 Agent 映射',
  '/agent/sessions': '看看机器人和大家聊过什么，并从某段继续聊',
  '/agent/models': '配置默认模型策略与 API 凭证',
  '/agent/ambient': '配置群聊插话策略与触发门槛',
  '/agent/skills': '管理 AI 技能与工作流能力',
  '/agent/usage': '查看模型调用次数与 Token 消耗统计',
  '/agent/replay': '回放历史 AI 决策过程与工具调用',
  '/introspection': '检查命令、中间件、组件、Endpoint、Agent、工具与 MCP',
  '/scenario-lab': '构造消息场景并验证机器人响应',
  '/logs': '查看出错、警告和运行过程',
  '/schedules': '到点自动做事、发模板消息或跑工具',
  '/plugins': '管理已安装插件、配置与功能商店',
  '/marketplace': '找新功能并安装',
  '/config': '配置系统参数、权限与项目设置',
  '/env': '管理运行环境变量',
  '/files': '浏览和编辑项目文件',
  '/database': '检查数据表、记录与持久化状态',
  '/terminal': '打开宿主机 Shell 或白名单 SSH 终端',
  '/account': '修改密码、管理我的 API 令牌',
  '/access/users': '管理能登录 Console 的用户与角色绑定',
  '/access/roles': '查看内置角色，创建自定义角色与权限',
  '/access/tokens': '查看并吊销所有用户的 API 令牌',
  '/access/audit': '查看登录、权限变更与被拒绝的请求',
}

const ALIAS_HINT_PATHS: Record<string, string> = {
  '/chat': '/sandbox',
  '/ai': '/features/ai',
  '/agent/models': '/features/ai',
  '/agent/ambient': '/features/ai/ambient',
  '/agent/skills': '/features/ai/skills',
  '/agent/workrooms': '/features/ai/workrooms',
  '/agent/workrooms/catalog': '/features/ai/workrooms/catalog',
  '/schedules': '/ops/schedules',
  '/config': '/ops/config',
  '/env': '/ops/env',
  '/files': '/ops/files',
  '/database': '/ops/database',
  '/terminal': '/ops/terminal',
}

const EXCLUDED_COMMAND_PATHS = new Set([
  '/sandbox',
  '/terminal',
  '/schedules',
])

interface CommandTarget {
  path: string
  title: string
  group: string
  description: string
  /** Search-only words; never displayed. */
  keywords?: readonly string[]
  icon?: React.ReactNode | string
  kind?: 'page' | 'action'
  developerOnly?: boolean
  /** Listed only for a query (every plugin, every command): the idle palette stays short. */
  searchOnly?: boolean
  onExecute?: () => void
  /** Runs in place instead of navigating (`path` is then only the entry's id). */
  run?: () => void
  /** Keyboard shortcut shown next to the entry. */
  shortcut?: string
}

export interface ConsoleCommandCenterProps {
  routes: readonly ConsoleRouteRecord[]
  onToggleTheme?: () => void
  theme?: 'light' | 'dark'
  onToggleDeveloperMode?: () => void
  developerMode?: boolean
  onToggleLocale?: () => void
}

/** Opens the bottom log panel without leaving the page; listed only for principals who can see /logs. */
const LOG_PANEL_ACTION: CommandTarget = {
  path: '#log-panel',
  title: '打开日志面板',
  group: '快捷动作',
  description: '在当前页面底部查看实时日志，不离开页面',
  keywords: ['日志', '日志面板', '底部', '实时日志', 'log', 'logs', 'panel'],
  icon: 'FileText',
  kind: 'action',
  shortcut: LOG_PANEL_SHORTCUT_LABEL,
  run: () => { openLogPanel() },
}

interface CommandGroup {
  label: string
  items: CommandTarget[]
}

const QUICK_ACTIONS: readonly CommandTarget[] = [
  {
    path: '/dashboard',
    title: '查看总览',
    group: '快捷动作',
    description: '查看机器人运行状态与待处理事项',
    icon: 'LayoutDashboard',
    kind: 'action',
  },
  {
    path: '/chat',
    title: '进入会话',
    group: '快捷动作',
    description: '与 Agent 对话并处理工作',
    icon: 'MessageSquare',
    kind: 'action',
  },
  {
    path: '/ai?tab=models',
    title: '配置 AI 模型',
    group: '快捷动作',
    description: '管理模型策略与 API 凭证',
    icon: 'Sparkles',
    kind: 'action',
  },
  {
    path: '/plugins',
    title: '插件中心',
    group: '快捷动作',
    description: '管理已安装插件、配置与功能商店',
    icon: 'Package',
    kind: 'action',
  },
  {
    path: '/logs?level=error',
    title: '查看错误日志',
    group: '快捷动作',
    description: '只显示 error 级别的运行日志',
    icon: 'FileText',
    kind: 'action',
    developerOnly: true,
  },
  {
    path: '/introspection?tab=commands',
    title: '试运行命令',
    group: '快捷动作',
    description: '打开命令目录并检查参数契约',
    icon: 'Terminal',
    kind: 'action',
    developerOnly: true,
  },
  {
    path: '/introspection?tab=components',
    title: '预览消息组件',
    group: '快捷动作',
    description: '用真实消息渲染器检查组件输出',
    icon: 'Blocks',
    kind: 'action',
    developerOnly: true,
  },
  {
    path: '/introspection?tab=tools',
    title: '检查 Agent 工具',
    group: '快捷动作',
    description: '查看 Tool Schema、来源与可用性',
    icon: 'Wrench',
    kind: 'action',
    developerOnly: true,
  },
]

function readRecentPaths(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function rememberPath(path: string): string[] {
  const next = [path, ...readRecentPaths().filter((item) => item !== path)].slice(0, RECENT_LIMIT)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // Navigation remains available when storage is disabled or quota-limited.
  }
  return next
}

function groupedTargets(
  targets: CommandTarget[],
  query: string,
  recentPaths: string[],
  locale: 'zh-CN' | 'en' = 'zh-CN',
): CommandGroup[] {
  const ranked = targets
    .map((target) => ({ target, score: commandScore(target, query) }))
    .filter((entry) => entry.score > 0 && (!entry.target.searchOnly || query.trim()))
    .sort((left, right) => right.score - left.score || left.target.title.localeCompare(right.target.title))
    .map((entry) => entry.target)

  if (query.trim()) return ranked.length ? [{ label: translate(locale, "搜索结果"), items: ranked }] : []

  const groups: CommandGroup[] = []
  const recent = recentPaths
    .map((path) => targets.find((target) => target.path === path))
    .filter((target): target is CommandTarget => target != null)
  if (recent.length) groups.push({ label: translate(locale, "最近访问"), items: recent })

  const recentSet = new Set(recent.map((target) => target.path))
  const byGroup = new Map<string, CommandTarget[]>()
  for (const target of ranked) {
    if (recentSet.has(target.path)) continue
    const items = byGroup.get(target.group) ?? []
    items.push(target)
    byGroup.set(target.group, items)
  }
  const labels = [...byGroup.keys()].sort((left, right) => {
    const order: readonly string[] = [...COMMAND_GROUP_ORDER, '系统操作']
    const leftIndex = order.indexOf(left)
    const rightIndex = order.indexOf(right)
    return (leftIndex < 0 ? 999 : leftIndex) - (rightIndex < 0 ? 999 : rightIndex)
      || left.localeCompare(right)
  })
  for (const label of labels) groups.push({ label, items: byGroup.get(label) ?? [] })
  return groups
}

const OPEN_COMMAND_CENTER_EVENT = 'zhin:open-command-center'

/** Opens the ⌘K command center from anywhere (e.g. the not-found page); a no-op until the top bar mounts. */
export function openCommandCenter(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_COMMAND_CENTER_EVENT))
}

/** The platform's command center shortcut, as shown on keys: ⌘ K on Apple devices, Ctrl K elsewhere. */
export function commandCenterShortcut(): string {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/u.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
}

export function ConsoleCommandCenter({
  routes,
  onToggleTheme,
  theme,
  onToggleDeveloperMode,
  developerMode,
  onToggleLocale,
}: ConsoleCommandCenterProps) {
  const i18n = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef(new Map<number, HTMLButtonElement>())
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [recentPaths, setRecentPaths] = useState<string[]>(() => readRecentPaths())
  const [shortcut, setShortcut] = useState('Ctrl K')
  const access = useConsoleAccess()
  const plugins = useSyncExternalStore(subscribePluginDirectory, pluginDirectory, pluginDirectory)

  // Chat commands from the introspection catalog and installed plugins (/api/plugins), read when the palette opens.
  const commandsVisible = routes.some(route => route.path === '/introspection' && canSeeRoute(route, access))
  const pluginsVisible = routes.some(route => route.path === '/plugins/:name' && canSeeRoute(route, access))
  const [commands, setCommands] = useState<unknown[]>([])
  const [installed, setInstalled] = useState<ReturnType<typeof readPluginDirectory>>({})
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const read = (path: string) => apiFetch(path, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .catch(() => null)
    if (commandsVisible) {
      void read(`${CONSOLE_REST.INTROSPECTION}/commands?page=1&pageSize=100`).then((body: { success?: boolean; data?: { items?: unknown[] } } | null) => {
        if (!controller.signal.aborted && body?.success === true && Array.isArray(body.data?.items)) setCommands(body.data.items)
      })
    }
    if (pluginsVisible) {
      void read('/api/plugins').then((body: unknown) => {
        if (!controller.signal.aborted && body) setInstalled(readPluginDirectory(body))
      })
    }
    return () => controller.abort()
  }, [open, commandsVisible, pluginsVisible])

  // Listing and sorting every entry takes a while on a slow device, so not before the first opening. Kept
  // afterwards: the list stays in place while the dialog closes.
  const usedRef = useRef(false)
  if (open) usedRef.current = true
  const used = usedRef.current
  const targets = useMemo<CommandTarget[]>(() => {
    if (!used) return []
    const actions = [
      ...(logPanelAvailable(routes, access) ? [LOG_PANEL_ACTION] : []),
      ...QUICK_ACTIONS.filter(action =>
        routes.some(route => route.path === action.path.split('?')[0] && canSeeRoute(route, access)),
      ),
    ]
    const systemActions: CommandTarget[] = []
    if (onToggleTheme) {
      systemActions.push({
        path: 'action:toggle-theme',
        title: i18n.t('切换深色 / 浅色外观'),
        group: '系统操作',
        description: theme === 'dark'
          ? i18n.t('当前为深色外观，切换为浅色')
          : i18n.t('当前为浅色外观，切换为深色'),
        keywords: ['主题', '外观', '深色', '浅色', '暗色', '亮色', 'theme', 'dark', 'light'],
        icon: theme === 'dark' ? <Sun /> : <Moon />,
        kind: 'action',
        onExecute: onToggleTheme,
      })
    }
    if (onToggleDeveloperMode) {
      systemActions.push({
        path: 'action:toggle-developer-mode',
        title: i18n.t('切换开发者模式'),
        group: '系统操作',
        description: developerMode
          ? i18n.t('当前已开启开发者模式，点击关闭')
          : i18n.t('当前为标准模式，点击开启开发者工具'),
        keywords: ['开发者', '开发者模式', '日志', '数据库', '终端', 'developer', 'dev'],
        icon: <Code2 />,
        kind: 'action',
        onExecute: onToggleDeveloperMode,
      })
    }
    if (onToggleLocale) {
      systemActions.push({
        path: 'action:toggle-locale',
        title: i18n.t('切换界面语言'),
        group: '系统操作',
        description: i18n.t('在简体中文与 English 之间切换'),
        keywords: ['语言', '英文', '中文', 'locale', 'language', 'english', 'chinese'],
        icon: <Languages />,
        kind: 'action',
        onExecute: onToggleLocale,
      })
    }
    const routeTargets = routes
      .filter((route) =>
        isCommandRoute(route)
        && !EXCLUDED_COMMAND_PATHS.has(route.path)
        && canSeeRoute(route, access)
        && !actions.some(action => action.path === route.path),
      )
      .map((route): CommandTarget => {
        const title = routeLabel(route, i18n.locale)
        const plugin = pluginPageCommand(route, plugins)
        if (plugin) {
          return {
            path: plugin.path,
            title,
            group: NAV_GROUPS.PLUGINS,
            description: plugin.description ? `${plugin.plugin} · ${plugin.description}` : i18n.t("{0} 插件的页面", [plugin.plugin]),
            keywords: plugin.keywords,
            icon: route.icon,
            kind: 'page',
          }
        }
        const hintKey = ALIAS_HINT_PATHS[route.path] ?? route.path
        const hint = ROUTE_SEARCH_HINTS[route.path] ?? ROUTE_SEARCH_HINTS[hintKey]
        const desc = ROUTE_DESCRIPTIONS[route.path] ?? hint?.description
        return {
          path: route.path,
          title,
          group: route.meta?.group ?? NAV_GROUPS.PLUGINS,
          description: desc ? i18n.t(desc) : i18n.t("打开 {0}", [title]),
          keywords: [...(hint?.keywords ?? []), route.name, desc ?? ''].filter(Boolean),
          icon: route.icon,
          kind: 'page',
          developerOnly: isDeveloperRoute(route),
        }
      })
      .filter((target, index, all) => all.findIndex(other => other.path === target.path) === index)

    return [
      ...actions.map(action => ({
        ...action,
        title: i18n.t(action.title),
        description: i18n.t(action.description),
        keywords: [
          action.title,
          action.description,
          ...(action.keywords ?? []),
          ...(ROUTE_SEARCH_HINTS[action.path]?.keywords ?? []),
        ],
      })),
      ...routeTargets,
      ...(pluginsVisible
        ? pluginSearchTargets(
            Object.keys(installed).length ? installed : plugins,
            (message, values) => i18n.t(message, values),
            routes.flatMap(route => pluginPageCommand(route, plugins)?.plugin ?? []),
          ).map(target => ({ ...target, group: NAV_GROUPS.PLUGINS, icon: 'Puzzle' }))
        : []),
      ...commandSearchTargets(commands, (message, values) => i18n.t(message, values))
        .map(target => ({ ...target, group: i18n.t("命令"), icon: 'Terminal' })),
      ...systemActions,
    ]
  }, [
    routes,
    i18n,
    access,
    plugins,
    commands,
    installed,
    pluginsVisible,
    onToggleTheme,
    theme,
    onToggleDeveloperMode,
    developerMode,
    onToggleLocale,
  ])

  const groups = useMemo(
    () => groupedTargets(targets, query, recentPaths, i18n.locale),
    [query, recentPaths, targets, i18n],
  )
  const visibleTargets = useMemo(() => groups.flatMap((group) => group.items), [groups])

  useEffect(() => {
    setShortcut(commandCenterShortcut())
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === 'k') {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    const onOpenRequest = () => setOpen(true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener(OPEN_COMMAND_CENTER_EVENT, onOpenRequest)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(OPEN_COMMAND_CENTER_EVENT, onOpenRequest)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setSelectedIndex(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  useEffect(() => {
    itemRefs.current.get(selectedIndex)?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  const runTarget = (target: CommandTarget) => {
    if (target.onExecute) {
      setOpen(false)
      target.onExecute()
      return
    }
    setRecentPaths(rememberPath(target.path))
    setOpen(false)
    // Let the dialog hand focus back first, so the log panel then takes it and later returns it there.
    if (target.run) { const run = target.run; requestAnimationFrame(() => run()); return }
    if (target.path !== `${location.pathname}${location.search}`) navigate(target.path)
  }

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelectedIndex((index) => visibleTargets.length ? (index + 1) % visibleTargets.length : 0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedIndex((index) => visibleTargets.length
        ? (index - 1 + visibleTargets.length) % visibleTargets.length
        : 0)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const target = visibleTargets[selectedIndex]
      if (target) runTarget(target)
    }
  }

  let runningIndex = 0
  return (
    <>
      <ListItemButton
        type="button"
        className="console-command-trigger max-md:min-h-0"
        onClick={() => setOpen(true)}
        aria-label={i18n.t("打开 Console 快速跳转")}
        aria-keyshortcuts="Control+K Meta+K"
        data-tooltip={`${i18n.t("搜索页面或执行动作")}（${shortcut}）`}
      >
        <Search aria-hidden="true" />
        <span className="hidden lg:inline">{i18n.t("搜索页面或执行动作")}</span>
        <span className="lg:hidden">{i18n.t("搜索与动作")}</span>
        <kbd>{shortcut}</kbd>
      </ListItemButton>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="console-command-center gap-0 overflow-hidden p-0">
          <DialogTitle className="sr-only">Console Command Center</DialogTitle>
          <DialogDescription className="sr-only">{i18n.t("搜索 Console 页面或执行快捷动作")}</DialogDescription>

          <div className="console-command-search pr-16">
            <Search aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={i18n.t("搜索页面或动作，例如“错误日志”“组件预览”…")}
              aria-label={i18n.t("搜索 Console 页面或快捷动作")}
              role="combobox"
              aria-expanded="true"
              aria-controls="console-command-results"
              aria-activedescendant={visibleTargets[selectedIndex] ? `console-command-${selectedIndex}` : undefined}
              autoComplete="off"
            />
            {query ? <span className="console-command-count">{visibleTargets.length}</span> : null}
          </div>

          <div id="console-command-results" className="console-command-results" role="listbox">
            {groups.length ? groups.map((group) => (
              <section key={i18n.t(group.label)} className="console-command-group" role="group" aria-label={i18n.t(group.label)}>
                <div className="console-command-group-label">{i18n.t(group.label)}</div>
                {group.items.map((target) => {
                  const itemIndex = runningIndex++
                  const Icon = typeof target.icon === 'string' ? getSidebarLucideIcon(target.icon) : null
                  const selected = itemIndex === selectedIndex
                  const current = !target.onExecute && !target.run && (
                    location.pathname === target.path
                    || location.pathname.startsWith(`${target.path}/`)
                  )
                  return (
                    <ListItemButton
                      key={target.path}
                      id={`console-command-${itemIndex}`}
                      ref={(node) => {
                        if (node) itemRefs.current.set(itemIndex, node)
                        else itemRefs.current.delete(itemIndex)
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={cn('console-command-item', selected && 'is-selected')}
                      onMouseEnter={() => setSelectedIndex(itemIndex)}
                      onClick={() => runTarget(target)}
                    >
                      <span className="console-command-icon">{Icon ? <Icon /> : target.icon}</span>
                      <span className="min-w-0 flex-1 text-left">
                        <span className="console-command-title">
                          {target.title}
                          {target.kind === 'action' ? <small>{i18n.t("动作")}</small> : null}
                          {target.developerOnly ? <small>{i18n.t("开发者")}</small> : null}
                        </span>
                        <span className="console-command-description">{target.description}</span>
                      </span>
                      <span className="console-command-trailing inline-flex shrink-0 flex-nowrap items-center gap-2 whitespace-nowrap">
                        {target.shortcut ? <kbd className="console-command-shortcut">{target.shortcut}</kbd> : null}
                        {current ? <span className="console-command-current"><Check />{i18n.t("当前")}</span> : <ArrowRight />}
                      </span>
                    </ListItemButton>
                  )
                })}
              </section>
            )) : (
              <div className="console-command-empty">
                <Search />
                <strong>{i18n.t("没有匹配的功能")}</strong>
                <span>{i18n.t("试试“Agent”“日志”“群组”或“配置”")}</span>
              </div>
            )}
          </div>

          <footer className="console-command-footer">
            <span><kbd>↑</kbd><kbd>↓</kbd>{i18n.t("选择")}</span>
            <span><kbd><CornerDownLeft /></kbd>{i18n.t("打开")}</span>
            <span><kbd>Esc</kbd>{i18n.t("关闭")}</span>
            {logPanelAvailable(routes, access) ? <span className="hidden sm:inline-flex"><kbd>{LOG_PANEL_SHORTCUT_LABEL}</kbd>{i18n.t("日志面板")}</span> : null}
            <span className="ml-auto hidden sm:inline">{targets.length} {i18n.t(" 个入口")}</span>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  )
}
