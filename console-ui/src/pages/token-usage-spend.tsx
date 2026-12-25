import { useEffect, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import {
  Alert, AlertDescription, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, InlineCode, KeyValueList, ListItemButton,
  ProgressMeter, SelectField, Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useContainerAtLeast,
} from '@zhin.js/ui'
import { StatusState } from '../components/StatusState'
import { statusFromError } from '../components/status-state-model.mjs'
import { useI18n } from '../i18n'
import { pluginRpc } from '../utils/plugin-rpc'
import { copyText } from './clipboard-copy.mjs'
import { formatPercent, formatTokens } from './token-usage-model.mjs'
import {
  SPEND_METHOD, SPEND_RANGES, formatMoney, spendCsv, spendLimitUse, spendRangeInput, spendRows, validateSpendReport,
  type SpendReport, type SpendRow, type SpendUse,
} from './token-usage-spend-model.mjs'

/** Customers listed before 「显示全部」; the Host sorts them by spend. */
const SPEND_ROWS = 8

const DOCS = { 'zh-CN': 'https://zhin.js.org/ai/agent#ai-budget', en: 'https://zhin.js.org/en/ai/agent#ai-budget' } as const

/**
 * 「客户花费」：每个客户在所选日期内花了多少、本周期离上限还有多远（zhinjs/zhin#1723）。
 * 有自己的日期范围：账本按 `ai.budget` 的时区逐日记录，和页面上按小时的 Token 统计不是一回事。
 * 实例没有配置 `ai.budget` 时只留一行说明；旧实例没有这个接口、或没有权限时整块不显示。
 */
export function CustomerSpend({ refresh = 0 }: { refresh?: number }) {
  const { t, locale } = useI18n()
  const [range, setRange] = useState('period')
  const [today, setToday] = useState('')
  const [report, setReport] = useState<SpendReport | { enabled: false } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  // `today` comes with every answer: when the instance has moved on to a new day, the day ranges ask again.
  const input = JSON.stringify(spendRangeInput(range, today))
  useEffect(() => {
    let alive = true
    setLoading(true)
    void pluginRpc<unknown>('root', SPEND_METHOD, JSON.parse(input) as { from?: string; to?: string }).then((data) => {
      if (!alive) return
      const next = validateSpendReport(data, locale)
      setReport(next)
      if (next.enabled) setToday(next.currentPeriod.to)
      setError(null)
    }).catch((caught: Error & { status?: number }) => {
      if (!alive) return
      const status = caught.status ?? 0
      // 旧实例不认识这个接口（400 / 404）、没有权限、AI 未启用（503）：首次加载时都不是要用户处理的错误。
      setError(!today && [400, 401, 403, 404, 501, 503].includes(status) ? null : caught)
    }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [input, refresh, attempt, locale]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!report) return error ? <SpendError error={error} onRetry={() => setAttempt(value => value + 1)} /> : null
  if (!report.enabled) return (
    <p className="text-xs text-muted-foreground" data-spend-disabled="">
      {t("想知道每个客户花了多少、到上限就停？在配置里加上 ai.budget。")}{' '}
      <a className="text-primary underline-offset-2 hover:underline" href={DOCS[locale]} target="_blank" rel="noreferrer">{t("查看配置方法")}</a>
    </p>
  )
  return <SpendCard report={report} range={range} onRange={setRange} loading={loading} error={error} onRetry={() => setAttempt(value => value + 1)} />
}

/** The reason by kind; the Host's own text stays in 技术详情. */
function SpendError({ error, compact, onRetry }: { error: unknown; compact?: boolean; onRetry: () => void }) {
  const { t } = useI18n()
  // `unknown` (a timeout) tells people not to retry, which is meant for writes; reading again is always safe.
  const read = statusFromError(error).kind
  const kind = read === 'unknown' ? 'error' : read
  // This block does not read again by itself, and a malformed report comes with our own advice.
  const description = kind === 'disconnected' ? t("与 Host 的连接已断开，恢复后请重试。")
    : error instanceof Error && error.name === 'SpendReportError' ? error.message : undefined
  return <StatusState compact={compact} kind={kind} error={error} description={description} title={t("客户花费读取失败")} onRetry={onRetry} />
}

/** Mounted once there is a report, so the width hook finds the card on its first effect. */
function SpendCard({ report, range, onRange, loading, error, onRetry }: {
  report: SpendReport; range: string; onRange: (value: string) => void; loading: boolean; error: unknown; onRetry: () => void
}) {
  const { t, locale } = useI18n()
  const root = useRef<HTMLDivElement>(null)
  const narrow = useContainerAtLeast(root, 40) === false
  const [selected, setSelected] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const rows = spendRows(report)
  // Keeps its content while the sheet slides out.
  const row = rows.find(item => item.key === selected) ?? null
  const customers = rows.filter(item => item.key !== 'unassigned')
  const shown = all || customers.length <= SPEND_ROWS + 1 ? rows : [...customers.slice(0, SPEND_ROWS), ...rows.filter(item => item.key === 'unassigned')]
  const show = (key: string) => { setSelected(key); setOpen(true) }
  const nameOf = (item: SpendRow) => item.key === 'unassigned' ? t("未归属") : item.name
  const money = (value: number) => formatMoney(value, report.currency, locale)
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([spendCsv(report, locale)], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `zhin-ai-spend-${report.range.from}_${report.range.to}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const days = report.range.from === report.range.to ? report.range.from : t("{0} 至 {1}", [report.range.from, report.range.to])
  return (
    <Card ref={root} aria-busy={loading} data-customer-spend="">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="min-w-0 grow basis-72 space-y-1">
          <CardTitle className="text-base">{t("客户花费")}</CardTitle>
          <CardDescription>{t("{0}（{1}）。按 ai.budget 里的价格计算，实际扣费以服务商账单为准。", [days, report.timeZone])}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectField aria-label={t("花费的日期范围")} className="w-auto" value={range} onValueChange={onRange}
            options={SPEND_RANGES.map(item => ({ value: item.value, label: item.value === 'period' ? t(report.period === 'day' ? "今天" : "本月") : t(item.label) }))} />
          <Button type="button" variant="secondary" size="sm" onClick={exportCsv} disabled={!rows.some(item => item.calls > 0)}><Download />{t("导出 CSV")}</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? <SpendError compact error={error} onRetry={onRetry} /> : null}
        {report.total.unpricedCalls > 0 ? (
          <Alert variant="warning" role="status"><AlertDescription>
            {t("有 {0} 次调用的模型没有配置价格，没有算进花费。点开客户可以看到是哪些模型，再到 ai.budget.prices 里补上。", [formatTokens(report.total.unpricedCalls, locale)])}
          </AlertDescription></Alert>
        ) : null}
        {narrow ? <>
          {/* The table says this in its column header. */}
          <p className="text-xs text-muted-foreground">{t(report.period === 'day' ? "进度条是今天已用占上限的比例。" : "进度条是本月已用占上限的比例。")}</p>
          <ul className="space-y-2">
            <li className="space-y-1 rounded-lg bg-[hsl(var(--console-sunken))] px-3 py-3">
              <span className="flex items-baseline justify-between gap-3 font-medium"><span>{t("合计")}</span><span className="tabular-nums">{money(report.total.cost)}</span></span>
              <LimitUse use={report.current} name={t("合计")} money={money} />
            </li>
            {shown.map(item => (
              <li key={item.key}>
                <ListItemButton className="block w-full min-w-0 space-y-1 rounded-lg border border-[color:var(--console-border-subtle)] px-3 py-3 text-left hover:bg-muted/50" onClick={() => show(item.key)}>
                  <span className="flex min-w-0 items-baseline justify-between gap-3"><span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 max-w-full truncate font-medium">{nameOf(item)}</span>{item.configured === false ? <Badge variant="secondary" size="sm" className="shrink-0">{t("已从配置移除")}</Badge> : null}</span><span className="shrink-0 tabular-nums">{money(item.cost)}</span></span>
                  {item.current ? <LimitUse use={item.current} name={nameOf(item)} money={money} /> : <span className="block text-xs text-muted-foreground">{t("没有划给任何客户的会话")}</span>}
                </ListItemButton>
              </li>
            ))}
          </ul>
        </> : (
          <Table density="compact">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("客户")}</TableHead>
                <TableHead numeric>{t("花费")}</TableHead>
                <TableHead>{t(report.period === 'day' ? "今天已用 / 上限" : "本月已用 / 上限")}</TableHead>
                <TableHead numeric priority="secondary">{t("调用")}</TableHead>
                <TableHead numeric priority="secondary">{t("总 tokens")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map(item => (
                <TableRow key={item.key} className="cursor-pointer hover:bg-muted/50" onClick={() => show(item.key)}>
                  <TableCell className="min-w-0">
                    {/* Auto table layout ignores cell limits, so the widths sit on the content. */}
                    <span className="flex max-w-[12rem] flex-wrap items-center gap-x-2 gap-y-1">
                      <ListItemButton className="min-w-0 max-w-full truncate text-left font-medium underline-offset-2 hover:underline" title={nameOf(item)} onClick={event => { event.stopPropagation(); show(item.key) }}>{nameOf(item)}</ListItemButton>
                      {item.configured === false ? <Badge variant="secondary" size="sm" className="shrink-0">{t("已从配置移除")}</Badge> : null}
                    </span>
                  </TableCell>
                  <TableCell numeric>{money(item.cost)}</TableCell>
                  <TableCell><div className="w-52">{item.current ? <LimitUse use={item.current} name={nameOf(item)} money={money} /> : <span className="text-xs text-muted-foreground">{t("没有划给任何客户的会话")}</span>}</div></TableCell>
                  <TableCell numeric priority="secondary">{formatTokens(item.calls, locale)}</TableCell>
                  <TableCell numeric priority="secondary">{formatTokens(item.tokens, locale)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-[hsl(var(--console-sunken))] font-medium hover:bg-[hsl(var(--console-sunken))]">
                <TableCell>{t("合计")}</TableCell>
                <TableCell numeric>{money(report.total.cost)}</TableCell>
                <TableCell><div className="w-52"><LimitUse use={report.current} name={t("合计")} money={money} /></div></TableCell>
                <TableCell numeric priority="secondary">{formatTokens(report.total.calls, locale)}</TableCell>
                <TableCell numeric priority="secondary">{formatTokens(report.total.tokens, locale)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
        {customers.length > SPEND_ROWS + 1 ? (
          <Button type="button" variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(value => !value)}>
            {all ? t("只显示花费最高的 {0} 个客户", [SPEND_ROWS]) : t("显示全部 {0} 个客户", [customers.length])}
          </Button>
        ) : null}
      </CardContent>
      <Sheet open={open && Boolean(row)} onOpenChange={setOpen}>
        <SheetContent side={narrow ? 'bottom' : 'right'}>
          {row ? <>
            <SheetHeader>
              <SheetTitle className="break-words">{nameOf(row)}</SheetTitle>
              <SheetDescription>{days}</SheetDescription>
            </SheetHeader>
            <SheetBody className="space-y-6">
              <KeyValueList columns={2} items={[
                { key: 'cost', label: t("花费"), value: money(row.cost) },
                { key: 'calls', label: t("调用"), value: formatTokens(row.calls, locale) },
                { key: 'input', label: t("输入"), value: formatTokens(row.inputTokens, locale) },
                { key: 'output', label: t("输出"), value: formatTokens(row.outputTokens, locale) },
                { key: 'read', label: t("缓存读取"), value: formatTokens(row.cacheReadTokens, locale) },
                ...(row.images ? [{ key: 'images', label: t("图片"), value: formatTokens(row.images, locale) }] : []),
                ...(row.estimatedCalls ? [{ key: 'estimated', label: t("估算的调用"), value: formatTokens(row.estimatedCalls, locale) }] : []),
                ...(row.unpricedCalls ? [{ key: 'unpriced', label: t("没有价格的调用"), value: formatTokens(row.unpricedCalls, locale) }] : []),
                ...(row.id ? [{ key: 'id', label: t("客户 ID"), value: <InlineCode className="break-all">{row.id}</InlineCode> }] : []),
              ]} />
              {row.models.length ? <section className="space-y-2">
                <h3 className="text-sm font-medium">{t("按模型")}</h3>
                <ul className="space-y-2">{row.models.map(model => (
                  <li key={`${model.service}/${model.model}`} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 break-words">{model.service} · {model.model}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{model.unpricedCalls === model.calls ? t("没有价格") : money(model.cost)} · {formatTokens(model.tokens, locale)} tokens</span>
                  </li>
                ))}</ul>
              </section> : null}
              {row.key === 'unassigned' ? <UnassignedSources report={report} money={money} /> : null}
            </SheetBody>
          </> : null}
        </SheetContent>
      </Sheet>
    </Card>
  )
}

/** 「¥41.20 / ¥50.00」和进度条；没有上限时只写已用的金额。 */
function LimitUse({ use, name, money }: { use: SpendUse; name: string; money: (value: number) => string }) {
  const { t, locale } = useI18n()
  const limit = spendLimitUse(use)
  if (!limit) return <span className="block text-xs font-normal text-muted-foreground">{t("已用 {0}，未设上限", [money(use.cost)])}</span>
  const show = (value: number) => limit.kind === 'cost' ? money(value) : `${formatTokens(value, locale)} tokens`
  return (
    <span className="block space-y-1 font-normal">
      <span className="flex items-baseline justify-between gap-2 text-xs">
        <span className="tabular-nums">{show(limit.used)} / {show(limit.limit)}</span>
        <span className={`shrink-0 whitespace-nowrap ${limit.tone === 'danger' ? 'text-destructive' : limit.tone === 'warning' ? 'text-warning' : 'text-muted-foreground'}`}>
          {limit.tone === 'danger' ? t("已到上限") : limit.tone === 'warning' ? t("快到上限 {0}", [formatPercent(limit.ratio, locale)]) : formatPercent(limit.ratio, locale)}
        </span>
      </span>
      <ProgressMeter value={Math.min(100, Math.round(limit.ratio * 100))} tone={limit.tone} label={t("{0} 的上限已用比例", [name])} />
    </span>
  )
}

/** 花得最多的未归属会话；地址可以直接填进 `ai.budget.customers[].conversations`。 */
function UnassignedSources({ report, money }: { report: SpendReport; money: (value: number) => string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState('')
  const { sources } = report.unassigned
  if (!sources.length) return null
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{t("花费最高的会话")}</h3>
      <p className="text-xs text-muted-foreground">{t("把地址填进客户的 conversations，之后的花费就算到这个客户。")}</p>
      <ul className="space-y-1">{sources.map(({ source, cost }) => (
        <li key={source} className="flex items-center justify-between gap-3 text-sm">
          <InlineCode className="min-w-0 break-all">{source}</InlineCode>
          <span className="flex shrink-0 items-center gap-1 tabular-nums text-muted-foreground">
            {money(cost)}
            <Button type="button" variant="ghost" size="sm" aria-label={t("复制 {0}", [source])}
              onClick={() => { void copyText(source, navigator.clipboard, document).then(ok => { if (ok) setCopied(source) }) }}><Copy />{copied === source ? t("已复制") : t("复制")}</Button>
          </span>
        </li>
      ))}</ul>
    </section>
  )
}
