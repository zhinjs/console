import { useI18n } from '../i18n'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { ConnectionRequiredState } from '../components/connection-required'
import { useRef, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { pluginRpc } from '../utils/plugin-rpc'
import { readErrorSummary } from '../utils/read-error.mjs'
import { useConsoleRead } from '../hooks/use-console-read'
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, PageShell, Skeleton } from '@zhin.js/console-ui'
import { StatusState } from '../components/StatusState'
import { describeSkillsStatus, isPermissionDenied, validateSkillsStatus, SKILLS_STATUS_PERMISSION, type SkillsStatus } from './skills-assistant-model.mjs'

type StatusRead = { denied: true } | { denied: false; status: SkillsStatus }

async function readSkillsStatus(locale: 'zh-CN' | 'en'): Promise<StatusRead> {
  try {
    const data = await pluginRpc<unknown>('root', 'skills')
    return { denied: false, status: validateSkillsStatus(data, locale) }
  } catch (error) {
    if (isPermissionDenied(error)) return { denied: true }
    throw error
  }
}

function formatTime(timestamp: number, locale: 'zh-CN' | 'en'): string {
  return new Date(timestamp).toLocaleString(locale)
}

export default function SkillsAssistantPage({ embedded = false }: { embedded?: boolean } = {}) {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) {
    return embedded
      ? <StatusState kind="disconnected" description={i18n.t("连接已断开或登录状态已失效，请重新登录后继续。")} />
      : <ConnectionRequiredState title={i18n.t("技能助手")} />
  }
  return <SkillsAssistantSession key={scope} embedded={embedded} />
}

function SkillsAssistantSession({ embedded = false }: { embedded?: boolean } = {}) {
  const i18n = useI18n()
  const messages = useRef(i18n); messages.current = i18n
  const readStatus = useCallback(() => readSkillsStatus(messages.current.locale), [])
  const statusRead = useConsoleRead<StatusRead | null>(readStatus, null)
  const headerActions = (
    <Button variant="secondary" size="sm" onClick={() => void statusRead.refresh().catch(() => {})} disabled={statusRead.loading}>
      <RefreshCw className={statusRead.loading ? 'animate-spin' : ''} />{i18n.t("刷新")}
    </Button>
  )
  const content = (
    <>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{i18n.t("辅助挑选技能、工具与插话决策")}</p>
          <div className="flex items-center gap-2">{headerActions}</div>
        </div>
      ) : (
        <PageHeader
          title={i18n.t("技能助手")}
          description={i18n.t("辅助挑选技能、工具与插话决策")}
          actions={headerActions}
        />
      )}
      <div><Button asChild variant="secondary" size="sm"><Link to="/features/ai?tab=purposes">{i18n.t("管理模型用途")}</Link></Button></div>
      <SkillsStatusSection read={statusRead} onRetry={() => { void statusRead.refresh().catch(() => {}) }} />
    </>
  )
  return embedded ? <div className="min-w-0 w-full space-y-5">{content}</div> : <PageShell>{content}</PageShell>
}

type StatusReadState = ReturnType<typeof useConsoleRead<StatusRead | null>>

function SkillsStatusSection({ read, onRetry }: { read: StatusReadState; onRetry: () => void }) {
  const i18n = useI18n()
  if (read.loading && !read.loaded) return <StatusState kind="loading" onRetry={() => { void read.refresh().catch(() => {}) }} placeholder={<Skeleton className="h-40 w-full" />} />
  if (read.error && !read.loaded) {
    return <StatusState error={read.error} description={readErrorSummary(read.error, i18n.t("技能助手状态"), i18n.locale)} onRetry={onRetry} />
  }
  if (!read.data) return null
  if (read.data.denied) {
    return <StatusState kind="forbidden" permissions={[SKILLS_STATUS_PERMISSION]} />
  }
  const view = describeSkillsStatus(read.data.status, i18n.locale)
  return <Card>
    <CardHeader>
      <CardTitle className="text-base">{i18n.t("最近 24 小时帮了 {0} 次", [view.totalCalls])}{view.failedCalls > 0 ? i18n.t("，其中 {0} 次没成功", [view.failedCalls]) : ''}</CardTitle>
      <CardDescription>{i18n.t("仅统计本次启动后最近 24 小时，重启后清零。")}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {read.error && <p className="text-xs text-destructive">{i18n.t("刷新失败，下面是上次读到的数据。")}</p>}
      {view.tasks.length > 0
        ? <div className="grid gap-3 sm:grid-cols-2">
          {view.tasks.map((row) => <div key={row.task} className="space-y-1 rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{row.label}</span>
              <Badge variant={row.modeVariant}>{row.mode}</Badge>
            </div>
            <p className="text-muted-foreground">{i18n.t("用了 {0} 次：给出建议 {1} 次，没有合适的 {2} 次", [row.calls, row.helped, row.noSuggestion])}{row.failed > 0 ? i18n.t("，没成功 {0} 次", [row.failed]) : ''}</p>
            <p className="text-xs text-muted-foreground">{i18n.t("平均每次 ")}{row.averageTime}</p>
          </div>)}
        </div>
        : <StatusState kind="empty" compact title={i18n.t("最近 24 小时还没有用到技能助手。")} description={i18n.t("在「AI 与模型 → 用途」指定模型后生效。")}
          actions={<Button asChild variant="secondary" size="sm"><Link to="/features/ai?tab=purposes">{i18n.t("管理模型用途")}</Link></Button>} />}
      {view.hasActivity && <div className="space-y-1">
        <h3 className="text-sm font-medium">{i18n.t("最近的记录")}</h3>
        <ul className="divide-y rounded-md border text-sm">
          {view.recent.map((entry) => <li key={`${entry.at}-${entry.label}-${entry.outcome}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
            <span className="text-xs text-muted-foreground">{formatTime(entry.at, i18n.locale)}</span>
            <span>{entry.label}</span>
            <span className="text-muted-foreground">{entry.text}</span>
            <span className="text-xs text-muted-foreground">{entry.duration}</span>
          </li>)}
        </ul>
      </div>}
    </CardContent>
  </Card>
}
