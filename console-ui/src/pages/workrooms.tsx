import { useI18n } from '../i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Activity, AlertTriangle, Coins, MessagesSquare, RefreshCw, Settings2, Workflow } from 'lucide-react'
import { Badge, Button, Card, CardContent, cn, EmptyState, ListItemButton, PageHeader, PageShell, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Skeleton } from '@zhin.js/ui'
import { useEngagementDetail, useEngagements, useVenues, type ConsoleEngagementDetail } from '@zhin.js/client'
import { startVisiblePolling } from '../hooks/visible-polling.mjs'
import { StatusState } from '../components/StatusState'
import { featureUnavailableState } from '../utils/feature-disabled.mjs'
import { CONSOLE_PATHS } from '../console-routes.mjs'
import { useIsMobile } from '../hooks/useIsMobile'
import {
  actorLabel,
  collaborationEventSummary,
  engagementParticipants,
  engagementEventKind,
  engagementTotals,
  engagementStopReasonText,
  maskPlatformIds,
  hasRunningEngagement,
  listOf,
  normalizeEngagementSummary,
  venueChannelLabel,
  type EngagementStatus,
  type NormalizedEngagementSummary,
} from './engagements-model.mjs'

const ENGAGEMENT_LIMIT = 50
type DetailView = 'timeline' | 'board' | 'raw'

/**
 * Completed is the steady state: plain muted text, no badge. A failure is the loudest status on
 * the page; running and cancelled are neutral badges (console#125).
 */
function StatusMark({ status, label }: { status: EngagementStatus; label: string }) {
  if (status === 'completed') return <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
  return <Badge variant={status === 'failed' ? 'destructive' : 'secondary'}>{label}</Badge>
}

function WorkroomBoardPage({ embedded = false }: { embedded?: boolean } = {}) {
  const i18n = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  // 手机上「列表 → 详情」：明细放底部抽屉，不和列表同屏。
  const mobile = useIsMobile()
  const selectedId = searchParams.get('engagementId')?.trim() || null
  // The SDK hooks read the Host's Engagement projection (agent.engagements.* RPC, REST fallback).
  const { engagements: rawEngagements, loading, error, reload } = useEngagements(ENGAGEMENT_LIMIT)
  const engagements = useMemo(() => listOf(rawEngagements as unknown[]).map(normalizeEngagementSummary), [rawEngagements])
  const { detail, loading: detailLoading, error: detailError, reload: reloadDetail } = useEngagementDetail(selectedId)
  const { venues } = useVenues()
  // `loading` also turns on for background refreshes; only the first load shows the skeleton.
  const [loaded, setLoaded] = useState(false)
  const started = useRef(false)
  useEffect(() => {
    if (loading) started.current = true
    else if (started.current) setLoaded(true)
  }, [loading])

  const live = hasRunningEngagement(engagements)
  useEffect(() => {
    if (!live) return
    return startVisiblePolling(() => {
      void reload()
      if (selectedId) void reloadDetail(selectedId)
    }, 5_000)
  }, [live, reload, reloadDetail, selectedId])

  const refresh = useCallback(() => {
    void reload()
    if (selectedId) void reloadDetail(selectedId)
  }, [reload, reloadDetail, selectedId])
  // Without an Agent the Host answers 503 「Agent Runtime 尚未就绪」: the feature is off, not a failed read (zhinjs/zhin#1250).
  const agentOff = error ? featureUnavailableState(error, i18n.locale) : null
  const totals = useMemo(() => engagementTotals(engagements), [engagements])
  const statusLabel = (status: EngagementStatus) =>
    status === 'running' ? i18n.t("进行中") : status === 'completed' ? i18n.t("已完成") : status === 'cancelled' ? i18n.t("已取消") : i18n.t("失败")

  const headerActions = (
    <div className="flex items-center gap-2">
      <Button asChild variant="secondary" size="sm"><Link to="/features/ai/workrooms/catalog"><Settings2 />{i18n.t("配置 Workrooms")}</Link></Button>
      <Button variant="secondary" size="sm" disabled={loading} onClick={refresh}><RefreshCw className={loading ? 'animate-spin' : ''} />{i18n.t("刷新")}</Button>
    </div>
  )

  const content = (
    <>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{i18n.t("多 Agent 协作的参与方、预算、黑板与事件（只读）。")}</p>
          {headerActions}
        </div>
      ) : (
        <PageHeader
          title={i18n.t("Workroom 协作记录")}
          description={i18n.t("多 Agent 协作的参与方、预算、黑板与事件（只读）。")}
          actions={headerActions}
        />
      )}

      {venues.length ? (
        <section className="console-dashboard-panel p-4 sm:p-5" aria-labelledby="workroom-venues-title">
          <div className="console-panel-heading mb-3">
            <div>
              <h2 id="workroom-venues-title">{i18n.t("协作场所 · {0}", [venues.length])}</h2>
              <p>{i18n.t("配置中声明的 Venue，以及各自绑定的会话。")}</p>
            </div>
          </div>
          <ul className="flex flex-wrap gap-2">
            {venues.map((venue) => (
              <li key={venue.key} className="rounded-lg bg-sunken px-3 py-2 text-xs">
                <code className="font-medium">{venue.key}</code>
                <span className="ml-2 text-muted-foreground">{venueChannelLabel(venue)}</span>
                <Badge variant="outline" className="ml-2">{venue.floor === 'moderated' ? i18n.t("主持发言") : i18n.t("自由发言")}</Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {loaded && !error ? (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={i18n.t("Workroom 摘要")}>
          <Metric icon={Workflow} label={i18n.t("协作")} value={i18n.number(engagements.length)} detail={i18n.t("{0} 个仍在进行", [totals.running])} />
          <Metric icon={AlertTriangle} label={i18n.t("失败")} value={i18n.number(totals.failed)} detail={i18n.t("打开记录查看终止原因")} tone={totals.failed ? 'danger' : undefined} />
          <Metric icon={MessagesSquare} label={i18n.t("轮次")} value={totals.turns === null ? '—' : i18n.number(totals.turns)} detail={i18n.t("所有协作的 Agent 轮次")} />
          <Metric icon={Coins} label="Tokens" value={totals.tokens === null ? '—' : i18n.number(totals.tokens)} detail={i18n.t("所有协作的 Token 消耗")} />
        </section>
      ) : null}

      {!loaded ? (
        <StatusState kind="loading" onRetry={refresh} placeholder={<div className="grid gap-4 xl:grid-cols-[minmax(18rem,0.7fr)_minmax(0,1.3fr)]">
          <Skeleton className="h-[34rem] rounded-xl" />
          <Skeleton className="h-[34rem] rounded-xl" />
        </div>} />
      ) : agentOff ? (
        <StatusState kind="empty" title={i18n.t("Workroom 未启用")} description={agentOff.description}
          actions={<Button asChild variant="secondary" size="sm"><Link to={CONSOLE_PATHS.ai}>{i18n.t("打开 AI 与模型")}</Link></Button>} />
      ) : error ? (
        <StatusState error={error} permissions={['agent.view']} onRetry={refresh} />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(19rem,0.72fr)_minmax(0,1.28fr)]">
          <section className="console-dashboard-panel overflow-hidden" aria-labelledby="workroom-engagements-title">
            <div className="console-panel-heading px-4 pt-4 sm:px-5 sm:pt-5">
              <div>
                <h2 id="workroom-engagements-title">{i18n.t("最近的协作")}</h2>
                <p>{i18n.t("选择一条记录，查看协作链路、共享黑板与事件。")}</p>
              </div>
              {live ? <Badge variant="secondary"><Activity className="mr-1 h-3 w-3" />Live</Badge> : null}
            </div>
            <div className="space-y-2 p-3 sm:p-4">
              {engagements.map((item) => (
                <ListItemButton
                  key={item.engagementId}
                  type="button"
                  aria-current={item.engagementId === selectedId ? 'true' : undefined}
                  className={cn(
                    'w-full rounded-lg border border-transparent bg-sunken p-3 text-left transition-colors hover:bg-muted/45',
                    item.engagementId === selectedId && 'border-[hsl(var(--console-primary-line)/0.55)] bg-[hsl(var(--console-primary-soft))] text-[hsl(var(--console-brand-text))] hover:bg-[hsl(var(--console-primary-soft))]',
                  )}
                  onClick={() => setSearchParams({ engagementId: item.engagementId })}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 truncate text-sm font-semibold">{item.engagementId}</p>
                    <StatusMark status={item.status} label={statusLabel(item.status)} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {i18n.date(item.startedAt, { dateStyle: 'short', timeStyle: 'short' })}
                    {item.venue ? ` · ${item.venue}` : ''}
                  </p>
                  {item.hops !== undefined || item.turns !== undefined || item.tokensUsed !== undefined ? <p className="mt-1 text-xs text-muted-foreground">
                    {i18n.t("{0} 次跳转 · {1} 轮 · {2} Tokens", [item.hops ?? '—', item.turns ?? '—', item.tokensUsed === undefined ? '—' : i18n.number(item.tokensUsed)])}
                  </p> : null}
                  {engagementParticipants(item).length ? (
                    <p className="mt-1 truncate font-mono text-xs text-muted-foreground">{engagementParticipants(item).join(', ')}</p>
                  ) : null}
                </ListItemButton>
              ))}
              {engagements.length === 0 ? (
                <StatusState kind="empty" compact title={i18n.t("还没有协作记录")} description={i18n.t("Agent 之间发生协作后，记录会出现在这里。")}
                  actions={<Button asChild size="sm" variant="secondary"><Link to="/features/ai/workrooms/catalog">{i18n.t("配置 Workroom")}</Link></Button>} />
              ) : null}
            </div>
          </section>

          {mobile ? null : <section className="console-dashboard-panel min-h-[34rem]" aria-labelledby="workroom-detail-title">
            {detailError ? (
              <div className="p-5"><StatusState error={detailError} onRetry={() => void reloadDetail(selectedId)} /></div>
            ) : detail && detail.summary.engagementId === selectedId ? (
              <EngagementDetail detail={detail} statusLabel={statusLabel} />
            ) : detailLoading ? (
              <StatusState kind="loading" className="m-5" placeholder={<div className="space-y-3 p-5">
                <Skeleton className="h-20 rounded-lg" />
                <Skeleton className="h-28 rounded-lg" />
                <Skeleton className="h-28 rounded-lg" />
              </div>} />
            ) : (
              <div className="flex min-h-[34rem] items-center justify-center p-6">
                <EmptyState illustration="record" title={i18n.t("选择一条协作记录")} description={i18n.t("右侧将展示协作链路、预算消耗与共享黑板。")} />
              </div>
            )}
          </section>}
        </div>
      )}
      {mobile ? (
        <Sheet open={Boolean(selectedId)} onOpenChange={(open) => { if (!open) setSearchParams({}, { replace: true }) }}>
          <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>{i18n.t("协作详情")}</SheetTitle>
              <SheetDescription>{selectedId ?? ''}</SheetDescription>
            </SheetHeader>
            {detailError ? (
              <div className="p-4"><StatusState error={detailError} onRetry={() => void reloadDetail(selectedId)} /></div>
            ) : detail && detail.summary.engagementId === selectedId ? (
              <EngagementDetail detail={detail} statusLabel={statusLabel} />
            ) : <div className="space-y-3 p-4"><Skeleton className="h-20 rounded-lg" /><Skeleton className="h-28 rounded-lg" /></div>}
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  )

  return embedded ? (
    <div className="min-w-0 w-full space-y-5">{content}</div>
  ) : (
    <PageShell>{content}</PageShell>
  )
}

export default function WorkroomsPage({ embedded = false }: { embedded?: boolean } = {}) {
  return <WorkroomBoardPage embedded={embedded} />
}

function EngagementDetail({ detail, statusLabel }: {
  detail: ConsoleEngagementDetail
  statusLabel: (status: EngagementStatus) => string
}) {
  const i18n = useI18n()
  const [view, setView] = useState<DetailView>('timeline')
  const summary: NormalizedEngagementSummary = normalizeEngagementSummary(detail.summary)
  // The protocol marks these required, but a Host that leaves one out must not take the page down.
  const board = listOf(detail.board)
  const events = listOf(detail.events)
  const views: { key: DetailView; label: string }[] = [
    { key: 'timeline', label: i18n.t("协作链路") },
    { key: 'board', label: i18n.t("共享黑板 · {0}", [board.length]) },
    { key: 'raw', label: i18n.t("原始事件 · {0}", [events.length]) },
  ]
  return (
    <div className="space-y-4 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="workroom-detail-title" className="text-lg font-semibold">{i18n.t("协作详情")}</h2>
          <p className="mt-1 break-all text-xs text-muted-foreground"><code>{summary.engagementId}</code></p>
          <p className="mt-1 text-sm text-muted-foreground">
            {summary.venue ? i18n.t("场所：{0}", [summary.venue]) : i18n.t("临时协作（未绑定场所）")}
            {' · '}{i18n.t("参与方：{0}", [engagementParticipants(summary).join(', ') || '—'])}
            {summary.stopReason || summary.stopReasonCode ? (
              <span title={summary.stopReason}>
                {' · '}{i18n.t("终止原因：{0}", [engagementStopReasonText(summary.stopReasonCode, (message) => i18n.t(message)) ?? summary.stopReason ?? summary.stopReasonCode])}
              </span>
            ) : null}
          </p>
        </div>
        <StatusMark status={summary.status} label={statusLabel(summary.status)} />
      </header>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border text-sm sm:grid-cols-4">
        {([
          [i18n.t("跳转"), summary.hops === undefined ? '—' : i18n.number(summary.hops)],
          [i18n.t("轮次"), summary.turns === undefined ? '—' : i18n.number(summary.turns)],
          ['Tokens', summary.tokensUsed === undefined ? '—' : i18n.number(summary.tokensUsed)],
          [i18n.t("耗时"), summary.wallClockMs === undefined ? '—' : i18n.t("{0} 毫秒", [i18n.number(summary.wallClockMs)])],
        ] as const).map(([label, value]) => (
          <div key={label} className="bg-background p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex gap-1 rounded-lg bg-muted/35 p-1" role="tablist" aria-label={i18n.t("协作详情视图")}>
        {views.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={view === item.key}
            className={cn(
              'flex-1 rounded-md px-2 py-2 text-xs font-medium',
              view === item.key ? 'bg-background shadow-console-xs' : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setView(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {view === 'timeline' ? (
        events.length ? (
          <ol className="space-y-2 font-mono text-xs">
            {events.map((event, index) => (
              <li key={index} className="break-all rounded-lg border p-3">
                <span className="font-semibold text-foreground">{engagementEventKind(event)}</span>
                <span className="ml-2 text-muted-foreground">{maskPlatformIds(collaborationEventSummary(event))}</span>
              </li>
            ))}
          </ol>
        ) : <EmptyState compact title={i18n.t("尚无事件")} />
      ) : null}

      {view === 'board' ? (
        board.length ? (
          <ul className="space-y-2 text-sm">
            {board.map((entry) => (
              <li key={entry.key} className="space-y-1 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs font-semibold">{entry.key}</code>
                  <span className="text-xs text-muted-foreground">v{entry.version} · {actorLabel(entry.updatedBy)}</span>
                </div>
                <pre className="overflow-auto rounded bg-muted/35 p-2 font-mono text-xs">
                  {typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value, null, 2)}
                </pre>
              </li>
            ))}
          </ul>
        ) : <EmptyState compact title={i18n.t("黑板上还没有内容")} />
      ) : null}

      {view === 'raw' ? (
        <pre className="max-h-96 overflow-auto rounded-lg border bg-muted/25 p-3 font-mono text-xs">{JSON.stringify(events, null, 2)}</pre>
      ) : null}
    </div>
  )
}

function Metric(props: {
  icon: typeof Workflow
  label: string
  value: string
  detail: string
  /** Only a problem gets a color; zero failures stay plain. */
  tone?: 'danger'
}) {
  const Icon = props.icon
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="h-4 w-4" />{props.label}</div>
        <strong className={cn('mt-2 block text-2xl', props.tone === 'danger' && 'text-destructive')}>{props.value}</strong>
        <p className="mt-1 text-xs text-muted-foreground">{props.detail}</p>
      </CardContent>
    </Card>
  )
}
