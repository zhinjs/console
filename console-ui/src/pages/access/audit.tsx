import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Eye, RefreshCw, Search, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, Card, DateTimeField, InlineCode, Input, JsonBlock, PageHeader, PageShell, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@zhin.js/ui'
import { SlideOverDrawer } from '../../components/SlideOverDrawer'
import { StatusState } from '../../components/StatusState'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import {
  IAM_RPC, KNOWN_AUDIT_ACTIONS, actorLabel, auditActionLabel, auditQuery, outcomeVariant, readAuditPage, type AuditFilter, type IamAuditEntry,
} from './access-model.mjs'
import { iamErrorKind, type IamErrorKind } from './iam-request.mjs'
import { FormField, IamLoadError } from './access-components'
import { iamRead, useIamUsers } from './use-iam'
import { auditEntriesForTarget } from '../scope/records-model.mjs'

const NO_ENTRIES: IamAuditEntry[] = []
const EMPTY_FILTER = { actor: '', action: '', since: '', until: '' }

export default function AccessAuditPage() {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const id = useId()
  const users = useIamUsers()
  const usersById = useMemo(() => new Map(users.data.map(user => [user.id, user])), [users.data])
  const [draft, setDraft] = useState(EMPTY_FILTER)
  const [filter, setFilter] = useState<AuditFilter>(EMPTY_FILTER)
  // What was read, and for which filter: rows of the previous filter are never shown under a new one.
  const filterKey = JSON.stringify(filter)
  const [read, setRead] = useState<{ key: string; entries: IamAuditEntry[]; next: number | null } | null>(null)
  const loaded = read?.key === filterKey
  const entries = loaded ? read.entries : NO_ENTRIES
  const next = loaded ? read.next : null
  const [selectedEntry, setSelectedEntry] = useState<IamAuditEntry | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ message: string; kind: IamErrorKind; failure: unknown } | null>(null)
  const sequence = useRef(0)
  // `?target=adapter:<alias>` / `endpoint:<alias>/<id>` from an object page's 记录 tab. The Host
  // cannot filter by target, so the loaded pages are filtered here (and say so).
  const [searchParams, setSearchParams] = useSearchParams()
  const target = searchParams.get('target')?.trim() ?? ''
  const shown = useMemo(() => auditEntriesForTarget(entries, target), [entries, target])
  const clearTarget = () => setSearchParams(previous => { const next = new URLSearchParams(previous); next.delete('target'); return next }, { replace: true })

  const load = useCallback((before?: number) => {
    const request = ++sequence.current
    setLoading(true)
    iamRead(IAM_RPC.AUDIT_LIST, auditQuery(filter, before), i18n.t).then(reply => {
      if (request !== sequence.current) return
      const page = readAuditPage(reply)
      setRead(previous => ({ key: filterKey, next: page.next, entries: before === undefined || previous?.key !== filterKey ? page.entries : [...previous.entries, ...page.entries] }))
      setError(null)
      setLoading(false)
    }, (caught: unknown) => {
      if (request !== sequence.current) return
      setError({ message: caught instanceof Error ? caught.message : String(caught), kind: iamErrorKind(caught), failure: caught })
      setLoading(false)
    })
  }, [filter, filterKey, i18n])

  useEffect(() => {
    load()
    return () => { sequence.current += 1 }
  }, [load])

  const actions = useMemo(() => [...new Set([...KNOWN_AUDIT_ACTIONS, ...entries.map(entry => entry.action)])].sort(), [entries])
  const hasFilter = Object.values(filter).some(Boolean)

  return (
    <PageShell>
      <PageHeader
        title={i18n.t("审计日志")}
        description={i18n.t("记录登录、权限变更与写操作（不记参数值，保留 180 天）。")}
        actions={<Button variant="secondary" size="sm" onClick={() => load()} disabled={loading}><RefreshCw className={loading ? 'animate-spin' : ''} />{i18n.t("刷新")}</Button>}
      />
      <Card className="console-sticky-filterbar p-4">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]" onSubmit={event => { event.preventDefault(); setFilter({ ...draft }) }}>
          <FormField htmlFor={`${id}-actor`} label={i18n.t("主体")}>
            <Input id={`${id}-actor`} value={draft.actor} list={`${id}-actors`} autoComplete="off" spellCheck={false} placeholder={developerMode ? 'user:…' : i18n.t("选择或输入主体")}
              onChange={event => setDraft(previous => ({ ...previous, actor: event.target.value }))} />
            <datalist id={`${id}-actors`}>
              <option value="bootstrap">{i18n.t("初始化令牌")}</option>
              {users.data.map(user => <option key={user.id} value={`user:${user.id}`}>{user.username}</option>)}
            </datalist>
          </FormField>
          <FormField htmlFor={`${id}-action`} label={i18n.t("动作")}>
            <Input id={`${id}-action`} value={draft.action} list={`${id}-actions`} autoComplete="off" spellCheck={false} placeholder={developerMode ? 'auth.login' : i18n.t("选择或输入动作")}
              onChange={event => setDraft(previous => ({ ...previous, action: event.target.value }))} />
            <datalist id={`${id}-actions`}>
              {actions.map(action => (
                <option key={action} value={action}>{auditActionLabel(action, i18n.t) ?? action}</option>
              ))}
            </datalist>
          </FormField>
          <FormField htmlFor={`${id}-since`} label={i18n.t("开始时间")}>
            <DateTimeField id={`${id}-since`} value={draft.since} max={draft.until || undefined} onValueChange={since => setDraft(previous => ({ ...previous, since }))} />
          </FormField>
          <FormField htmlFor={`${id}-until`} label={i18n.t("结束时间")}>
            <DateTimeField id={`${id}-until`} value={draft.until} min={draft.since || undefined} onValueChange={until => setDraft(previous => ({ ...previous, until }))} />
          </FormField>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm" variant="primary"><Search />{i18n.t("筛选")}</Button>
            {hasFilter ? <Button type="button" variant="ghost" size="sm" onClick={() => { setDraft(EMPTY_FILTER); setFilter(EMPTY_FILTER) }}><X />{i18n.t("清除")}</Button> : null}
          </div>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">
          {developerMode
            ? i18n.t("主体与动作按完整值匹配，例如 user:<ID>、api-token:<ID>、auth.login、rpc:iam.users.create。")
            : i18n.t("可从下拉建议中选择主体或动作，按时间范围筛选记录。")}
        </p>
        {target ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-sm" role="status">
            <span>{i18n.t("只显示目标为")} <InlineCode>{target}</InlineCode> {i18n.t("的记录（在已读取的 {0} 条中筛选）。", [entries.length])}</span>
            <Button type="button" variant="ghost" size="sm" onClick={clearTarget}><X />{i18n.t("显示全部目标")}</Button>
          </div>
        ) : null}
      </Card>
      {error ? <IamLoadError error={error.message} kind={error.kind} failure={error.failure} onRetry={() => load()} /> : null}
      <Card className="overflow-hidden p-0">
        {loading && !loaded ? (
          <StatusState kind="loading" className="m-4" placeholder={<div className="space-y-2 p-4">{[0, 1, 2].map(index => <Skeleton key={index} className="h-9" />)}</div>} />
        ) : !shown.length ? (
          error && !loaded ? null : <StatusState kind="empty" illustration="logs" title={hasFilter || target ? i18n.t("没有符合条件的记录") : i18n.t("还没有审计记录")}
            description={target && entries.length ? i18n.t("已读取的记录里没有这个目标，可以加载更早的记录继续查找。")
              : hasFilter ? i18n.t("没有找到匹配的记录。换一个条件，或清除筛选。") : i18n.t("登录、访问控制变更和写操作发生后会记录在这里。")}
            actions={hasFilter || target ? <>
              {hasFilter ? <Button size="sm" variant="secondary" onClick={() => { setDraft(EMPTY_FILTER); setFilter(EMPTY_FILTER) }}><X />{i18n.t("清除筛选")}</Button> : null}
              {target ? <Button size="sm" variant="secondary" onClick={clearTarget}><X />{i18n.t("显示全部目标")}</Button> : null}
            </> : undefined} />
        ) : (
          <Table aria-label={i18n.t("审计日志")}>
            <TableHeader>
              <TableRow>
                <TableHead>{i18n.t("时间")}</TableHead>
                <TableHead className="hidden md:table-cell">{i18n.t("主体")}</TableHead>
                <TableHead>{i18n.t("动作")}</TableHead>
                <TableHead className="hidden lg:table-cell">{i18n.t("目标")}</TableHead>
                <TableHead>{i18n.t("结果")}</TableHead>
                <TableHead className="hidden lg:table-cell">IP</TableHead>
                <TableHead className="text-right">{i18n.t("详情")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map(entry => {
                const readableAction = auditActionLabel(entry.action, i18n.t)
                return (
                  <TableRow key={entry.id}>
                    <TableCell className="text-muted-foreground">
                      <span className="md:whitespace-nowrap">{i18n.date(entry.at, { dateStyle: 'medium', timeStyle: 'medium' })}</span>
                      <span className="mt-1 block text-xs text-foreground md:hidden" title={entry.actor}>{actorLabel(entry.actor, usersById, i18n.t)}</span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell"><span title={entry.actor}>{actorLabel(entry.actor, usersById, i18n.t)}</span></TableCell>
                    <TableCell className="min-w-[8rem]">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium">{readableAction ?? entry.action}</span>
                        {developerMode ? <span className="text-xs"><InlineCode>{entry.action}</InlineCode></span> : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[16rem] truncate lg:table-cell" title={entry.target ?? undefined}>{entry.target ? <InlineCode>{entry.target}</InlineCode> : '—'}</TableCell>
                    <TableCell>{(variant => variant
                      ? <Badge variant={variant} size="sm">{outcomeText(entry.outcome, i18n.t)}</Badge>
                      : <span className="text-muted-foreground">{outcomeText(entry.outcome, i18n.t)}</span>)(outcomeVariant(entry.outcome))}</TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">{entry.ip ? <InlineCode>{entry.ip}</InlineCode> : '—'}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedEntry(entry)}
                        aria-label={i18n.t("查看审计详情：{0}", [readableAction ?? entry.action])}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{i18n.t("查看")}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      {next !== null ? (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" onClick={() => load(next)} disabled={loading}>{loading ? i18n.t("处理中...") : i18n.t("加载更早的记录")}</Button>
        </div>
      ) : null}

      <SlideOverDrawer
        open={selectedEntry !== null}
        onOpenChange={(open: boolean) => { if (!open) setSelectedEntry(null) }}
        title={selectedEntry ? (auditActionLabel(selectedEntry.action, i18n.t) ?? selectedEntry.action) : ''}
        description={selectedEntry ? i18n.date(selectedEntry.at, { dateStyle: 'medium', timeStyle: 'medium' }) : undefined}
        widthClassName="max-w-lg"
      >
        {selectedEntry ? (
          <div className="space-y-4">
            <section className="rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-4">
              <dl className="console-object-facts">
                <div><dt>{i18n.t("主体")}</dt><dd>{actorLabel(selectedEntry.actor, usersById, i18n.t)}</dd></div>
                <div><dt>{i18n.t("结果")}</dt><dd>{outcomeText(selectedEntry.outcome, i18n.t)}</dd></div>
                <div><dt>{i18n.t("动作代码")}</dt><dd><InlineCode>{selectedEntry.action}</InlineCode></dd></div>
                <div><dt>{i18n.t("目标")}</dt><dd>{selectedEntry.target ? <InlineCode>{selectedEntry.target}</InlineCode> : '—'}</dd></div>
                <div><dt>IP</dt><dd>{selectedEntry.ip ? <InlineCode>{selectedEntry.ip}</InlineCode> : '—'}</dd></div>
              </dl>
            </section>
            <section className="space-y-2">
              <h3 className="text-xs font-medium text-muted-foreground">{i18n.t("附加详情")}</h3>
              {selectedEntry.detail === null ? (
                <p className="rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-3.5 text-sm text-muted-foreground">
                  {i18n.t("此操作没有附加详情数据。")}
                </p>
              ) : (
                <JsonBlock value={selectedEntry.detail} />
              )}
            </section>
          </div>
        ) : null}
      </SlideOverDrawer>
    </PageShell>
  )
}

function outcomeText(outcome: string, t: (message: string) => string): string {
  if (outcome === 'ok') return t('成功')
  if (outcome === 'denied') return t('已拒绝')
  if (outcome === 'error') return t('出错')
  return outcome
}
