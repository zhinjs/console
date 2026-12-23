import { useI18n } from '../i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Download, RefreshCw } from 'lucide-react'
import { pluginRpc } from '../utils/plugin-rpc'
import { requestConsole } from '../utils/console-rpc'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { useConsoleAccess } from '../hooks/use-console-access'
import { useConsoleSession } from '../hooks/use-console-session'
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ErrorAlert, Input, PageHeader, PageShell, SelectField, Skeleton, Tooltip, TooltipContent, TooltipTrigger } from '@zhin.js/ui'
import { StatusState } from '../components/StatusState'
import { ScopeFilterBar, useScopeFilter } from './insights/ScopeFilterBar'
import { useAmbientGroupCatalog } from './AmbientGroupPicker'
import { groupNamesFromCatalog } from './ambient-group-picker-model.mjs'
import { conversationsRequest, readConversationPage } from './features/feature-model.mjs'
import { replayScopeApproximate, replayScopeFilter } from './insights/scope-filter.mjs'
import {
  EXPORT_WINDOWS,
  REPLAY_EXPORT_METHOD,
  ambientJudgeFacts,
  REPLAY_KINDS,
  REPLAY_LIST_METHOD,
  REPLAY_OUTCOMES,
  REPLAY_PAGE_SIZE,
  REPLAY_PERMISSION,
  REPLAY_TURN_METHOD,
  buildReplayFilter,
  collectReplayExport,
  describeReplayRow,
  foldReplayRows,
  exportFileName,
  exportWindow,
  isPermissionDenied,
  kindLabel,
  outcomeLabel,
  conversationNamesByPlatform,
  replayUnnamedPlatforms,
  validateReplayList,
  validateReplayTurn,
  type ReplayFilterInput,
  type ReplayRow,
  type ReplayTurn,
} from './bot-replay-model.mjs'

function formatTime(timestamp: number, locale: 'zh-CN' | 'en'): string {
  return new Date(timestamp).toLocaleString(locale)
}

/** Replying is the normal outcome (neutral); a refusal is a warning, an error the loudest (console#125). */
function outcomeVariant(code: string): 'outline' | 'secondary' | 'warning' | 'destructive' {
  if (code === 'allow') return 'outline'
  if (code === 'error') return 'destructive'
  if (code === 'deny') return 'warning'
  return 'secondary'
}

type ListState = { rows: ReplayRow[]; nextBefore: number | null; persistent: boolean }

/** 「机器人状态 → 决策回放」：机器人每次回 / 不回的原因（ADR 0036 切片 C）。只读，需要 decisions:read。 */
export default function BotReplayPage({ embedded = false }: { embedded?: boolean } = {}) {
  const i18n = useI18n()
  // 范围参数（adapter / endpoint / conversation）预填平台与会话；页内筛选仍可改。
  const scopeFilter = useScopeFilter()
  const scoped = replayScopeFilter(scopeFilter.scope)
  const [draft, setDraft] = useState<ReplayFilterInput>(() => scoped)
  const [filter, setFilter] = useState<Record<string, string>>(() => buildReplayFilter(scoped))
  const appliedScope = useRef(scopeFilter.identity)
  useEffect(() => {
    if (appliedScope.current === scopeFilter.identity) return
    appliedScope.current = scopeFilter.identity
    const next = replayScopeFilter(scopeFilter.scope)
    setDraft(next)
    setFilter(buildReplayFilter(next))
  }, [scopeFilter.identity]) // eslint-disable-line react-hooks/exhaustive-deps
  const [list, setList] = useState<ListState | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)
  const [turn, setTurn] = useState<ReplayTurn | null>(null)
  const [turnError, setTurnError] = useState<string | null>(null)
  const [windowChoice, setWindowChoice] = useState(EXPORT_WINDOWS[1]!.value)
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<string | null>(null)
  // Group names from the connected accounts' group lists; a failed read just leaves the raw ids.
  const groupRead = useAmbientGroupCatalog()
  const groupCatalog = groupRead.catalog
  const groupNames = useMemo(() => groupCatalog ? groupNamesFromCatalog(groupCatalog) : new Map<string, string>(), [groupCatalog])
  // Names of the conversations the group lists did not name: one `feature.conversations` read per
  // platform of such rows, after the group lists are read. It needs `feature.view` (the page itself
  // only `decisions:read`), so it waits for the signed-in access. A failed read leaves the ids.
  // Names and reads belong to one connection: another instance / sign-in starts over.
  const cacheScope = useInboxCacheScope()
  const session = useConsoleSession()
  const access = useConsoleAccess()
  const namesAllowed = (session.me !== null || session.legacy) && hasConsolePermission('feature.view', access)
  const [namesState, setNamesState] = useState<{ scope: string | undefined; names: Map<string, Map<string, string>> }>(() => ({ scope: cacheScope, names: new Map() }))
  const conversationNames = useMemo(() => namesState.scope === cacheScope ? namesState.names : new Map<string, Map<string, string>>(), [namesState, cacheScope])
  const namesRead = useRef<{ scope: string | undefined; platforms: Set<string> }>({ scope: cacheScope, platforms: new Set() })
  const unnamedPlatforms = useMemo(() => groupRead.loading ? [] : replayUnnamedPlatforms(list?.rows, groupNames), [groupRead.loading, list, groupNames])
  useEffect(() => {
    if (namesRead.current.scope !== cacheScope) {
      namesRead.current = { scope: cacheScope, platforms: new Set() }
      setNamesState({ scope: cacheScope, names: new Map() })
    }
    if (!namesAllowed) return
    const read = namesRead.current
    for (const platform of unnamedPlatforms) {
      if (read.platforms.has(platform)) continue
      read.platforms.add(platform)
      requestConsole<unknown>(conversationsRequest({ adapter: platform, limit: 200 }))
        .then(payload => {
          const names = conversationNamesByPlatform(readConversationPage(payload).items).get(platform)
          if (names?.size) setNamesState(previous => previous.scope === read.scope ? { scope: read.scope, names: new Map(previous.names).set(platform, names) } : previous)
        })
        .catch(() => { /* names are optional: the ids stay */ })
    }
  }, [unnamedPlatforms, namesAllowed, cacheScope])

  const load = useCallback(async (nextFilter: Record<string, string>, before?: number) => {
    const data = validateReplayList(await pluginRpc<unknown>('root', REPLAY_LIST_METHOD, {
      ...nextFilter,
      limit: REPLAY_PAGE_SIZE,
      ...(before === undefined ? {} : { before }),
    }), i18n.locale)
    return data
  }, [i18n.locale])

  const refresh = useCallback(async (nextFilter: Record<string, string>) => {
    setLoading(true)
    try {
      const data = await load(nextFilter)
      setList({ rows: data.items, nextBefore: data.nextBefore, persistent: data.persistent })
      setError(null)
      setDenied(false)
    } catch (caught) {
      if (isPermissionDenied(caught)) setDenied(true)
      else setError((caught as Error).message)
    } finally {
      setLoading(false)
    }
  }, [load])

  useEffect(() => { void refresh(filter) }, [refresh, filter])

  const loadMore = async () => {
    if (!list?.nextBefore) return
    setLoadingMore(true)
    try {
      const data = await load(filter, list.nextBefore)
      setList({ rows: [...list.rows, ...data.items], nextBefore: data.nextBefore, persistent: data.persistent })
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setLoadingMore(false)
    }
  }

  const openTurn = async (turnId: string) => {
    setTurnError(null)
    try {
      setTurn(validateReplayTurn(await pluginRpc<unknown>('root', REPLAY_TURN_METHOD, { turnId }), i18n.locale))
    } catch (caught) {
      setTurn(null)
      setTurnError((caught as Error).message)
    }
  }

  const runExport = async () => {
    setExporting(true)
    setExportNote(null)
    try {
      const window = exportWindow(windowChoice)
      const result = await collectReplayExport((input) => pluginRpc<unknown>('root', REPLAY_EXPORT_METHOD, input), window, filter, i18n.locale)
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = exportFileName(window)
      anchor.click()
      URL.revokeObjectURL(url)
      setExportNote(i18n.t("已导出 {0} 条记录。", [result.count]))
    } catch (caught) {
      setExportNote((caught as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const refreshButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="console-glass-pill h-9 w-9 rounded-full p-0"
          onClick={() => void refresh(filter)}
          disabled={loading}
          aria-label={i18n.t("刷新")}
        >
          <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{i18n.t("刷新")}</TooltipContent>
    </Tooltip>
  )

  const content = (
    <>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {i18n.t("按时间倒序记录每轮回复与模型决策，点击查看详情。")}
          </p>
          {refreshButton}
        </div>
      ) : (
        <PageHeader
          title={i18n.t("决策回放")}
          description={i18n.t("按时间倒序记录每轮回复与模型决策，点击查看详情。")}
          actions={<div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="rounded-full" asChild><Link to="/agent/workbench"><ArrowLeft />{i18n.t("机器人状态")}</Link></Button>
            {refreshButton}
          </div>}
        />
      )}

    <ScopeFilterBar
      filter={scopeFilter}
      note={replayScopeApproximate(scopeFilter.scope)
        ? i18n.t("决策记录没有账号字段：账号范围只能按适配器（平台）过滤，会包含同一适配器下其他账号的记录。")
        : i18n.t("按平台（适配器）与会话（<类型>:<ID>）过滤；可在下方改动筛选条件。")}
    />

    {denied ? <StatusState kind="forbidden" permissions={[REPLAY_PERMISSION]} /> : <>
      <Card className={`console-glass-card ${embedded ? '' : 'console-sticky-filterbar '}rounded-[var(--console-card-radius)]`}>
        <CardContent className="flex flex-col gap-2.5 p-3.5 sm:p-4">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Input className="h-9 w-full sm:w-36" aria-label={i18n.t("平台")} placeholder={i18n.t("平台，如 icqq")} value={draft.platform ?? ''} onChange={event => setDraft({ ...draft, platform: event.target.value })} />
            <Input className="h-9 w-full sm:w-44" aria-label={i18n.t("会话")} placeholder={i18n.t("会话，如 group:123")} value={draft.sceneId ?? ''} onChange={event => setDraft({ ...draft, sceneId: event.target.value })} />
            <SelectField aria-label={i18n.t("类型")} className="h-9 w-full sm:w-32" value={draft.kind ?? ''} onValueChange={value => setDraft({ ...draft, kind: value })} options={[{ value: '', label: i18n.t("全部类型") }, ...REPLAY_KINDS.map(kind => ({ value: kind, label: kindLabel(kind, i18n.locale) }))]} />
            <SelectField aria-label={i18n.t("结果")} className="h-9 w-full sm:w-32" value={draft.outcome ?? ''} onValueChange={value => setDraft({ ...draft, outcome: value })} options={[{ value: '', label: i18n.t("全部结果") }, ...REPLAY_OUTCOMES.map(outcome => ({ value: outcome, label: outcomeLabel(outcome, i18n.locale) }))]} />
            <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 pt-0.5 sm:ml-auto sm:pt-0">
              <Button size="sm" className="rounded-full px-4 text-xs" onClick={() => setFilter(buildReplayFilter(draft))}>{i18n.t("筛选")}</Button>
              <div className="flex items-center gap-1.5">
                <SelectField aria-label={i18n.t("导出范围")} className="h-[var(--console-control-height-compact)] w-36 text-xs" value={windowChoice} onValueChange={setWindowChoice} options={EXPORT_WINDOWS.map(choice => ({ value: String(choice.value), label: i18n.t(choice.label) }))} />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon"
                      variant="outline"
                      className="console-glass-pill h-[var(--console-control-height-compact)] w-[var(--console-control-height-compact)] rounded-full p-0"
                      onClick={() => void runExport()}
                      disabled={exporting}
                      aria-label={exporting ? i18n.t("导出中…") : i18n.t("导出 JSON")}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{exporting ? i18n.t("导出中…") : i18n.t("导出 JSON")}</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>
          {exportNote ? <p className="text-xs text-muted-foreground">{exportNote}</p> : null}
        </CardContent>
      </Card>

      {turn || turnError ? <Card>
        <CardHeader>
          <CardTitle className="text-base">{i18n.t("回合时间线")}{turn ? <span className="ml-2 break-all font-mono text-xs font-normal text-muted-foreground">{turn.turnId}</span> : null}</CardTitle>
          {turn ? <CardDescription>{i18n.t("{0} 条记录，从 {1} 到 {2}", [turn.events.length, formatTime(turn.startedAt, i18n.locale), formatTime(turn.endedAt, i18n.locale)])}{turn.truncated ? i18n.t("（太长，只显示前一部分）") : ''}</CardDescription> : null}
        </CardHeader>
        <CardContent>
          {turnError ? <ErrorAlert error={turnError} /> : null}
          {turn ? <ol className="space-y-2 border-l pl-4 text-sm">
            {foldReplayRows(turn.events).map(({ row, folded }) => {
              const view = describeReplayRow(row, i18n.locale)
              return <li key={view.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">{formatTime(view.at, i18n.locale)}</span>
                  <span className="font-medium">{view.kind}</span>
                  <Badge variant={outcomeVariant(view.outcomeCode)}>{view.outcome}</Badge>
                  <span>{view.reason}</span>
                  <FoldedRows rows={folded} />
                </div>
                <div className="font-mono text-xs text-muted-foreground">{view.code}{view.detail ? ` · ${view.detail}` : ''}</div>
                <JudgeFacts row={row} />
                {folded.map(child => <div key={child.id} className="font-mono text-xs text-muted-foreground">{describeReplayRow(child, i18n.locale).code}</div>)}
              </li>
            })}
          </ol> : null}
          <Button className="mt-3" variant="ghost" size="sm" onClick={() => { setTurn(null); setTurnError(null) }}>{i18n.t("收起")}</Button>
        </CardContent>
      </Card> : null}

      {loading && !list ? <StatusState kind="loading" onRetry={() => void refresh(filter)} placeholder={<Skeleton className="h-64 w-full" />} />
        : error && !list ? <StatusState error={error} onRetry={() => void refresh(filter)} />
          : list ? <Card>
            <CardHeader>
              <CardTitle className="text-base">{i18n.t("最近的决策")}</CardTitle>
              <CardDescription>{list.persistent ? i18n.t("默认保留 14 天（ai.audit.retentionDays 可改）。") : i18n.t("没有接数据库，只能看到进程内最近 200 条，重启后清空。")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {error ? <p className="text-xs text-destructive">{error}</p> : null}
              {list.rows.length ? <ul className="divide-y text-sm">
                {foldReplayRows(list.rows).map(({ row, folded }) => {
                  const view = describeReplayRow(row, i18n.locale, groupNames, conversationNames)
                  return <li key={view.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <span className="text-xs text-muted-foreground">{formatTime(view.at, i18n.locale)}</span>
                    <span className="break-all text-xs" title={view.where === view.whereCode ? undefined : view.whereCode}>{view.where}</span>
                    <span className="font-medium">{view.kind}</span>
                    <Badge variant={outcomeVariant(view.outcomeCode)}>{view.outcome}</Badge>
                    <span className="text-muted-foreground" title={view.code}>{view.reason}</span>
                    <FoldedRows rows={folded} />
                    <JudgeFacts row={row} inline />
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void openTurn(view.turnId)}>{i18n.t("看这个回合")}</Button>
                  </li>
                })}
              </ul> : <StatusState kind="empty" compact title={i18n.t("还没有决策记录。")} description={Object.keys(filter).length ? i18n.t("当前筛选条件下没有记录，换一个条件或清除范围试试。") : i18n.t("机器人每次判断回不回、调不调模型都会记在这里。")}
                actions={Object.keys(filter).length ? <Button size="sm" variant="secondary" onClick={() => setFilter({})}>{i18n.t("清除筛选")}</Button> : undefined} />}
              {list.nextBefore !== null ? <Button variant="secondary" size="sm" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? i18n.t("加载中…") : i18n.t("加载更多")}</Button> : null}
            </CardContent>
          </Card> : null}
    </>}
    </>
  )

  return embedded ? (
    <div className="min-w-0 w-full space-y-5">{content}</div>
  ) : (
    <PageShell className="mx-auto w-full max-w-[1260px]">{content}</PageShell>
  )
}

/** The judge of an `ambient_decision` row (ADR 0066): model, fallback, tokens, error, compared verdict. */
function JudgeFacts({ row, inline = false }: { row: ReplayRow; inline?: boolean }) {
  const i18n = useI18n()
  const facts = ambientJudgeFacts(row, i18n.locale)
  if (!facts.length) return null
  return <span className={inline ? 'basis-full text-xs text-muted-foreground' : 'block text-xs text-muted-foreground'} data-judge-facts="">{facts.join(' · ')}</span>
}

/** Rows folded into their parent decision (#1250 `payload.parent`): what followed, e.g. 「没有调用模型」. */
function FoldedRows({ rows }: { rows: readonly ReplayRow[] }) {
  const i18n = useI18n()
  if (!rows.length) return null
  return <span className="text-xs text-muted-foreground" title={rows.map(row => describeReplayRow(row, i18n.locale).code).join('\n')}>
    {i18n.t('随后：{0}', [rows.map(row => describeReplayRow(row, i18n.locale).kind).join(i18n.t('、'))])}
  </span>
}
