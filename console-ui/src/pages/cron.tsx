import { translate } from '../i18n/locale.mjs'
import { useI18n } from '../i18n'
import { useEffect, useState, useCallback, useRef, useId } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Clock, Plus, Trash2, AlertCircle, Pause, Play, RefreshCw, Timer, Cpu, ChevronDown, ChevronUp, Copy, Check, Search, Bot } from 'lucide-react'
import { Alert, AlertDescription, Badge, Button, Card, CardContent, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, SelectField, Separator, Skeleton, Textarea } from '@zhin.js/ui'
import { StatusState } from '../components/StatusState'
import { useSaveOutcome } from '../components/ApplyFeedback'
import { ActionReceipt, useActionReceipt } from '../components/ActionReceipt'
import { receiptBlocksActions } from '../components/action-receipt-model.mjs'
import { outcomeFromScheduleWrite, recordReadBack } from '../components/apply-outcome-model.mjs'
import { useToast } from '../components/toast'
import { CONSOLE_RPC } from '../contracts/zhin-console'
import { requestConsole } from '../utils/console-rpc'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { describeCron, relativeUntil } from './cron-schedule.mjs'
import { scheduleAiGuide } from './schedule-ai-guide.mjs'
import { taskTabHref } from './task-hub-model.mjs'
import { isPluginInternalSchedule, memoryScheduleLastRun, memoryScheduleTitle, type MemoryScheduleLike } from './schedule-memory-model.mjs'
import { validateAssistantJobs, explainJobError, type AssistantJob } from './assistant-jobs-model.mjs'
import { scheduleTargetView, scheduleTargetWarning } from './schedule-target-model.mjs'
import { scheduleAgentEditBlock, scheduleAgentErrorMessage, scheduleAgentMissing, scheduleAgentNotFound, scheduleAgentOptions, scheduleAgentParam, scheduleAgentValue, scheduleAgentView, scheduleResumeErrorMessage } from './schedule-agent-model.mjs'
import { featureDisabledState } from '../utils/feature-disabled.mjs'
import { apiFetch } from '../utils/auth'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { ScheduleExecutions } from './ScheduleExecutions'
import { ScheduleReadFailure } from './ScheduleReadFailure'
import './cron.css'
import { useLogPanel } from '../components/log-panel/LogPanel'

function cronValidationMessage(error?: string, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  if (!error) return translate(locale, "请检查表达式。")
  const fields = /^Cron expression must have 6 fields, got (\d+)$/.exec(error)
  if (fields) return translate(locale, "需要 6 个字段（秒 分 时 日 月 周），当前为 {0} 个。", [fields[1]])
  const invalid = /^(Empty cron field|Invalid cron field|Invalid cron step|Invalid cron range|Invalid cron value): (.+)$/.exec(error)
  if (invalid) {
    const reason: Record<string, string> = {
      'Empty cron field': translate(locale, "字段没有有效取值，请检查范围"),
      'Invalid cron field': translate(locale, "字段格式无效"),
      'Invalid cron step': translate(locale, "步长无效"),
      'Invalid cron range': translate(locale, "范围格式无效"),
      'Invalid cron value': translate(locale, "字段取值无效"),
    }
    return `${reason[invalid[1]]}：${invalid[2]}`
  }
  return error
}

interface MemoryCron extends MemoryScheduleLike {
  type: 'memory'
  id?: string
  description?: string
  expression: string
  running: boolean
  nextExecution?: number | null
  plugin?: string
}

type ScheduleKind = 'solar' | 'workday' | 'freeDay' | 'holiday' | 'lunar'

const SCHEDULE_KIND_OPTIONS: ReadonlyArray<{ value: ScheduleKind; labelKey: string; badgeKey: string }> = [
  { value: 'solar', labelKey: '公历（按星期/日期）', badgeKey: '' },
  { value: 'workday', labelKey: '中国法定工作日（含调休上班）', badgeKey: '法定工作日' },
  { value: 'freeDay', labelKey: '中国法定休息日（周末与节假日）', badgeKey: '法定休息日' },
  { value: 'holiday', labelKey: '中国法定节假日', badgeKey: '法定节假日' },
  { value: 'lunar', labelKey: '农历', badgeKey: '农历' },
]

function resolveJobScheduleKind(job: { scheduleKind?: string }): ScheduleKind {
  if (
    job.scheduleKind === 'workday'
    || job.scheduleKind === 'freeDay'
    || job.scheduleKind === 'holiday'
    || job.scheduleKind === 'lunar'
  ) {
    return job.scheduleKind
  }
  return 'solar'
}

interface PersistentCron {
  type: 'persistent'
  id: string
  cronExpression: string
  scheduleKind?: ScheduleKind
  prompt: string
  label?: string
  enabled: boolean
  createdAt?: number
  nextExecution?: number
  lastStatus?: string
  lastExecutedAt?: number
  /** Resolved delivery target (#1250); absent from older Hosts. */
  target?: unknown
  /** Agent the job runs on (#1250 b52); absent = the default Agent `zhin`. */
  agent?: string
  /** The named Agent is no longer configured: runs fail until it is changed. */
  agentMissing?: boolean
  /** `profile` = an Assistant Profile routine (its Agent is changed in the Profile file). */
  source?: string
  kind?: string
  /** Execution mode: `'agent'` (default) or deterministic `'template' | 'tool' | 'webhook'`. */
  actionKind?: string
}

/** A refused schedule write in the UI language when the Console knows the refusal, else the Host's text. */
function scheduleWriteError(err: unknown, locale: 'zh-CN' | 'en'): string {
  return scheduleAgentErrorMessage(err, locale) ?? (err as Error)?.message ?? String(err)
}

/** What a receipt on this page writes (`ReceiptPlan.payload`): kept with the receipt for 核对当前状态. */
type CronWrite = { kind: 'remove'; id: string } | { kind: 'toggle'; id: string; enabled: boolean }

/** How long after sending a 「not there」 check still reads as 结果未知 (the instance may still apply it). */
const VERIFY_GRACE_MS = 60_000
/** When each receipt plan's request was actually sent (a danger plan waits for 确认执行 first). */
const SENT_AT = new WeakMap<object, number>()

/**
 * Whether a pause / resume / delete landed, from a fresh `schedule:list`: `true` (it did), `false`
 * (it certainly did not) or `undefined` (the list cannot tell: the engine is not wired right now).
 * Read-only: a check never writes.
 */
function cronWriteApplied(write: CronWrite, jobs: readonly { id: string; enabled?: boolean }[] | null): boolean | undefined {
  if (!Array.isArray(jobs)) return undefined
  const job = jobs.find(item => item?.id === write.id)
  if (write.kind === 'remove') return !job
  // Same reading as the row's 暂停 / 恢复 button: only `enabled: true` runs.
  return job ? (job.enabled === true) === write.enabled : false
}

function PersistentRunStatus({ state, job, now, showAgent = false, onChangeAgent }: { state?: AssistantJob['state']; job: PersistentCron; now: number; showAgent?: boolean; onChangeAgent?: () => void }) {
  const i18n = useI18n()
  const agent = scheduleAgentView(job, i18n.locale)
  const lastStatus = state?.lastStatus ?? job.lastStatus
  const failed = lastStatus === 'error'
  const timestamp = state?.nextRunAtMs ?? job.nextExecution
  const next = relativeUntil(timestamp, now, i18n.locale)
  const target = scheduleTargetView(job.target, i18n.locale)
  return <div className="console-cron-run-status">
    <div className="console-cron-run-facts">
      <span>{i18n.t("下次执行：")}{next ?? (timestamp != null ? new Date(timestamp).toLocaleString(i18n.locale) : '—')}</span>
      {target?.valid && target.display ? <span>{i18n.t("发送到：")}{target.display}</span> : null}
      {target && !target.valid ? <span><Badge variant="warning">{i18n.t("⚠ 无效")}</Badge> {target.display ? `${target.display} · ` : ''}{scheduleTargetWarning(target, timestamp, i18n.locale)}</span> : null}
      {showAgent && !agent.missing ? <span>{i18n.t("Agent：")}{agent.label}</span> : null}
      {showAgent && agent.missing ? <span className="console-cron-agent-missing"><Badge variant="warning">{i18n.t("⚠ Agent 不存在")}</Badge> {i18n.t("「{0}」已从配置中删除，任务运行会失败。", [agent.name])}{onChangeAgent ? <> <Button variant="link" size="sm" className="h-auto p-0" onClick={onChangeAgent}>{i18n.t("修改 Agent")}</Button></> : null}</span> : null}
      {lastStatus ? <Badge variant={failed ? 'destructive' : lastStatus === 'ok' ? 'outline' : 'secondary'}>{failed ? i18n.t("上次执行失败") : lastStatus === 'ok' ? i18n.t("上次执行成功") : lastStatus === 'skipped' ? i18n.t("上次已跳过") : lastStatus}</Badge> : <span>{i18n.t("最近结果：")}{'—'}</span>}
      {state ? <Link className="font-medium text-foreground hover:underline" to={taskTabHref('assistant', { q: job.id })}>{i18n.t("执行详情 →")}</Link> : null}
    </div>
    {failed && state?.lastError ? <div className="console-job-error" role="note"><p>{explainJobError(state.lastError, i18n.locale) ?? state.lastError}</p>{explainJobError(state.lastError, i18n.locale) ? <code>{state.lastError}</code> : null}</div> : null}
  </div>
}

export default function CronPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) return <div className="console-page console-resource-page console-schedule-page">
    <Alert><AlertDescription>{i18n.t("请连接 Host 后读取任务。")}</AlertDescription></Alert>
  </div>
  return <CronPageSession key={scope} connectionScope={scope} />
}

function CronPageSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const fieldId = useId()
  const logPanel = useLogPanel()
  const readSequence = useRef(0)
  const jobRead = useRef<AbortController | null>(null)
  useEffect(() => () => { readSequence.current++; jobRead.current?.abort() }, [])
  const [memoryCrons, setMemoryCrons] = useState<MemoryCron[]>([])
  const [persistentCrons, setPersistentCrons] = useState<PersistentCron[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [newCron, setNewCron] = useState<{ cronExpression: string; scheduleKind: ScheduleKind; prompt: string; label: string; agent: string }>({ cronExpression: '', scheduleKind: 'solar', prompt: '', label: '', agent: '' })
  // `agents` on `schedule:list` (#1250 b52); null = an older engine that only runs the default Agent.
  const [agents, setAgents] = useState<string[] | null>(null)
  const [agentTarget, setAgentTarget] = useState<PersistentCron | null>(null)
  const [agentDraft, setAgentDraft] = useState('')
  const [agentError, setAgentError] = useState<string | null>(null)
  const [addError, setAddError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])
  const [persistentAvailable, setPersistentAvailable] = useState(false)
  const [jobStates, setJobStates] = useState<Map<string, AssistantJob['state']>>(() => new Map())
  // The Host reports the assistant as off (200 `status: 'disabled'`, #1250): show 「未启用」 and why.
  // undefined until that read answers.
  const [assistantOff, setAssistantOff] = useState<{ reason: string; description: string } | null | undefined>(undefined)
  const [cronValidation, setCronValidation] = useState<{ expression: string; valid: boolean; error?: string } | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const { error: toastError } = useToast()
  const readOnly = !hasConsolePermission('ops.schedule.write')

  // Writes go to the schedule engine, which registers or disposes the timer as part of the write
  // (已生效); a fresh list confirms what was stored.
  const saved = useSaveOutcome()
  const readPersistent = async () => (await requestConsole<{ persistent?: PersistentCron[] }>({ type: CONSOLE_RPC.SCHEDULE_LIST, locale: i18n.locale })).persistent ?? []

  const fetchCrons = useCallback(async () => {
    if (!isInboxCacheScopeActive(connectionScope)) return
    const sequence = ++readSequence.current
    jobRead.current?.abort()
    const controller = new AbortController()
    jobRead.current = controller
    const current = () => sequence === readSequence.current && isInboxCacheScopeActive(connectionScope)
    try {
      type ScheduleListResponse = {
        memory?: MemoryCron[]
        persistent?: PersistentCron[]
        capabilities?: { persistent?: boolean }
        agents?: string[]
      }
      const data = await requestConsole<ScheduleListResponse>({ type: CONSOLE_RPC.SCHEDULE_LIST, locale: i18n.locale })
      if (!current()) return
      setPersistentAvailable(data.capabilities?.persistent === true)
      setMemoryCrons(data.memory ?? [])
      setPersistentCrons(data.persistent ?? [])
      setAgents(Array.isArray(data.agents) ? data.agents : null)
      setJobStates(new Map())
      setError(null)
      // Run status lives in the assistant job API; without the assistant the list simply shows no status.
      void apiFetch('/api/assistant/jobs', { signal: controller.signal, cache: 'no-store' })
        .then(async (res) => (res.ok ? validateAssistantJobs(await res.json(), i18n.locale) : null))
        .catch(() => null)
        .then((data) => {
          if (!current()) return
          setJobStates(new Map((data?.jobs ?? []).map((job) => [job.id, job.state])))
          setAssistantOff(featureDisabledState(data, i18n.locale))
        })
    } catch (err) {
      if (current()) setError(err)
    } finally {
      if (current()) setLoading(false)
    }
  }, [connectionScope])

  useEffect(() => {
    setLoading(true)
    void fetchCrons()
  }, [fetchCrons])

  useEffect(() => {
    setCronValidation(null)
    if (!isInboxCacheScopeActive(connectionScope) || !addDialogOpen || !newCron.cronExpression.trim()) return
    let active = true
    const expression = newCron.cronExpression.trim()
    const timer = setTimeout(() => {
      if (!active || !isInboxCacheScopeActive(connectionScope)) return
      void requestConsole<{ valid: boolean; error?: string }>({ type: CONSOLE_RPC.SCHEDULE_VALIDATE, cronExpression: expression })
        .then((result) => { if (active && isInboxCacheScopeActive(connectionScope)) setCronValidation({ expression, ...result }) })
        .catch(() => { if (active && isInboxCacheScopeActive(connectionScope)) setCronValidation({ expression, valid: false, error: i18n.t("无法校验表达式，请检查连接后重试。") }) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [addDialogOpen, newCron.cronExpression, connectionScope])

  const validCron = cronValidation?.valid === true && cronValidation.expression === newCron.cronExpression.trim()

  const handleAdd = async () => {
    if (!isInboxCacheScopeActive(connectionScope) || !persistentAvailable || readOnly || submitting || !validCron || !newCron.prompt.trim() || scheduleAgentMissing(agents, newCron.agent)) return
    setSubmitting(true)
    setAddError(null)
    // Without `agents` the engine only runs the default Agent: send no `agent` at all.
    const agent = agents ? scheduleAgentParam(newCron.agent) : null
    try {
      const reply = await requestConsole<{ job?: { id?: unknown } }>({
        type: CONSOLE_RPC.SCHEDULE_ADD,
        cronExpression: newCron.cronExpression.trim(),
        ...(newCron.scheduleKind !== 'solar' ? { scheduleKind: newCron.scheduleKind } : {}),
        prompt: newCron.prompt.trim(),
        label: newCron.label,
        ...(agent ? { agent } : {}),
      })
      if (!isInboxCacheScopeActive(connectionScope)) return
      setAddDialogOpen(false)
      const submitted = { cronExpression: newCron.cronExpression.trim(), prompt: newCron.prompt.trim() }
      setNewCron({ cronExpression: '', scheduleKind: 'solar', prompt: '', label: '', agent: '' })
      const id = typeof reply?.job?.id === 'string' ? reply.job.id : null
      // The Host stores a workday / freeDay / holiday cron rewritten (day, month and weekday become `*`): not compared.
      const expected = ['solar', 'lunar'].includes(newCron.scheduleKind) ? submitted : { prompt: submitted.prompt }
      void saved.report(i18n.t('已新建定时任务'), outcomeFromScheduleWrite(), async () => {
        const job = (await readPersistent()).find(item => id ? item.id === id : item.prompt === submitted.prompt && item.cronExpression === submitted.cronExpression)
        return recordReadBack(job ? { cronExpression: job.cronExpression, prompt: job.prompt, enabled: job.enabled, agent: job.agent ?? null } : null, { ...expected, enabled: true, agent })
      })
      await fetchCrons()
    } catch (err) {
      // Shown in the dialog, which stays open with the draft, so the person can pick another Agent.
      if (isInboxCacheScopeActive(connectionScope)) {
        offerAvailableAgents(err)
        setAddError(scheduleWriteError(err, i18n.locale))
      }
    } finally {
      if (isInboxCacheScopeActive(connectionScope)) setSubmitting(false)
    }
  }

  /**
   * `schedule_agent_not_found` (#1250 b55) names the Agents the engine runs: the dropdowns offer
   * exactly those from now on, and the refused choice stays visible as 「不存在」 until another is picked.
   */
  const offerAvailableAgents = (err: unknown) => {
    const available = scheduleAgentNotFound(err)?.available
    if (available && agents !== null) setAgents(available)
  }

  const openAgentDialog = (job: PersistentCron) => {
    setAgentTarget(job)
    setAgentDraft(scheduleAgentValue(job))
    setAgentError(null)
  }

  /** `schedule:set-agent`; `value` `''` = back to the default Agent (`agent: null`). */
  const handleSetAgent = async (value: string) => {
    const job = agentTarget
    if (!isInboxCacheScopeActive(connectionScope) || !job || !agents || !persistentAvailable || readOnly || submitting || scheduleAgentEditBlock(job)) return
    const agent = scheduleAgentParam(value)
    setSubmitting(true)
    setAgentError(null)
    try {
      await requestConsole({ type: CONSOLE_RPC.SCHEDULE_SET_AGENT, id: job.id, agent })
      if (!isInboxCacheScopeActive(connectionScope)) return
      setAgentTarget(null)
      const name = job.label || job.id
      void saved.report(agent ? i18n.t('定时任务 {0} 改由 Agent {1} 执行', [name, agent]) : i18n.t('定时任务 {0} 已恢复由默认 Agent 执行', [name]), outcomeFromScheduleWrite(), async () => {
        const found = (await readPersistent()).find(item => item.id === job.id)
        return recordReadBack(found ? { agent: found.agent ?? null } : null, { agent })
      })
      await fetchCrons()
    } catch (err) {
      if (isInboxCacheScopeActive(connectionScope)) {
        offerAvailableAgents(err)
        setAgentError(scheduleWriteError(err, i18n.locale))
      }
    } finally {
      if (isInboxCacheScopeActive(connectionScope)) setSubmitting(false)
    }
  }

  // Pause / resume / delete go through one receipt (Console 重构规范 §8): while one is in flight or its
  // outcome is unknown no other starts, and an unknown outcome only offers a read-only check, never a
  // replay. The receipt outlives the tab (`persistKey`), so leaving and coming back cannot reopen the buttons.
  const receipt = useActionReceipt({
    persistKey: `cron:${connectionScope}`,
    submit: async (plan) => {
      const write = plan.payload as CronWrite
      // A plan prepared under another Host or credential is never sent through the current one.
      if (!isInboxCacheScopeActive(connectionScope)) return { status: 'failed', message: i18n.t('连接已切换，这次修改没有发送。') }
      SENT_AT.set(plan, Date.now())
      if (write.kind === 'remove') {
        await requestConsole({ type: CONSOLE_RPC.SCHEDULE_REMOVE, id: write.id })
        return { status: 'saved', apply: outcomeFromScheduleWrite() }
      }
      try {
        await requestConsole({ type: write.enabled ? CONSOLE_RPC.SCHEDULE_RESUME : CONSOLE_RPC.SCHEDULE_PAUSE, id: write.id })
      } catch (err) {
        // A resume the delivery target refuses (`schedule_target_forbidden`, #1250 b55) says why; it was not applied.
        const reason = write.enabled ? scheduleResumeErrorMessage(err, i18n.locale) : null
        if (reason) return { status: 'failed', message: reason }
        throw err
      }
      return { status: 'saved', apply: outcomeFromScheduleWrite() }
    },
    verify: async (plan) => {
      const write = plan.payload as CronWrite
      const data = await requestConsole<{ persistent?: PersistentCron[]; capabilities?: { persistent?: boolean } }>({ type: CONSOLE_RPC.SCHEDULE_LIST, locale: i18n.locale })
      // An engine that is not wired right now lists nothing: its empty list proves nothing.
      const jobs = data.capabilities?.persistent === true && Array.isArray(data.persistent) ? data.persistent : null
      const applied = cronWriteApplied(write, jobs)
      if (applied === undefined || !jobs) return { message: i18n.t('调度服务暂时读不到任务列表，还不能确认。请稍后再核对。') }
      if (applied) return { applied, apply: outcomeFromScheduleWrite() }
      // A timeout only says the answer did not arrive in time: shortly after sending, 「not there yet」 is not 「not applied」.
      if (Date.now() - (SENT_AT.get(plan) ?? Date.now()) < VERIFY_GRACE_MS) return { message: i18n.t('还没有看到这次修改，请求可能仍在处理。请过一会儿再核对，不要重新提交。') }
      if (write.kind === 'remove') return { applied, message: i18n.t('任务仍在列表中。') }
      if (!jobs.some(job => job.id === write.id)) return { applied, message: i18n.t('任务已不在列表中，可能已被删除。') }
      return { applied, message: write.enabled ? i18n.t('任务仍是暂停状态。') : i18n.t('任务仍在运行。') }
    },
    onSettled: (state) => {
      if (!isInboxCacheScopeActive(connectionScope)) return
      // The row shows the settled change at once, so its buttons cannot reopen on the old state (a second
      // 暂停 or 删除) while the fresh list is on its way.
      const write = state.plan?.payload as CronWrite | undefined
      if (write) setPersistentCrons(rows => write.kind === 'remove' ? rows.filter(job => job.id !== write.id) : rows.map(job => job.id === write.id ? { ...job, enabled: write.enabled } : job))
      void fetchCrons()
    },
  })
  const busy = receiptBlocksActions(receipt.state)
  const receiptWrite = receipt.state.phase === 'idle' ? undefined : receipt.state.plan?.payload as CronWrite | undefined
  const jobName = (job: PersistentCron) => job.label || job.id

  const handleDelete = (job: PersistentCron) => {
    if (!isInboxCacheScopeActive(connectionScope) || !persistentAvailable || readOnly || busy) return
    receipt.prepare({
      title: i18n.t('删除定时任务 {0}', [jobName(job)]),
      changes: [i18n.t('任务从调度中移除，不会再按时执行'), i18n.t('删除不可撤销；需要时重新新建')],
      danger: true,
      confirmLabel: i18n.t('删除'),
      payload: { kind: 'remove', id: job.id },
    })
  }

  const handleToggle = (job: PersistentCron) => {
    if (!isInboxCacheScopeActive(connectionScope) || !persistentAvailable || readOnly || busy) return
    receipt.prepare({
      title: job.enabled ? i18n.t('暂停定时任务 {0}', [jobName(job)]) : i18n.t('恢复定时任务 {0}', [jobName(job)]),
      payload: { kind: 'toggle', id: job.id, enabled: !job.enabled },
    })
    // Pressing 暂停 / 恢复 is the confirmation: the receipt shows the answer on the row.
    receipt.confirm()
  }

  const query = search.trim().toLocaleLowerCase()
  // A chosen Agent the Host does not run (refused, #1250 b61): its submit stays disabled and a note says why.
  const newAgentMissing = scheduleAgentMissing(agents, newCron.agent)
  // The job's own removed Agent is explained by the 「已从配置中删除」 note instead.
  const draftAgentRefused = Boolean(agentTarget) && scheduleAgentMissing(agents, agentDraft) && agentDraft !== scheduleAgentValue(agentTarget)
  const visiblePersistentCrons = persistentCrons.filter(job =>
    (!query || [job.label, job.prompt, job.id, job.cronExpression].some(value => value?.toLocaleLowerCase().includes(query)))
    && (statusFilter === 'all' || statusFilter === 'enabled' && job.enabled
      || statusFilter === 'paused' && !job.enabled || statusFilter === 'error' && (jobStates.get(job.id)?.lastStatus ?? job.lastStatus) === 'error'))
  const visibleMemoryCrons = memoryCrons.filter(cron =>
    (!query || [memoryScheduleTitle(cron, i18n.locale), cron.description, cron.plugin, cron.id, cron.expression].some(value => value?.toLocaleLowerCase().includes(query)))
    && (statusFilter === 'all' || statusFilter === 'enabled' && cron.running || statusFilter === 'paused' && !cron.running))

  // The receipt stays next to what it acts on: on the job's row, else (a deleted or filtered-out row) above the list.
  const receiptRowId = receiptWrite && !loading && !error && visiblePersistentCrons.some(job => job.id === receiptWrite.id) ? receiptWrite.id : null
  const receiptOnPage = receipt.state.phase !== 'idle' && !receiptRowId

  if (!isInboxCacheScopeActive(connectionScope)) return null

  const aiGuide = scheduleAiGuide(assistantOff, i18n.locale)

  return (
    <div className="console-page console-resource-page console-schedule-page">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {/* Watching a schedule fire is easier without leaving the list: the bottom log panel keeps this page in view. */}
        {logPanel.available ? <Button variant="ghost" size="sm" onClick={() => logPanel.open({ q: 'schedule' })}><Activity />{i18n.t("调度日志")}</Button> : <Button variant="ghost" size="sm" asChild>
          <Link to="/logs?q=schedule"><Activity />{i18n.t("调度日志")}</Link>
        </Button>}
        <Button variant="secondary" size="sm" onClick={() => { setLoading(true); fetchCrons() }}>
          <RefreshCw className="w-4 h-4 mr-1" /> {i18n.t(" 刷新")}</Button>
        {!readOnly && persistentAvailable && !loading && !error && (
          <Button size="sm" onClick={() => setAddDialogOpen(true)}>
            <Plus className="w-4 h-4 mr-1" /> {i18n.t(" 新建任务")}</Button>
        )}
      </div>

      {/* Outside the loading / error states: an unknown outcome stays visible while the list is re-read or fails. */}
      {receiptOnPage ? <ActionReceipt controller={receipt} /> : null}
      <div>
          {loading ? <StatusState kind="loading" placeholder={<div className="grid grid-cols-1 gap-4">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-32" />)}</div>} /> : error ? <ScheduleReadFailure error={error} onRetry={() => { setError(null); setLoading(true); void fetchCrons() }} /> : <>
      {assistantOff ? <Alert role="status">
        <AlertDescription><strong>{i18n.t("定时 AI 任务未启用")}</strong> {assistantOff.description}</AlertDescription>
      </Alert> : !readOnly && !persistentAvailable && <Alert>
        <AlertDescription>
          {i18n.t("定时任务由 AI 执行，现在还不能新建或修改；插件自带的任务仍可查看。")}</AlertDescription>
      </Alert>}

      {(persistentCrons.length > 0 || memoryCrons.length > 0) && <div className="console-cron-toolbar">
        <div className="console-cron-search">
          <Search aria-hidden="true" />
          <Input type="search" aria-label={i18n.t("搜索定时任务")} placeholder={i18n.t("搜索任务内容或名称…")} value={search} onChange={event => setSearch(event.target.value)} className="pl-10" />
        </div>
        <SelectField aria-label={i18n.t("任务状态")} className="w-full sm:w-auto" value={statusFilter} onValueChange={setStatusFilter} options={[
          { value: 'all', label: i18n.t("全部状态") },
          { value: 'enabled', label: i18n.t("已启用") },
          { value: 'paused', label: i18n.t("已暂停或停止") },
          { value: 'error', label: i18n.t("执行失败") },
        ]} />
      </div>}

      {saved.element}
      <section aria-labelledby="persistent-crons-title">
        <div className="console-resource-section-heading flex items-center gap-2 mb-3">
          <Timer className="w-5 h-5 text-primary" aria-hidden="true" />
          <h2 id="persistent-crons-title" className="font-semibold">{i18n.t("AI 定时任务")}</h2>
          <Badge variant="secondary">{visiblePersistentCrons.length}</Badge>
        </div>
        {persistentCrons.length === 0 ? (
          <StatusState kind="empty" illustration="tasks" title={i18n.t("暂无 AI 定时任务")}
            description={readOnly ? i18n.t("当前身份只能查看实例中已存在的任务") : persistentAvailable ? i18n.t("新建一个定时 AI 任务，它会按计划自动运行。") : aiGuide.description}
            action={!readOnly && persistentAvailable ? { label: i18n.t("新建定时任务"), icon: Plus, onSelect: () => setAddDialogOpen(true) } : undefined}
            actions={!readOnly && !persistentAvailable && aiGuide.action ? <Button size="sm" asChild><Link to={aiGuide.action.to}>{aiGuide.action.label}</Link></Button> : undefined} />
        ) : visiblePersistentCrons.length === 0 ? <StatusState kind="empty" compact title={i18n.t("没有匹配的任务")} description={i18n.t("换一个关键词或状态，或清除筛选。")}
          actions={<Button size="sm" variant="secondary" onClick={() => { setSearch(''); setStatusFilter('all') }}>{i18n.t("清除筛选")}</Button>} /> : (
          <div className="console-resource-list console-schedule-list">
            {visiblePersistentCrons.map((job) => {
              const isExpanded = expandedId === job.id
              const detailsId = `cron-details-${encodeURIComponent(job.id)}`
              const label = job.label && job.label !== job.id ? job.label : null
              const scheduleKind = resolveJobScheduleKind(job)
              const scheduleKindMeta = SCHEDULE_KIND_OPTIONS.find((opt) => opt.value === scheduleKind)
              const canWrite = !readOnly && persistentAvailable
              const deterministic = job.actionKind === 'template' || job.actionKind === 'tool' || job.actionKind === 'webhook'
              const agentBlock = scheduleAgentEditBlock(job, i18n.locale)
              // The action needs the Host's Agent list (an older engine only runs the default).
              const agentEditable = !deterministic && canWrite && agents !== null && !agentBlock
              const agentView = scheduleAgentView(job, i18n.locale)
              const agentNoteId = `cron-agent-note-${encodeURIComponent(job.id)}`
              return <Card key={job.id} className="console-schedule-row">
                <CardContent className="console-cron-item">
                  <div className="console-cron-item-heading">
                    <button type="button" className="console-cron-toggle" aria-expanded={isExpanded} aria-controls={detailsId} onClick={() => setExpandedId(isExpanded ? null : job.id)}>
                      <span className="console-cron-title-row">
                        <span className="console-cron-title">{label || job.prompt || i18n.t("定时任务")}</span>
                        {scheduleKind !== 'solar' && scheduleKindMeta?.badgeKey ? <Badge variant="outline">{i18n.t(scheduleKindMeta.badgeKey)}</Badge> : null}
                        <Badge variant={job.enabled ? 'secondary' : 'outline'}>{job.enabled ? i18n.t("已启用") : i18n.t("已暂停")}</Badge>
                        {isExpanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                      </span>
                      {label && <span className="console-cron-prompt">{job.prompt}</span>}
                      <span className="console-cron-schedule">{describeCron(job.cronExpression, i18n.locale) ?? i18n.t("自定义执行时间")}</span>
                    </button>
                    {!readOnly && persistentAvailable && <div className="console-cron-actions">
                      <Button variant="ghost" size="icon" aria-label={job.enabled ? i18n.t("暂停") : i18n.t("恢复")} title={job.enabled ? i18n.t("暂停") : i18n.t("恢复")} disabled={busy} onClick={() => handleToggle(job)}>
                        {job.enabled ? <Pause /> : <Play />}
                      </Button>
                      <Button variant="destructive" size="icon" aria-label={i18n.t("删除")} title={i18n.t("删除")} disabled={busy} onClick={() => handleDelete(job)}><Trash2 /></Button>
                    </div>}
                  </div>
                  {receiptRowId === job.id ? <ActionReceipt controller={receipt} className="mt-3" /> : null}
                  <PersistentRunStatus state={jobStates.get(job.id)} job={job} now={now} showAgent={!deterministic && (agents !== null || !agentView.isDefault)} onChangeAgent={agentEditable ? () => openAgentDialog(job) : undefined} />
                  <div id={detailsId} hidden={!isExpanded}>
                    {isExpanded && <div className="console-cron-details">
                      <div><p className="console-cron-detail-label">{i18n.t("任务内容")}</p><pre className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{job.prompt}</pre></div>
                      <dl className="console-cron-metadata">
                        <div><dt>{i18n.t("Cron 表达式")}</dt><dd><code>{job.cronExpression}</code></dd></div>
                        {scheduleKind !== 'solar' && scheduleKindMeta && <div><dt>{i18n.t("调度日历")}</dt><dd>{i18n.t(scheduleKindMeta.labelKey)}</dd></div>}
                        <div><dt>{i18n.t("任务 ID")}</dt><dd className="flex items-start gap-2"><code className="min-w-0 flex-1">{job.id}</code><Button variant="ghost" size="icon" className="shrink-0" aria-label={i18n.t("复制 ID")} title={i18n.t("复制 ID")} onClick={async () => {
                          if (!isInboxCacheScopeActive(connectionScope)) return
                          try {
                            await navigator.clipboard.writeText(job.id)
                            if (!isInboxCacheScopeActive(connectionScope)) return
                            setCopiedId(job.id)
                            setTimeout(() => { if (isInboxCacheScopeActive(connectionScope)) setCopiedId(null) }, 1500)
                          } catch { if (isInboxCacheScopeActive(connectionScope)) toastError(i18n.t("复制失败，请手动选择任务 ID 复制。")) }
                        }}>{copiedId === job.id ? <Check /> : <Copy />}</Button></dd></div>
                        {!deterministic && (agents !== null || !agentView.isDefault) && <div><dt>{i18n.t("执行的 Agent")}</dt><dd className="console-cron-agent">
                          <span className="flex flex-wrap items-center gap-2">
                            <span>{agentView.label}</span>
                            {agentView.missing ? <Badge variant="warning">{i18n.t("⚠ Agent 不存在")}</Badge> : null}
                          </span>
                          {canWrite && agents !== null ? <Button variant="secondary" size="sm" disabled={!agentEditable || busy} aria-describedby={agentBlock ? agentNoteId : undefined} onClick={() => openAgentDialog(job)}><Bot />{i18n.t("修改 Agent")}</Button> : null}
                          {agentBlock && canWrite && agents !== null ? <p id={agentNoteId} className="console-cron-agent-note">{agentBlock.reason}</p> : null}
                        </dd></div>}
                        <div><dt>{i18n.t("创建时间")}</dt><dd>{job.createdAt ? new Date(job.createdAt).toLocaleString(i18n.locale) : '—'}</dd></div>
                        {job.lastExecutedAt != null && <div><dt>{i18n.t("最近执行")}</dt><dd>{new Date(job.lastExecutedAt).toLocaleString(i18n.locale)}</dd></div>}
                      </dl>
                      <ScheduleExecutions key={`${connectionScope}:${job.id}`} jobId={job.id} label={job.label} actionKind={job.actionKind} connectionScope={connectionScope} />
                    </div>}
                  </div>
                </CardContent>
              </Card>
            })}
          </div>
        )}
      </section>

      <Separator />

      <section aria-labelledby="memory-crons-title">
        <div className="console-resource-section-heading flex items-center gap-2 mb-3">
          <Cpu className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
          <h2 id="memory-crons-title" className="font-semibold">{i18n.t("插件定时任务")}</h2>
          <Badge variant="outline">{visibleMemoryCrons.length}</Badge>
        </div>
        {memoryCrons.length === 0 ? <Card><CardContent className="py-6 text-center text-muted-foreground text-sm">{i18n.t("暂无插件注册的内存定时任务")}</CardContent></Card>
          : visibleMemoryCrons.length === 0 ? <p className="console-cron-filter-empty">{i18n.t("没有匹配的任务")}</p> : (
          <>
            {visibleMemoryCrons.some(cron => !isPluginInternalSchedule(cron)) ? (
              <div className="console-resource-list console-schedule-list">
                {sortMemoryCrons(visibleMemoryCrons.filter(cron => !isPluginInternalSchedule(cron))).map((cron, idx) => renderMemoryCron(cron, now, i18n, cron.id ?? `${cron.plugin}-${cron.expression}-${idx}`))}
              </div>
            ) : null}
            {visibleMemoryCrons.some(isPluginInternalSchedule) ? (
              // A plugin's own polling / cleanup runs every few seconds; folded by default (zhinjs/zhin#1250).
              <details className="console-cron-internal">
                <summary>
                  {i18n.t("插件内部任务")} <Badge variant="outline">{visibleMemoryCrons.filter(isPluginInternalSchedule).length}</Badge>
                  <span className="console-cron-internal-hint">{i18n.t("插件自己的轮询、清理与刷盘，不需要配置。")}</span>
                </summary>
                <div className="console-resource-list console-schedule-list">
                  {sortMemoryCrons(visibleMemoryCrons.filter(isPluginInternalSchedule)).map((cron, idx) => renderMemoryCron(cron, now, i18n, cron.id ?? `${cron.plugin}-${cron.expression}-${idx}`))}
                </div>
              </details>
            ) : null}
          </>
        )}
      </section>

          </>}
      </div>

      {/* Add Dialog */}
      {!readOnly && persistentAvailable && <Dialog open={addDialogOpen} onOpenChange={(open) => {
        setAddDialogOpen(open)
        if (open) return
        setAddError(null)
        // A refused Agent kept in the draft would greet the next opening disabled: back to the default.
        if (scheduleAgentMissing(agents, newCron.agent)) setNewCron((p) => ({ ...p, agent: '' }))
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{i18n.t("新建定时任务")}</DialogTitle>
            <DialogDescription>
              {i18n.t("创建一个持久化定时任务，到点时会将执行说明发送给 AI 执行。")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label htmlFor={`${fieldId}-label`} className="text-sm font-medium mb-2 block">{i18n.t("标签（可选）")}</label>
              <Input
                id={`${fieldId}-label`}
                placeholder={i18n.t("例如：每日摘要")}
                value={newCron.label}
                onChange={(e) => setNewCron((p) => ({ ...p, label: e.target.value }))}
              />
            </div>
            <div>
              <label id={`${fieldId}-schedule-kind`} className="text-sm font-medium mb-2 block">{i18n.t("调度日历")}</label>
              <SelectField
                aria-labelledby={`${fieldId}-schedule-kind`}
                className="w-full"
                value={newCron.scheduleKind}
                onValueChange={(value) => setNewCron((p) => ({ ...p, scheduleKind: value as ScheduleKind }))}
                options={SCHEDULE_KIND_OPTIONS.map((opt) => ({ value: opt.value, label: i18n.t(opt.labelKey) }))}
              />
              {(newCron.scheduleKind === 'workday' || newCron.scheduleKind === 'freeDay' || newCron.scheduleKind === 'holiday') && (
                <p className="text-xs text-muted-foreground mt-1">
                  {i18n.t("日期、月份与星期字段将按中国法定日历自动判断，仅需关注时分秒（例如：0 30 8 * * *）。")}
                </p>
              )}
            </div>
            <div>
              <label htmlFor={`${fieldId}-cron`} className="text-sm font-medium mb-2 block">{i18n.t("Cron 表达式")}</label>
              <Input
                id={`${fieldId}-cron`}
                placeholder={i18n.t("秒 分 时 日 月 周，例如：0 0 9 * * *")}
                value={newCron.cronExpression}
                onChange={(e) => setNewCron((p) => ({ ...p, cronExpression: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {i18n.t("6 字段格式：秒(0-59) 分(0-59) 时(0-23) 日(1-31) 月(1-12) 周(0-7)")}</p>
            </div>
            {newCron.cronExpression.trim() && <p role="status" className={cronValidation?.valid ? 'text-xs text-muted-foreground' : 'text-xs text-destructive'}>
              {cronValidation ? cronValidation.valid ? i18n.t("表达式校验通过") : i18n.t("表达式无效：{0}", [cronValidationMessage(cronValidation.error, i18n.locale)]) : i18n.t("正在校验表达式…")}
            </p>}
            {agents !== null && <div>
              <label id="cron-new-agent-label" className="text-sm font-medium mb-2 block">{i18n.t("执行的 Agent")}</label>
              <SelectField aria-labelledby="cron-new-agent-label" className="w-full" value={newCron.agent}
                onValueChange={(agent) => { setAddError(null); setNewCron((p) => ({ ...p, agent })) }}
                options={scheduleAgentOptions(agents, i18n.locale, newCron.agent) ?? []} />
              <p className="text-xs text-muted-foreground mt-1">{i18n.t("到点时由这个 Agent 执行任务；不选则由默认的 zhin 执行。")}</p>
              {newAgentMissing ? <p id="cron-new-agent-missing" className="text-xs text-destructive mt-1">{i18n.t("所选 Agent「{0}」不存在，请改选可用的 Agent 或默认 Agent。", [newCron.agent])}</p> : null}
            </div>}
            <div>
              <label htmlFor={`${fieldId}-prompt`} className="text-sm font-medium mb-2 block">{i18n.t("执行说明")}</label>
              <Textarea
                id={`${fieldId}-prompt`}
                placeholder={i18n.t("触发时发送给 AI 的指令...")}
                rows={4}
                value={newCron.prompt}
                onChange={(e) => setNewCron((p) => ({ ...p, prompt: e.target.value }))}
              />
            </div>
            {addError && <Alert variant="destructive" role="alert"><AlertCircle className="h-4 w-4" /><AlertDescription>{addError}</AlertDescription></Alert>}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary" disabled={submitting}>{i18n.t("取消")}</Button>
            </DialogClose>
            <Button
              onClick={handleAdd}
              disabled={submitting || !validCron || !newCron.prompt.trim() || newAgentMissing}
              aria-describedby={newAgentMissing ? 'cron-new-agent-missing' : undefined}
            >
              {submitting ? i18n.t("创建中...") : i18n.t("创建")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}

      {/* Change Agent Dialog (#1250 b52) */}
      {!readOnly && persistentAvailable && agents !== null && <Dialog open={!!agentTarget} onOpenChange={(open) => { if (!open) { setAgentTarget(null); setAgentError(null) } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{i18n.t("修改 Agent")}</DialogTitle>
            <DialogDescription>
              {i18n.t("选择由哪个 Agent 执行任务「{0}」。从下一次运行起生效，任务仍发送到原来的会话。", [agentTarget?.label || agentTarget?.id || ''])}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label id="cron-set-agent-label" className="text-sm font-medium mb-2 block">{i18n.t("执行的 Agent")}</label>
              <SelectField aria-labelledby="cron-set-agent-label" className="w-full" value={agentDraft}
                onValueChange={(value) => { setAgentError(null); setAgentDraft(value) }}
                options={scheduleAgentOptions(agents, i18n.locale, [agentTarget?.agent, agentDraft]) ?? []} />
            </div>
            {draftAgentRefused ? <p id="cron-set-agent-missing" className="text-xs text-destructive">{i18n.t("所选 Agent「{0}」不存在，请改选可用的 Agent 或默认 Agent。", [agentDraft])}</p> : null}
            {agentTarget?.agentMissing ? <p className="text-xs text-muted-foreground">{i18n.t("当前的 Agent「{0}」已从配置中删除。选一个仍在配置中的 Agent，或恢复默认。", [agentTarget.agent ?? ''])}</p> : null}
            {agentError && <Alert variant="destructive" role="alert"><AlertCircle className="h-4 w-4" /><AlertDescription>{agentError}</AlertDescription></Alert>}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary" disabled={submitting}>{i18n.t("取消")}</Button>
            </DialogClose>
            {agentTarget && scheduleAgentValue(agentTarget) !== '' && <Button variant="secondary" disabled={submitting} onClick={() => { setAgentDraft(''); void handleSetAgent('') }}>{i18n.t("恢复默认")}</Button>}
            <Button onClick={() => handleSetAgent(agentDraft)} disabled={submitting || !agentTarget || agentDraft === scheduleAgentValue(agentTarget) || scheduleAgentMissing(agents, agentDraft)}
              aria-describedby={draftAgentRefused ? 'cron-set-agent-missing' : undefined}>
              {submitting ? i18n.t("保存中...") : i18n.t("保存")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}

    </div>
  )
}

function sortMemoryCrons(crons: MemoryCron[]): MemoryCron[] {
  return [...crons].sort((x, y) => (x.plugin ?? '').localeCompare(y.plugin ?? '') || (x.nextExecution ?? 0) - (y.nextExecution ?? 0))
}

/** One plugin-registered schedule: readable title, cadence, next and (when the Host reports it) last run. */
function renderMemoryCron(cron: MemoryCron, now: number, i18n: ReturnType<typeof useI18n>, key: string) {
  const schedule = describeCron(cron.expression, i18n.locale)
  const until = relativeUntil(cron.nextExecution, now, i18n.locale)
  const title = memoryScheduleTitle(cron, i18n.locale) || i18n.t("插件定时任务")
  const plugin = cron.plugin?.replace(/^root\//, '')
  const last = memoryScheduleLastRun(cron)
  const failed = last ? /^(error|failed|failure)$/i.test(last.status) : false
  const lastLabel = !last ? null : failed ? i18n.t("失败") : /^(ok|success|succeeded)$/i.test(last.status) ? i18n.t("成功") : /^skipped$/i.test(last.status) ? i18n.t("已跳过") : last.status || i18n.t("已执行")
  return <article key={key} className="console-cron-memory-item">
    <div className="console-cron-title-row">
      <h3 className="console-cron-title">{title}</h3>
      <Badge variant={cron.running ? 'secondary' : 'outline'}>{cron.running ? i18n.t("运行中") : i18n.t("已停止")}</Badge>
    </div>
    {plugin && title !== plugin && <p className="console-cron-schedule">{plugin}</p>}
    <div className="console-cron-run-facts">
      <span>{schedule ?? i18n.t("自定义执行时间")}</span>
      <span>{i18n.t("下次执行：")}{cron.nextExecution ? until ?? new Date(cron.nextExecution).toLocaleString(i18n.locale) : '—'}</span>
      {last ? <span title={last.error ?? undefined}>{i18n.t("最近一次：")}<Badge variant={failed ? 'destructive' : 'secondary'} size="sm">{lastLabel}</Badge>{last.at ? ` ${new Date(last.at).toLocaleString(i18n.locale)}` : ''}</span> : null}
    </div>
    <details className="console-cron-memory-details"><summary>{i18n.t("任务详情")}</summary><dl className="console-cron-metadata">
      <div><dt>{i18n.t("Cron 表达式")}</dt><dd><code>{cron.expression}</code></dd></div>
      {cron.plugin && <div><dt>{i18n.t("插件", undefined, "field")}</dt><dd><code>{cron.plugin}</code></dd></div>}
      {cron.id && <div><dt>{i18n.t("任务 ID")}</dt><dd><code>{cron.id}</code></dd></div>}
      {last?.error && <div><dt>{i18n.t("错误")}</dt><dd>{last.error}</dd></div>}
    </dl></details>
  </article>
}
