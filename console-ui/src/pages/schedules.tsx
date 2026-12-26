import { translate } from '../i18n/locale.mjs'
import { useI18n } from '../i18n'
import { useEffect, useState, useCallback, useRef, useId } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  FileText,
  FlaskConical,
  Globe,
  Loader2,
  Pause,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorAlert,
  Input,
  PageHeader,
  PageShell,
  SelectField,
  Separator,
  Skeleton,
  Tabs,
  TabsContent,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@zhin.js/ui'
import { useToast } from '../components/toast'
import { ActionReceipt, useActionReceipt } from '../components/ActionReceipt'
import { receiptBlocksActions } from '../components/action-receipt-model.mjs'
import { outcomeFromScheduleWrite } from '../components/apply-outcome-model.mjs'
import { EmptyState } from '../components/EmptyState'
import { PageTabs } from '../components/PageTabs'
import { StatusState } from '../components/StatusState'
import { CONSOLE_REST, CONSOLE_RPC, ENDPOINT_RPC } from '../contracts/zhin-console'
import { requestConsole } from '../utils/console-rpc'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { useConsoleAccess } from '../hooks/use-console-access'
import { useDeveloperMode } from '../hooks/useDeveloperMode'
import { featureDisabledState } from '../utils/feature-disabled.mjs'
import { relativeUntil } from './cron-schedule.mjs'
import { scheduleAiGuide } from './schedule-ai-guide.mjs'
import { buildDeliveryTarget, readTargetFields, targetSceneKind } from './schedule-delivery-target.mjs'
import {
  VISUAL_FREQUENCIES,
  WEEKDAY_OPTIONS,
  DEFAULT_VISUAL_SCHEDULE,
  SCHEDULE_TEMPLATES,
  parseTimeString,
  formatTimeString,
  buildCronFromVisual,
  parseCronToVisual,
  describeSchedule,
  buildTemplateFormDraft,
  type VisualFrequency,
  type VisualScheduleState,
} from './schedule-builder-model.mjs'
import { validateAssistantJobs, explainJobError, type AssistantJob } from './assistant-jobs-model.mjs'
import { apiFetch } from '../utils/auth'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { ScheduleExecutions } from './ScheduleExecutions'
import { ScheduleReadFailure } from './ScheduleReadFailure'
import { executionQuery, readExecutionPage } from './schedule-executions-model.mjs'
import { scheduleAddApplied, scheduleRemoveApplied, scheduleRunApplied, scheduleToggleApplied, scheduleUpdateApplied } from './schedule-write-model.mjs'
import { buildScheduleDryRunRequest, explainScheduleDryRunError, readScheduleDryRunResult, type ScheduleDryRunResult } from './schedule-dry-run-model.mjs'
import './schedules.css'

const CRON_PRESETS = [
  { labelKey: '每天 09:00', expression: '0 0 9 * * *' },
  { labelKey: '工作日 09:00', expression: '0 0 9 * * 1-5' },
  { labelKey: '每小时', expression: '0 0 * * * *' },
  { labelKey: '每 30 分钟', expression: '0 */30 * * * *' },
  { labelKey: '每周一 09:00', expression: '0 0 9 * * 1' },
] as const

type CronActionKind = 'agent' | 'template' | 'tool' | 'webhook'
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

const ACTION_MODES: ReadonlyArray<{ kind: CronActionKind; labelKey: string; icon: typeof Sparkles }> = [
  { kind: 'agent', labelKey: 'AI 生成内容', icon: Sparkles },
  { kind: 'template', labelKey: '固定提醒文本', icon: FileText },
  { kind: 'tool', labelKey: '直调工具', icon: Wrench },
  { kind: 'webhook', labelKey: 'Webhook', icon: Globe },
]

const PRIMARY_ACTION_MODES = ACTION_MODES.slice(0, 2)
const DEVELOPER_ACTION_MODES = ACTION_MODES.slice(2)

const DAY_OF_MONTH_OPTIONS = Array.from({ length: 31 }, (_, i) => i + 1)
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => ({
  value: String(i),
  label: String(i).padStart(2, '0'),
}))
const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => ({
  value: String(i),
  label: String(i).padStart(2, '0'),
}))

function parseJsonObject(raw: string): { ok: true; value: Record<string, unknown> | undefined } | { ok: false } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: undefined }
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false }
    return { ok: true, value: parsed as Record<string, unknown> }
  } catch {
    return { ok: false }
  }
}

function resolveJobActionKind(job: PersistentCron): CronActionKind {
  if (job.actionKind === 'template' || job.actionKind === 'tool' || job.actionKind === 'webhook') {
    return job.actionKind
  }
  return 'agent'
}

function resolveJobPreview(job: PersistentCron): string {
  const kind = resolveJobActionKind(job)
  if (kind === 'template') return job.template ?? job.prompt ?? ''
  if (kind === 'tool') {
    if (!job.tool) return job.prompt ?? ''
    const hasArgs = job.toolArgs && Object.keys(job.toolArgs).length > 0
    return hasArgs ? `${job.tool}(${JSON.stringify(job.toolArgs)})` : `${job.tool}()`
  }
  if (kind === 'webhook') {
    if (!job.webhook?.url) return job.prompt ?? ''
    return `${job.webhook.method ?? 'POST'} ${job.webhook.url}`
  }
  return job.prompt ?? ''
}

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

function previewCronExpression(expression: string, locale: 'zh-CN' | 'en', scheduleKind: ScheduleKind = 'solar'): string | null {
  return describeSchedule(expression, scheduleKind, locale)
}

/** What a receipt on this page writes (`ReceiptPlan.payload`): kept with the receipt for 核对当前状态. */
type ScheduleWrite = (
  | { kind: 'save'; request: { type: string } & Record<string, unknown>; before?: { cronExpression: string }; knownIds?: readonly string[] }
  | { kind: 'run'; id: string; heartbeat?: boolean }
  | { kind: 'remove'; id: string }
  | { kind: 'toggle'; id: string; enabled: boolean }
)

/** How long after sending a 「not there」 check still reads as 结果未知 (the instance may still apply it). */
const VERIFY_GRACE_MS = 60_000

/**
 * The manual runs listed just before a 立即执行 request, by its receipt plan: after an unknown outcome a
 * run that was not among them proves the request reached the engine. Module-level, like the receipt
 * itself (`persistKey`), so a check after leaving and reopening the page still has them.
 */
const RUN_BASELINES = new WeakMap<object, readonly string[] | null>()
/** When each receipt plan's request was actually sent (a danger plan waits for 确认执行 first). */
const SENT_AT = new WeakMap<object, number>()

interface MemoryCron {
  type: 'memory'
  id?: string
  title?: string
  displayName?: string
  description?: string
  expression: string
  running: boolean
  nextExecution?: number | null
  plugin?: string
  lastStatus?: string
  lastExecutedAt?: number
  lastError?: string
}

interface PersistentCronTarget {
  resolved?: boolean
  display?: string
  reason?: string
  platform?: string
  botId?: string
  endpointId?: string
  selfId?: string
  accountId?: string
  sceneType?: string
  sceneId?: string
  scene?: {
    platform?: string
    sceneType?: string
    sceneId?: string
    endpointKey?: string
  }
}

interface PersistentCronWebhook {
  url: string
  method?: 'GET' | 'POST' | 'PUT'
  headers?: Record<string, string>
  body?: string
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
  agent?: string
  agentMissing?: boolean
  tools?: string[]
  actionKind?: 'agent' | 'heartbeat' | 'template' | 'tool' | 'webhook'
  template?: string
  tool?: string
  toolArgs?: Record<string, unknown>
  webhook?: PersistentCronWebhook
  context?: { target?: unknown }
  target?: PersistentCronTarget | string
}

interface DeliveryEndpointOption {
  adapter: string
  accountId: string
  label: string
  connected: boolean
}

interface SceneCandidateOption {
  id: string
  name: string
}

interface AvailableToolOption {
  name: string
  description?: string
  source?: string
}

interface CronFormState {
  actionKind: CronActionKind
  scheduleKind: ScheduleKind
  label: string
  cronExpression: string
  prompt: string
  template: string
  tool: string
  toolArgsText: string
  webhookMethod: 'GET' | 'POST' | 'PUT'
  webhookUrl: string
  webhookHeadersText: string
  webhookBody: string
  agent: string
  tools: string[]
  platform: string
  accountId: string
  sceneType: string
  sceneId: string
}

const EMPTY_FORM: CronFormState = {
  actionKind: 'agent',
  scheduleKind: 'solar',
  label: '',
  cronExpression: '0 0 9 * * *',
  prompt: '',
  template: '',
  tool: '',
  toolArgsText: '',
  webhookMethod: 'POST',
  webhookUrl: '',
  webhookHeadersText: '',
  webhookBody: '',
  agent: '',
  tools: [],
  platform: '',
  accountId: '',
  sceneType: 'group',
  sceneId: '',
}

function createDefaultVisual(): VisualScheduleState {
  return {
    frequency: DEFAULT_VISUAL_SCHEDULE.frequency,
    time: DEFAULT_VISUAL_SCHEDULE.time,
    minute: DEFAULT_VISUAL_SCHEDULE.minute,
    weekdays: [...DEFAULT_VISUAL_SCHEDULE.weekdays],
    dayOfMonth: DEFAULT_VISUAL_SCHEDULE.dayOfMonth,
  }
}

function parseEndpointOptions(raw: unknown): DeliveryEndpointOption[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { endpoints?: unknown[] }).endpoints)
      ? (raw as { endpoints: unknown[] }).endpoints
      : []
  const seen = new Set<string>()
  const result: DeliveryEndpointOption[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const adapter = typeof rec.adapter === 'string' ? rec.adapter.trim() : ''
    const accountId = String(rec.name ?? rec.id ?? '').trim()
    if (!adapter || !accountId) continue
    const key = `${adapter}:${accountId}`
    if (seen.has(key)) continue
    seen.add(key)
    const nickname = typeof rec.nickname === 'string' && rec.nickname.trim() ? rec.nickname.trim() : ''
    result.push({
      adapter,
      accountId,
      label: nickname || accountId,
      connected: rec.connected === true || rec.status === 'online',
    })
  }
  return result
}

function parseSceneCandidates(raw: unknown): SceneCandidateOption[] {
  const obj = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj?.groups) ? obj.groups
      : Array.isArray(obj?.friends) ? obj.friends
        : Array.isArray(obj?.channels) ? obj.channels
          : Array.isArray(obj?.items) ? obj.items
            : []
  const seen = new Set<string>()
  const result: SceneCandidateOption[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const rawId = rec.group_id ?? rec.groupId ?? rec.user_id ?? rec.userId ?? rec.channel_id ?? rec.channelId ?? rec.id
    const id = rawId != null ? String(rawId).trim() : ''
    if (!id || id === '0' || seen.has(id)) continue
    seen.add(id)
    const nameCandidates = [rec.remark, rec.group_name, rec.groupName, rec.nickname, rec.name, rec.title]
    const picked = nameCandidates.find((v): v is string => typeof v === 'string' && v.trim().length > 0)?.trim()
    result.push({ id, name: picked || id })
  }
  return result
}

function parseAvailableTools(raw: unknown): AvailableToolOption[] {
  const obj = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
  const dataObj = obj?.data && typeof obj.data === 'object' ? obj.data as Record<string, unknown> : obj
  const list = Array.isArray(dataObj?.items) ? dataObj.items : Array.isArray(raw) ? raw : []
  const seen = new Set<string>()
  const result: AvailableToolOption[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    if (!name || seen.has(name)) continue
    seen.add(name)
    const description = typeof rec.description === 'string' && rec.description.trim() ? rec.description.trim() : undefined
    const sourceRaw = rec.plugin ?? rec.source
    const source = typeof sourceRaw === 'string' && sourceRaw.trim() ? sourceRaw.trim() : undefined
    result.push({ name, description, source })
  }
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

function resolveTargetBadge(job: PersistentCron): { label: string; unresolved: boolean } | null {
  if (typeof job.target === 'string' && job.target.trim()) {
    return { label: job.target.trim(), unresolved: false }
  }
  if (job.target && typeof job.target === 'object') {
    const display = typeof job.target.display === 'string' && job.target.display.trim()
      ? job.target.display.trim()
      : null
    if (display) return { label: display, unresolved: job.target.resolved === false }
  }
  const raw = job.context?.target
  if (typeof raw === 'string' && raw.trim()) {
    return { label: raw.trim(), unresolved: false }
  }
  if (raw && typeof raw === 'object') {
    const t = raw as PersistentCronTarget
    const platform = t.scene?.platform ?? t.platform
    const sceneType = targetSceneKind(t)
    const sceneId = t.scene?.sceneId ?? t.sceneId
    const parts = [platform, sceneType, sceneId].filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    if (parts.length > 0) return { label: parts.join(' · '), unresolved: false }
  }
  return null
}

function extractTargetFields(job: PersistentCron): { platform: string; accountId: string; sceneType: string; sceneId: string } {
  return readTargetFields(job.context?.target ?? job.target)
}

function PersistentRunStatus({ state, job, now, onViewHistory }: { state?: AssistantJob['state']; job: PersistentCron; now: number; onViewHistory?: (job: PersistentCron) => void }) {
  const i18n = useI18n()
  const lastStatus = state?.lastStatus ?? job.lastStatus
  const failed = lastStatus === 'error'
  const timestamp = state?.nextRunAtMs ?? job.nextExecution
  const next = relativeUntil(timestamp, now, i18n.locale)
  return <div className="console-cron-run-status">
    <div className="console-cron-run-facts">
      <span className="tabular-nums">{i18n.t("下次执行：")}{next ?? (timestamp != null ? new Date(timestamp).toLocaleString(i18n.locale) : '—')}</span>
      {lastStatus ? <Badge variant={failed ? 'destructive' : lastStatus === 'ok' ? 'outline' : 'secondary'}>{failed ? i18n.t("上次执行失败") : lastStatus === 'ok' ? i18n.t("上次执行成功") : lastStatus === 'skipped' ? i18n.t("上次已跳过") : lastStatus}</Badge> : <span>{i18n.t("最近结果：")}{'—'}</span>}
      {state && onViewHistory ? (
        <button
          type="button"
          className="font-medium text-foreground hover:underline"
          onClick={() => onViewHistory(job)}
        >
          {i18n.t("执行详情 →")}
        </button>
      ) : null}
    </div>
    {failed && state?.lastError ? <div className="console-job-error" role="note"><p>{explainJobError(state.lastError, i18n.locale) ?? state.lastError}</p>{explainJobError(state.lastError, i18n.locale) ? <code>{state.lastError}</code> : null}</div> : null}
  </div>
}

export default function SchedulesPage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) return <PageShell className="console-resource-page console-schedule-page">
    <PageHeader
      title={i18n.t("定时任务")}
      description={i18n.t("AI 定时任务与周期调度")}
    />
    <Alert><AlertDescription>{i18n.t("请连接 Host 后读取任务。")}</AlertDescription></Alert>
  </PageShell>
  return <SchedulesPageSession key={scope} connectionScope={scope} />
}

function SchedulesPageSession({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const fieldId = useId()
  const readSequence = useRef(0)
  const jobRead = useRef<AbortController | null>(null)
  useEffect(() => () => { readSequence.current++; jobRead.current?.abort() }, [])
  const [memoryCrons, setMemoryCrons] = useState<MemoryCron[]>([])
  const [persistentCrons, setPersistentCrons] = useState<PersistentCron[]>([])
  const [availableAgents, setAvailableAgents] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingJob, setEditingJob] = useState<PersistentCron | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [form, setForm] = useState<CronFormState>(EMPTY_FORM)
  const [visual, setVisual] = useState<VisualScheduleState>(createDefaultVisual)
  const [developerMode] = useDeveloperMode()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])
  const [persistentAvailable, setPersistentAvailable] = useState(false)
  // Why the Host has no schedule engine; undefined until the status read answers.
  const [scheduleOff, setScheduleOff] = useState<{ reason: string } | null | undefined>(undefined)
  const [jobStates, setJobStates] = useState<Map<string, AssistantJob['state']>>(() => new Map())
  const [cronValidation, setCronValidation] = useState<{ expression: string; valid: boolean; error?: string } | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [activeTab, setActiveTab] = useState('tasks')
  const [historyFilter, setHistoryFilter] = useState<{ jobId: string; label?: string; actionKind?: string } | null>(null)

  // Modal async options: endpoints (Level 1), scene candidates (Level 3), tools (multi-select)
  const [endpoints, setEndpoints] = useState<DeliveryEndpointOption[]>([])
  const [endpointsLoading, setEndpointsLoading] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)

  const [sceneCandidates, setSceneCandidates] = useState<SceneCandidateOption[]>([])
  const [scenesLoading, setScenesLoading] = useState(false)
  const [sceneMenuOpen, setSceneMenuOpen] = useState(false)

  const [availableTools, setAvailableTools] = useState<AvailableToolOption[]>([])
  const [toolsLoading, setToolsLoading] = useState(false)
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false)
  const [toolSearch, setToolSearch] = useState('')
  const [singleToolMenuOpen, setSingleToolMenuOpen] = useState(false)

  const toast = useToast()
  const toastError = toast.error
  const access = useConsoleAccess()
  const readOnly = !hasConsolePermission('ops.schedule.write', access)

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
        agents?: string[]
        capabilities?: { persistent?: boolean }
      }
      const data = await requestConsole<ScheduleListResponse>({ type: CONSOLE_RPC.SCHEDULE_LIST })
      if (!current()) return
      setPersistentAvailable(data.capabilities?.persistent === true)
      setMemoryCrons(data.memory ?? [])
      setPersistentCrons(data.persistent ?? [])
      setAvailableAgents(Array.isArray(data.agents) ? data.agents.filter((a): a is string => typeof a === 'string' && a.trim().length > 0) : [])
      setJobStates(new Map())
      setError(null)
      // Run status lives in the schedule status API; without it the list simply shows no enrichment.
      void apiFetch((CONSOLE_REST as Record<string, string>).SCHEDULES ?? '/api/schedules', { signal: controller.signal, cache: 'no-store' })
        .then(async (res) => (res.ok ? validateAssistantJobs(await res.json(), i18n.locale) : null))
        .catch(() => null)
        .then((status) => {
          if (!current()) return
          setJobStates(new Map((status?.jobs ?? []).map((job) => [job.id, job.state])))
          setScheduleOff(featureDisabledState(status, i18n.locale))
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

  // Fetch endpoints & tools when Add / Edit modal opens
  useEffect(() => {
    if (!editorOpen || !isInboxCacheScopeActive(connectionScope)) return
    let active = true
    setEndpointsLoading(true)
    void requestConsole<{ endpoints?: unknown[] }>({ type: ENDPOINT_RPC.LIST })
      .then((res) => { if (active && isInboxCacheScopeActive(connectionScope)) setEndpoints(parseEndpointOptions(res)) })
      .catch(() => { if (active && isInboxCacheScopeActive(connectionScope)) setEndpoints([]) })
      .finally(() => { if (active && isInboxCacheScopeActive(connectionScope)) setEndpointsLoading(false) })

    setToolsLoading(true)
    void apiFetch(`${CONSOLE_REST.INTROSPECTION}/tools?page=1&pageSize=200`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? parseAvailableTools(await res.json()) : []))
      .catch(() => [] as AvailableToolOption[])
      .then((list) => { if (active && isInboxCacheScopeActive(connectionScope)) setAvailableTools(list) })
      .finally(() => { if (active && isInboxCacheScopeActive(connectionScope)) setToolsLoading(false) })

    return () => { active = false }
  }, [editorOpen, connectionScope])

  // Level 3 cascade: fetch candidate scenes when both account (Level 1) and sceneType (Level 2) are selected
  useEffect(() => {
    if (!editorOpen || !isInboxCacheScopeActive(connectionScope)) return
    const adapter = form.platform.trim()
    const endpointKey = form.accountId.trim()
    const sceneType = form.sceneType.trim()
    if (!adapter || !endpointKey || !['group', 'private', 'channel'].includes(sceneType)) {
      setSceneCandidates([])
      setScenesLoading(false)
      return
    }
    let active = true
    setScenesLoading(true)
    const rpcType = sceneType === 'group'
      ? ENDPOINT_RPC.GROUPS
      : sceneType === 'private'
        ? ENDPOINT_RPC.FRIENDS
        : ENDPOINT_RPC.CHANNELS
    void requestConsole<unknown>({ type: rpcType, adapter, endpointKey })
      .then((res) => { if (active && isInboxCacheScopeActive(connectionScope)) setSceneCandidates(parseSceneCandidates(res)) })
      .catch(() => { if (active && isInboxCacheScopeActive(connectionScope)) setSceneCandidates([]) })
      .finally(() => { if (active && isInboxCacheScopeActive(connectionScope)) setScenesLoading(false) })
    return () => { active = false }
  }, [editorOpen, form.platform, form.accountId, form.sceneType, connectionScope])

  useEffect(() => {
    setCronValidation(null)
    if (!isInboxCacheScopeActive(connectionScope) || !editorOpen || !form.cronExpression.trim()) return
    let active = true
    const expression = form.cronExpression.trim()
    const timer = setTimeout(() => {
      if (!active || !isInboxCacheScopeActive(connectionScope)) return
      void requestConsole<{ valid: boolean; error?: string }>({ type: 'schedule:validate', cronExpression: expression })
        .then((result) => { if (active && isInboxCacheScopeActive(connectionScope)) setCronValidation({ expression, ...result }) })
        .catch(() => { if (active && isInboxCacheScopeActive(connectionScope)) setCronValidation({ expression, valid: false, error: i18n.t("无法校验表达式，请检查连接后重试。") }) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [editorOpen, form.cronExpression, connectionScope])

  const validCron = cronValidation?.valid === true && cronValidation.expression === form.cronExpression.trim()

  const closeModalDropdowns = () => {
    setAccountMenuOpen(false)
    setSceneMenuOpen(false)
    setToolsMenuOpen(false)
    setSingleToolMenuOpen(false)
    setToolSearch('')
  }

  const updateVisual = (patch: Partial<VisualScheduleState>) => {
    setVisual((prev) => {
      const next: VisualScheduleState = { ...prev, ...patch }
      const built = buildCronFromVisual(next, form.cronExpression, form.scheduleKind)
      setForm((prevForm) => ({
        ...prevForm,
        cronExpression: built.cronExpression,
        scheduleKind: built.scheduleKind,
      }))
      return next
    })
  }

  const toggleWeekday = (day: number) => {
    setVisual((prev) => {
      const exists = prev.weekdays.includes(day)
      if (exists && prev.weekdays.length <= 1) return prev
      const nextDays = exists ? prev.weekdays.filter((d) => d !== day) : [...prev.weekdays, day]
      const next: VisualScheduleState = { ...prev, frequency: 'weekly', weekdays: nextDays }
      const built = buildCronFromVisual(next, form.cronExpression, form.scheduleKind)
      setForm((prevForm) => ({
        ...prevForm,
        cronExpression: built.cronExpression,
        scheduleKind: built.scheduleKind,
      }))
      return next
    })
  }

  /** Editing starts a new write: not while another is in flight or unknown; a settled receipt closes. */
  const startEditing = () => {
    if (busy) return false
    receipt.reset()
    return true
  }

  const openAddDialog = () => {
    if (!startEditing()) return
    setEditingJob(null)
    setForm(EMPTY_FORM)
    setVisual(createDefaultVisual())
    setAdvancedOpen(false)
    closeModalDropdowns()
    setEditorOpen(true)
  }

  const openAddDialogWithTemplate = (templateId: string) => {
    if (!startEditing()) return
    const draft = buildTemplateFormDraft(templateId, i18n.locale)
    if (!draft) {
      openAddDialog()
      return
    }
    setEditingJob(null)
    setForm({
      ...EMPTY_FORM,
      actionKind: draft.actionKind,
      scheduleKind: draft.scheduleKind,
      label: draft.label,
      cronExpression: draft.cronExpression,
      prompt: draft.prompt,
    })
    setVisual(draft.visual)
    setAdvancedOpen(false)
    closeModalDropdowns()
    setEditorOpen(true)
  }

  const openEditDialog = (job: PersistentCron) => {
    if (!startEditing()) return
    const target = extractTargetFields(job)
    const kind = resolveJobActionKind(job)
    const scheduleKind = resolveJobScheduleKind(job)
    const parsedVisual = parseCronToVisual(job.cronExpression, scheduleKind)
    const headersText = job.webhook?.headers && Object.keys(job.webhook.headers).length > 0
      ? JSON.stringify(job.webhook.headers, null, 2)
      : ''
    const webhookBody = job.webhook?.body ?? ''
    const toolsList = Array.isArray(job.tools) ? job.tools.filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : []
    setEditingJob(job)
    setForm({
      actionKind: kind,
      scheduleKind: resolveJobScheduleKind(job),
      label: job.label && job.label !== job.id ? job.label : '',
      cronExpression: job.cronExpression,
      prompt: job.prompt ?? '',
      template: job.template ?? '',
      tool: job.tool ?? '',
      toolArgsText: job.toolArgs && Object.keys(job.toolArgs).length > 0 ? JSON.stringify(job.toolArgs, null, 2) : '',
      webhookMethod: job.webhook?.method ?? 'POST',
      webhookUrl: job.webhook?.url ?? '',
      webhookHeadersText: headersText,
      webhookBody,
      agent: job.agent ?? '',
      tools: toolsList,
      platform: target.platform,
      accountId: target.accountId,
      sceneType: target.sceneType || 'group',
      sceneId: target.sceneId,
    })
    setVisual(parsedVisual)
    setAdvancedOpen(Boolean(
      kind === 'tool'
      || kind === 'webhook'
      || job.agent
      || toolsList.length > 0
      || (scheduleKind !== 'solar' && scheduleKind !== 'workday'),
    ))
    closeModalDropdowns()
    setEditorOpen(true)
  }

  const toggleTool = (name: string) => {
    const clean = name.trim()
    if (!clean) return
    setForm((prev) => ({
      ...prev,
      tools: prev.tools.includes(clean)
        ? prev.tools.filter((t) => t !== clean)
        : [...prev.tools, clean],
    }))
  }

  const addCustomTool = (name: string) => {
    const clean = name.trim()
    if (!clean) return
    setForm((prev) => (prev.tools.includes(clean) ? prev : { ...prev, tools: [...prev.tools, clean] }))
    setToolSearch('')
  }

  const selectAccount = (option: DeliveryEndpointOption | null) => {
    if (!option) {
      setForm((prev) => ({ ...prev, platform: '', accountId: '', sceneId: '' }))
      setAccountMenuOpen(false)
      setSceneMenuOpen(false)
      return
    }
    setForm((prev) => {
      const switched = prev.platform !== option.adapter || prev.accountId !== option.accountId
      return {
        ...prev,
        platform: option.adapter,
        accountId: option.accountId,
        sceneId: switched ? '' : prev.sceneId,
      }
    })
    setAccountMenuOpen(false)
  }

  const toolArgsParsed = parseJsonObject(form.toolArgsText)
  const webhookHeadersParsed = parseJsonObject(form.webhookHeadersText)
  const webhookUrlValid = /^https?:\/\/.+/.test(form.webhookUrl.trim())

  const canSubmit = validCron && (
    form.actionKind === 'agent'
      ? form.prompt.trim().length > 0
      : form.actionKind === 'template'
        ? form.template.trim().length > 0
        : form.actionKind === 'tool'
          ? form.tool.trim().length > 0 && toolArgsParsed.ok
          : webhookUrlValid && webhookHeadersParsed.ok
  )

  /** The `schedule:add` / `schedule:update` request for the editor's current form. */
  const buildSaveRequest = (): { type: string } & Record<string, unknown> => {
    const deliveryTarget = buildDeliveryTarget(
      { platform: form.platform, accountId: form.accountId, sceneType: form.sceneType, sceneId: form.sceneId },
      editingJob ? (editingJob.context?.target ?? editingJob.target) : undefined,
    )
    const deliveryPayload = deliveryTarget ? { context: { target: deliveryTarget } } : {}

    let modePayload: Record<string, unknown>
    if (form.actionKind === 'template') {
      modePayload = {
        actionKind: 'template',
        template: form.template.trim(),
      }
    } else if (form.actionKind === 'tool') {
      modePayload = {
        actionKind: 'tool',
        tool: form.tool.trim(),
        ...(toolArgsParsed.ok && toolArgsParsed.value && Object.keys(toolArgsParsed.value).length > 0
          ? { toolArgs: toolArgsParsed.value }
          : {}),
      }
    } else if (form.actionKind === 'webhook') {
      const rawHeaders = webhookHeadersParsed.ok ? webhookHeadersParsed.value : undefined
      const headers = rawHeaders && Object.keys(rawHeaders).length > 0
        ? Object.fromEntries(Object.entries(rawHeaders).map(([k, v]) => [k, String(v)]))
        : undefined
      const body = form.webhookMethod !== 'GET' && form.webhookBody.trim() ? form.webhookBody : undefined
      modePayload = {
        actionKind: 'webhook',
        webhook: {
          url: form.webhookUrl.trim(),
          method: form.webhookMethod,
          ...(headers ? { headers } : {}),
          ...(body !== undefined ? { body } : {}),
        },
      }
    } else {
      const shouldSendTools = form.tools.length > 0 || (editingJob != null && Array.isArray(editingJob.tools) && editingJob.tools.length > 0)
      modePayload = {
        ...(editingJob && editingJob.actionKind && editingJob.actionKind !== 'agent' ? { actionKind: 'agent' } : {}),
        prompt: form.prompt.trim(),
        ...(form.agent.trim() ? { agent: form.agent.trim() } : {}),
        ...(shouldSendTools ? { tools: form.tools } : {}),
      }
    }

    const shouldSendScheduleKind = form.scheduleKind !== 'solar'
      || (editingJob != null && resolveJobScheduleKind(editingJob) !== 'solar')

    const payload: { type: string } & Record<string, unknown> = {
      type: editingJob ? 'schedule:update' : 'schedule:add',
      ...(editingJob ? { id: editingJob.id } : {}),
      cronExpression: form.cronExpression.trim(),
      ...(shouldSendScheduleKind ? { scheduleKind: form.scheduleKind } : {}),
      ...modePayload,
      label: form.label,
      ...deliveryPayload,
    }
    return payload
  }

  const readPersistent = async () => (await requestConsole<{ persistent?: PersistentCron[] }>({ type: CONSOLE_RPC.SCHEDULE_LIST })).persistent ?? []
  /** The persistent jobs for a check, or null when the Host's schedule engine is not wired right now (its empty list proves nothing). */
  const readJobsForCheck = async () => {
    const data = await requestConsole<{ persistent?: PersistentCron[]; capabilities?: { persistent?: boolean } }>({ type: CONSOLE_RPC.SCHEDULE_LIST })
    return data.capabilities?.persistent === true && Array.isArray(data.persistent) ? data.persistent : null
  }
  const checkWrite = async (plan: object, write: ScheduleWrite): Promise<{ applied?: boolean; message?: string }> => {
    if (write.kind === 'run') {
      const runs = await readManualRunIds(write.id).catch(() => null)
      const applied = scheduleRunApplied({ id: write.id, knownRunIds: RUN_BASELINES.get(plan), heartbeat: write.heartbeat }, { runs })
      return applied === undefined
        ? { message: write.heartbeat && RUN_BASELINES.get(plan) && runs
          ? i18n.t('没有新的执行记录；心跳任务没有待办时会直接跳过、不留记录，无法确认。请到「执行记录」或日志查看。')
          : i18n.t('读不到这个任务的执行记录，还不能确认是否已执行。请稍后再核对，或到「执行记录」查看。') }
        : { applied, ...(applied ? {} : { message: i18n.t('没有找到这次手动执行的记录。') }) }
    }
    const jobs = await readJobsForCheck()
    if (!jobs) return { message: i18n.t('调度服务暂时读不到任务列表，还不能确认。请稍后再核对。') }
    const applied = write.kind === 'save'
      ? write.before ? scheduleUpdateApplied(write.request, write.before, jobs) : scheduleAddApplied(write.request, write.knownIds, jobs)
      : write.kind === 'remove' ? scheduleRemoveApplied(write.id, jobs) : scheduleToggleApplied(write.id, write.enabled, jobs)
    if (applied === undefined) return { message: i18n.t('能读到的内容都已是新值，但有些内容 Host 不回读（如敏感请求头、被改写的日历 Cron），无法确认。请打开任务查看；刷新页面可关闭这张回执。') }
    if (applied) return { applied }
    const message = write.kind === 'save'
      ? write.before ? i18n.t('任务没有改成提交的内容。') : i18n.t('没有找到这次新建的任务。')
      : write.kind === 'remove' ? i18n.t('任务仍在列表中。')
        : write.enabled ? i18n.t('任务仍是暂停状态。') : i18n.t('任务仍在运行。')
    return { applied, message }
  }
  const readManualRunIds = async (jobId: string) => {
    const response = await apiFetch(executionQuery(jobId), { cache: 'no-store', signal: AbortSignal.timeout(8_000) })
    if (!response.ok) return null
    return readExecutionPage(await response.json(), jobId, i18n.locale).runs.map(run => ({ runId: run.runId, jobId: run.jobId, source: run.source }))
  }
  const jobName = (job: { label?: string; id: string }) => job.label || job.id
  const nextRunMessage = (job: PersistentCron | undefined) => (typeof job?.nextExecution === 'number'
    ? i18n.t('下次执行：{0}（按保存后的规则计算）', [i18n.date(job.nextExecution, { dateStyle: 'medium', timeStyle: 'short' })])
    : undefined)

  // Every write goes through one receipt (Console 重构规范 §8): while it is in flight or its outcome is
  // unknown no other write starts, and an unknown outcome only offers a read-only check, never a replay
  // (a replayed schedule:add creates a second job, a replayed schedule:run runs the job twice).
  const receipt = useActionReceipt({
    persistKey: `schedules:${connectionScope}`,
    submit: async (plan) => {
      const write = plan.payload as ScheduleWrite
      SENT_AT.set(plan, Date.now())
      if (write.kind === 'save') {
        const reply = await requestConsole<{ job?: { id?: unknown } }>(write.request)
        const id = typeof reply?.job?.id === 'string' ? reply.job.id : typeof write.request.id === 'string' ? write.request.id : null
        const stored = id ? (await readPersistent().catch(() => [] as PersistentCron[])).find(job => job.id === id) : undefined
        return { status: 'saved', apply: outcomeFromScheduleWrite(), ...(nextRunMessage(stored) ? { message: nextRunMessage(stored) } : {}) }
      }
      if (write.kind === 'run') {
        // The runs listed before the request: after an unknown outcome a new manual run proves it was sent.
        const known = await readManualRunIds(write.id).catch(() => null)
        RUN_BASELINES.set(plan, known ? known.map(run => run.runId) : null)
        await requestConsole({ type: 'schedule:run', id: write.id })
        return { status: 'saved', message: i18n.t('已开始执行一次，不影响原有的定时规则。结果见「执行记录」。') }
      }
      if (write.kind === 'remove') {
        await requestConsole({ type: 'schedule:remove', id: write.id })
        return { status: 'saved', apply: outcomeFromScheduleWrite() }
      }
      await requestConsole({ type: write.enabled ? 'schedule:resume' : 'schedule:pause', id: write.id })
      return { status: 'saved', apply: outcomeFromScheduleWrite() }
    },
    verify: async (plan) => {
      const write = plan.payload as ScheduleWrite
      const verdict = await checkWrite(plan, write)
      if (verdict.applied === true) return { applied: true, ...(write.kind === 'run' ? {} : { apply: outcomeFromScheduleWrite() }) }
      // A 504 / timeout only says the answer did not arrive in time: the write may still land. Shortly
      // after sending, 「not there yet」 is not 「not applied」, so it stays unknown (no new write).
      if (verdict.applied === false && Date.now() - (SENT_AT.get(plan) ?? 0) < VERIFY_GRACE_MS) {
        return { applied: undefined, message: i18n.t('还没有看到这次修改，请求可能仍在处理。请过一会儿再核对，不要重新提交。') }
      }
      return verdict
    },
    onSettled: (state) => {
      if (!isInboxCacheScopeActive(connectionScope)) return
      if ((state.plan?.payload as ScheduleWrite | undefined)?.kind === 'save') {
        setEditorOpen(false)
        setEditingJob(null)
        setForm(EMPTY_FORM)
        setVisual(createDefaultVisual())
        setAdvancedOpen(false)
        closeModalDropdowns()
      }
      void fetchCrons()
    },
  })
  const busy = receiptBlocksActions(receipt.state)
  const receiptWrite = receipt.state.phase === 'idle' ? undefined : receipt.state.plan?.payload as ScheduleWrite | undefined
  const submittingWrite = receipt.state.phase === 'submitting' ? receiptWrite : undefined
  const writesAllowed = isInboxCacheScopeActive(connectionScope) && persistentAvailable && !readOnly && !busy

  const handleSave = () => {
    if (!writesAllowed || !canSubmit) return
    const request = buildSaveRequest()
    const name = form.label.trim() || i18n.t('未命名任务')
    receipt.prepare({
      title: editingJob ? i18n.t('保存定时任务 {0}', [jobName(editingJob)]) : i18n.t('新建定时任务 {0}', [name]),
      payload: editingJob
        ? { kind: 'save', request, before: { cronExpression: editingJob.cronExpression } }
        : { kind: 'save', request, knownIds: persistentCrons.map(job => job.id) },
    })
    // Pressing 保存 / 创建 is the confirmation: the receipt shows the answer in the dialog.
    receipt.confirm()
  }

  const handleRunNow = (job: PersistentCron) => {
    if (!writesAllowed) return
    receipt.prepare({
      title: i18n.t('立即执行定时任务 {0}', [jobName(job)]),
      payload: { kind: 'run', id: job.id, ...(job.actionKind === 'heartbeat' ? { heartbeat: true } : {}) },
    })
    receipt.confirm()
  }

  const [dryRunJob, setDryRunJob] = useState<PersistentCron | null>(null)
  const [dryRunState, setDryRunState] = useState<{
    loading: boolean
    result: ScheduleDryRunResult | null
    error: string | null
  }>({ loading: false, result: null, error: null })
  const dryRunRequestIdRef = useRef(0)

  const closeDryRunDialog = () => {
    dryRunRequestIdRef.current += 1
    setDryRunJob(null)
    setDryRunState({ loading: false, result: null, error: null })
  }

  const handleDryRun = async (job: PersistentCron) => {
    if (!isInboxCacheScopeActive(connectionScope) || !persistentAvailable || readOnly) return
    const reqId = ++dryRunRequestIdRef.current
    setDryRunJob(job)
    setDryRunState({ loading: true, result: null, error: null })
    try {
      const raw = await requestConsole<unknown>(buildScheduleDryRunRequest(job.id))
      if (dryRunRequestIdRef.current !== reqId) return
      const parsed = readScheduleDryRunResult(raw, i18n.locale)
      if (!parsed.ok) {
        setDryRunState({ loading: false, result: null, error: parsed.error })
      } else {
        setDryRunState({ loading: false, result: parsed.result, error: null })
      }
    } catch (caught) {
      if (dryRunRequestIdRef.current !== reqId) return
      setDryRunState({
        loading: false,
        result: null,
        error: explainScheduleDryRunError(caught, i18n.locale),
      })
    }
  }

  const handleDelete = (job: PersistentCron) => {
    if (!writesAllowed) return
    receipt.prepare({
      title: i18n.t('删除定时任务 {0}', [jobName(job)]),
      changes: [i18n.t('任务从调度中移除，不会再按时执行'), i18n.t('删除不可撤销；需要时重新新建')],
      danger: true,
      confirmLabel: i18n.t('删除'),
      payload: { kind: 'remove', id: job.id },
    })
  }

  const handleToggle = (job: PersistentCron) => {
    if (!writesAllowed) return
    receipt.prepare({
      title: job.enabled ? i18n.t('暂停定时任务 {0}', [jobName(job)]) : i18n.t('恢复定时任务 {0}', [jobName(job)]),
      payload: { kind: 'toggle', id: job.id, enabled: !job.enabled },
    })
    receipt.confirm()
  }

  const totalCount = persistentCrons.length + memoryCrons.length
  const runningCount = persistentCrons.filter(j => j.enabled).length + memoryCrons.filter(c => c.running).length
  const pausedCount = persistentCrons.filter(j => !j.enabled).length + memoryCrons.filter(c => !c.running).length
  const errorCount =
    persistentCrons.filter(j => (jobStates.get(j.id)?.lastStatus ?? j.lastStatus) === 'error').length
    + memoryCrons.filter(c => c.lastStatus === 'failed' || c.lastStatus === 'error').length

  const kpiCards = [
    { label: i18n.t("总任务数"), value: totalCount, icon: Clock, tone: 'coral' as const },
    { label: i18n.t("运行中"), value: runningCount, icon: PlayCircle, tone: 'active' as const },
    { label: i18n.t("已暂停"), value: pausedCount, icon: PauseCircle, tone: 'amber' as const },
    { label: i18n.t("最近异常"), value: errorCount, icon: AlertTriangle, tone: errorCount > 0 ? 'destructive' as const : 'rose-muted' as const },
  ]

  const query = search.trim().toLocaleLowerCase()
  const visiblePersistentCrons = persistentCrons.filter(job =>
    (!query || [job.label, job.prompt, job.template, job.tool, job.webhook?.url, job.id, job.cronExpression, job.agent].some(value => value?.toLocaleLowerCase().includes(query)))
    && (statusFilter === 'all' || statusFilter === 'enabled' && job.enabled
      || statusFilter === 'paused' && !job.enabled || statusFilter === 'error' && (jobStates.get(job.id)?.lastStatus ?? job.lastStatus) === 'error'))
  const visibleMemoryCrons = memoryCrons.filter(cron =>
    (!query || [cron.displayName, cron.title, cron.description, cron.plugin, cron.id, cron.expression].some(value => value?.toLocaleLowerCase().includes(query)))
    && (statusFilter === 'all' || statusFilter === 'enabled' && cron.running || statusFilter === 'paused' && !cron.running
      || statusFilter === 'error' && (cron.lastStatus === 'failed' || cron.lastStatus === 'error')))

  // The receipt stays next to what it acts on: in the editor while it is open, else on the job's
  // row, else (a new job, a deleted one, a filtered-out row) under the page header.
  const receiptInDialog = editorOpen && persistentAvailable && !readOnly && receiptWrite?.kind === 'save'
  const receiptJobId = receiptWrite ? (receiptWrite.kind === 'save' ? (typeof receiptWrite.request.id === 'string' ? receiptWrite.request.id : null) : receiptWrite.id) : null
  const receiptRowId = !receiptInDialog && receiptJobId && activeTab === 'tasks' && !loading && !error && visiblePersistentCrons.some(job => job.id === receiptJobId) ? receiptJobId : null
  const receiptOnPage = receipt.state.phase !== 'idle' && !receiptInDialog && !receiptRowId

  const formPreview = previewCronExpression(form.cronExpression, i18n.locale, form.scheduleKind)

  // Group endpoints by adapter platform
  const groupedEndpoints = (() => {
    const map = new Map<string, DeliveryEndpointOption[]>()
    for (const ep of endpoints) {
      const list = map.get(ep.adapter) ?? []
      list.push(ep)
      map.set(ep.adapter, list)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  })()

  const selectedEndpoint = endpoints.find(
    (ep) => ep.adapter === form.platform && ep.accountId === form.accountId,
  )

  const sceneQuery = form.sceneId.trim().toLocaleLowerCase()
  const filteredSceneCandidates = sceneCandidates.filter(
    (item) => !sceneQuery || item.name.toLocaleLowerCase().includes(sceneQuery) || item.id.toLocaleLowerCase().includes(sceneQuery),
  )

  const trimmedToolSearch = toolSearch.trim()
  const lowerToolSearch = trimmedToolSearch.toLocaleLowerCase()
  const filteredTools = availableTools.filter(
    (tool) => !lowerToolSearch
      || tool.name.toLocaleLowerCase().includes(lowerToolSearch)
      || (tool.description?.toLocaleLowerCase().includes(lowerToolSearch) ?? false)
      || (tool.source?.toLocaleLowerCase().includes(lowerToolSearch) ?? false),
  )
  const canAddCustomTool = trimmedToolSearch.length > 0
    && !availableTools.some((t) => t.name === trimmedToolSearch)
    && !form.tools.includes(trimmedToolSearch)

  const singleToolQuery = form.tool.trim().toLocaleLowerCase()
  const filteredSingleTools = availableTools.filter(
    (tool) => !singleToolQuery
      || tool.name.toLocaleLowerCase().includes(singleToolQuery)
      || (tool.description?.toLocaleLowerCase().includes(singleToolQuery) ?? false),
  )

  if (!isInboxCacheScopeActive(connectionScope)) return null

  const aiGuide = scheduleAiGuide(scheduleOff, i18n.locale)
  const aiGuideAction = !readOnly && !persistentAvailable && aiGuide.action ? (
    <Button size="sm" asChild>
      <Link to={aiGuide.action.to}>{aiGuide.action.label}</Link>
    </Button>
  ) : undefined

  return (
    <PageShell className="console-resource-page console-schedule-page">
      {/* Header */}
      <PageHeader
        title={i18n.t("定时任务")}
        description={i18n.t("AI 定时任务与周期调度")}
        actions={
          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  asChild
                  className="console-glass-pill h-[var(--console-control-height-compact)] w-[var(--console-control-height-compact)] rounded-full p-0"
                  aria-label={i18n.t("调度日志")}
                >
                  <Link to="/logs?q=schedule" title={i18n.t("调度日志")}>
                    <Activity className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">{i18n.t("调度日志")}</span>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{i18n.t("调度日志")}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="console-glass-pill h-[var(--console-control-height-compact)] w-[var(--console-control-height-compact)] rounded-full p-0"
                  aria-label={i18n.t("刷新")}
                  title={i18n.t("刷新")}
                  onClick={() => { setLoading(true); void fetchCrons() }}
                >
                  <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden="true" />
                  <span className="sr-only">{i18n.t("刷新")}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{i18n.t("刷新")}</TooltipContent>
            </Tooltip>

            {!readOnly && persistentAvailable && !loading && !error && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="h-[var(--console-control-height-compact)] gap-1.5 px-3.5 text-sm font-medium"
                disabled={busy}
                onClick={openAddDialog}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{i18n.t("新建任务")}</span>
              </Button>
            )}
          </div>
        }
      />

      {receiptOnPage ? <ActionReceipt controller={receipt} /> : null}

      {/* 4 KPI Summary Cards — hidden when 0 tasks to keep empty state crisp and focused */}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-[88px] rounded-[var(--console-card-radius)]" />)}
        </div>
      ) : !error && (persistentCrons.length > 0 || memoryCrons.length > 0) ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label={i18n.t("定时任务概览")}>
          {kpiCards.map((item) => {
            const Icon = item.icon
            const iconBoxClass = item.tone === 'coral'
              ? 'bg-[hsl(var(--console-primary-soft))] text-[hsl(var(--console-brand-text))]'
              : item.tone === 'active'
                ? 'bg-[hsl(var(--console-ok-bg))] text-[hsl(var(--console-ok))]'
                : item.tone === 'amber'
                  ? 'bg-[hsl(var(--console-warn-bg))] text-[hsl(var(--console-warn))]'
                  : 'bg-[hsl(var(--console-danger-bg))] text-[hsl(var(--console-danger))]'
            const valueClass = item.tone === 'destructive'
              ? 'text-2xl font-semibold tracking-tight tabular-nums text-destructive'
              : 'text-2xl font-semibold tracking-tight tabular-nums text-foreground'
            return (
              <div
                key={item.label}
                className="console-glass-card relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-[var(--console-card-radius)] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-muted-foreground">{item.label}</span>
                  <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${iconBoxClass}`}>
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
                <strong className={valueClass}>{item.value}</strong>
              </div>
            )
          })}
        </div>
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab} defaultValue="tasks" className="space-y-4">
        <PageTabs
          ariaLabel={i18n.t('定时任务视图')}
          value={activeTab}
          onChange={setActiveTab}
          items={[
            { id: 'tasks', label: i18n.t('定时任务'), count: persistentCrons.length + memoryCrons.length },
            { id: 'history', label: i18n.t('执行记录') },
          ]}
        />
        {activeTab === 'tasks' && !loading && !error && (persistentCrons.length > 0 || memoryCrons.length > 0) && (
          <div className="console-cron-filters">
            <div className="console-cron-search">
              <Search aria-hidden="true" />
              <Input
                type="search"
                aria-label={i18n.t("搜索定时任务")}
                placeholder={i18n.t("搜索任务内容或名称…")}
                value={search}
                onChange={event => setSearch(event.target.value)}
                className="pl-9"
              />
            </div>
            <SelectField
              aria-label={i18n.t("任务状态")}
              className="w-full sm:w-auto"
              value={statusFilter}
              onValueChange={setStatusFilter}
              options={[
                { value: 'all', label: i18n.t("全部状态") },
                { value: 'enabled', label: i18n.t("已启用") },
                { value: 'paused', label: i18n.t("已暂停或停止") },
                { value: 'error', label: i18n.t("执行失败") },
              ]}
            />
          </div>
        )}

        <TabsContent value="history" className="space-y-3">
          {historyFilter && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span>{i18n.t("当前筛选任务：")}<strong className="font-medium text-foreground">{historyFilter.label || historyFilter.jobId}</strong></span>
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setHistoryFilter(null)}>
                {i18n.t("查看全部记录")}
              </Button>
            </div>
          )}
          <ScheduleExecutions
            key={`${connectionScope}:${historyFilter?.jobId ?? 'all'}`}
            jobId={historyFilter?.jobId}
            label={historyFilter?.label}
            actionKind={historyFilter?.actionKind}
            connectionScope={connectionScope}
          />
        </TabsContent>

        <TabsContent value="tasks" className="space-y-5">
          {loading ? (
            <div className="grid grid-cols-1 gap-4">
              {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-32 rounded-[var(--console-card-radius)]" />)}
            </div>
          ) : error ? (
            <ScheduleReadFailure error={error} onRetry={() => { setError(null); setLoading(true); void fetchCrons() }} />
          ) : (
            <>
              {!readOnly && !persistentAvailable && (persistentCrons.length > 0 || memoryCrons.length > 0) && (
                <Alert>
                  <AlertDescription>
                    {i18n.t("定时任务由 AI 执行，现在还不能新建或修改；插件自带的任务仍可查看。")}
                  </AlertDescription>
                </Alert>
              )}

              {persistentCrons.length === 0 && memoryCrons.length === 0 ? (
                <EmptyState
                  icon={Clock}
                  title={i18n.t("还没有定时任务")}
                  description={
                    readOnly
                      ? i18n.t("当前身份只能查看实例中已存在的任务")
                      : persistentAvailable
                        ? i18n.t("设定好执行时间与内容，到点后机器人会自动执行并发送到指定聊天。")
                        : aiGuide.description
                  }
                  action={
                    !readOnly && persistentAvailable ? (
                      <Button size="sm" className="gap-1.5" onClick={openAddDialog}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>{i18n.t("新建定时任务")}</span>
                      </Button>
                    ) : aiGuideAction
                  }
                  footer={
                    !readOnly && persistentAvailable ? (
                      <>
                        <span className="text-xs text-muted-foreground">{i18n.t("常用模板：")}</span>
                        {SCHEDULE_TEMPLATES.map((tpl) => (
                          <Button
                            key={tpl.id}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 rounded-md px-2.5 text-xs"
                            onClick={() => openAddDialogWithTemplate(tpl.id)}
                          >
                            {i18n.t(tpl.pillLabelKey)}
                          </Button>
                        ))}
                      </>
                    ) : undefined
                  }
                />
              ) : (
              <>
              <section aria-labelledby="persistent-crons-title">
                <div className="console-resource-section-heading flex items-center gap-2 mb-3">
                  <Timer className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 id="persistent-crons-title" className="text-sm font-semibold tracking-tight">{i18n.t("AI 定时任务")}</h2>
                  <Badge variant="secondary" className="tabular-nums">{visiblePersistentCrons.length}</Badge>
                </div>
                {persistentCrons.length === 0 ? (
                  <EmptyState
                    compact
                    icon={Clock}
                    title={i18n.t("暂无 AI 定时任务")}
                    description={readOnly ? i18n.t("当前身份只能查看实例中已存在的任务") : persistentAvailable ? i18n.t("点击「新建任务」添加一个定时 AI 任务") : aiGuide.description}
                    action={aiGuideAction}
                  />
                ) : visiblePersistentCrons.length === 0 ? (
                  <EmptyState compact icon={Search} title={i18n.t("没有匹配的任务")} />
                ) : (
                  <div className="console-resource-list console-schedule-list">
                    {visiblePersistentCrons.map((job) => {
                      const isExpanded = expandedId === job.id
                      const detailsId = `cron-details-${encodeURIComponent(job.id)}`
                      const label = job.label && job.label !== job.id ? job.label : null
                      const kind = resolveJobActionKind(job)
                      const scheduleKind = resolveJobScheduleKind(job)
                      const scheduleKindMeta = SCHEDULE_KIND_OPTIONS.find((opt) => opt.value === scheduleKind)
                      const modeMeta = ACTION_MODES.find((m) => m.kind === kind) ?? ACTION_MODES[0]
                      const previewText = resolveJobPreview(job)
                      const targetBadge = resolveTargetBadge(job)
                      const toolsCount = Array.isArray(job.tools) ? job.tools.length : 0
                      const isRunningNow = submittingWrite?.kind === 'run' && submittingWrite.id === job.id
                      const actionBusy = busy
                      return (
                        <Card key={job.id} className="console-schedule-row">
                          <CardContent className="console-cron-item">
                            <div className="console-cron-item-heading">
                              <button
                                type="button"
                                className="console-cron-toggle"
                                aria-expanded={isExpanded}
                                aria-controls={detailsId}
                                onClick={() => setExpandedId(isExpanded ? null : job.id)}
                              >
                                <span className="console-cron-title-row">
                                  <span className="console-cron-title">{label || previewText || i18n.t("定时任务")}</span>
                                  <span className={`console-cron-mode-badge is-${kind}`}>
                                    {i18n.t(modeMeta.labelKey)}
                                  </span>
                                  <Badge variant={job.enabled ? 'secondary' : 'outline'}>
                                    {job.enabled ? i18n.t("已启用") : i18n.t("已暂停")}
                                  </Badge>
                                  {isExpanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                                </span>
                              </button>

                              {!readOnly && persistentAvailable && (
                                <div className="console-cron-actions">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="console-cron-icon-btn rounded-full p-0"
                                        title={i18n.t("试运行")}
                                        aria-label={i18n.t("试运行")}
                                        disabled={actionBusy || (dryRunState.loading && dryRunJob?.id === job.id)}
                                        onClick={() => void handleDryRun(job)}
                                      >
                                        {dryRunState.loading && dryRunJob?.id === job.id
                                          ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                          : <FlaskConical className="h-4 w-4" aria-hidden="true" />}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{i18n.t("试运行")}</TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="console-cron-icon-btn rounded-full p-0"
                                        title={i18n.t("立即执行")}
                                        aria-label={i18n.t("立即执行")}
                                        disabled={actionBusy}
                                        onClick={() => handleRunNow(job)}
                                      >
                                        {isRunningNow ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Zap className="h-4 w-4" aria-hidden="true" />}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{i18n.t("立即执行")}</TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="console-cron-icon-btn rounded-full p-0"
                                        title={i18n.t("编辑")}
                                        aria-label={i18n.t("编辑")}
                                        disabled={actionBusy}
                                        onClick={() => openEditDialog(job)}
                                      >
                                        <Pencil className="h-4 w-4" aria-hidden="true" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{i18n.t("编辑")}</TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="console-cron-icon-btn rounded-full p-0"
                                        title={job.enabled ? i18n.t("暂停") : i18n.t("恢复")}
                                        aria-label={job.enabled ? i18n.t("暂停") : i18n.t("恢复")}
                                        disabled={actionBusy}
                                        onClick={() => handleToggle(job)}
                                      >
                                        {job.enabled ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{job.enabled ? i18n.t("暂停") : i18n.t("恢复")}</TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="destructive"
                                        size="icon"
                                        className="console-cron-icon-btn rounded-full p-0"
                                        title={i18n.t("删除")}
                                        aria-label={i18n.t("删除")}
                                        disabled={actionBusy}
                                        onClick={() => handleDelete(job)}
                                      >
                                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{i18n.t("删除")}</TooltipContent>
                                  </Tooltip>
                                </div>
                              )}
                            </div>

                            {receiptRowId === job.id ? <ActionReceipt controller={receipt} className="mt-3" /> : null}

                            {label && previewText && <p className="console-cron-prompt">{previewText}</p>}
                            <div className="console-cron-meta-row">
                              <span className="console-cron-schedule tabular-nums">
                                {previewCronExpression(job.cronExpression, i18n.locale, scheduleKind) ?? i18n.t("自定义执行时间")}
                              </span>
                              {scheduleKind !== 'solar' && scheduleKindMeta?.badgeKey && (
                                <Badge variant="outline" className="console-cron-meta-badge">
                                  <span>{i18n.t(scheduleKindMeta.badgeKey)}</span>
                                </Badge>
                              )}
                              {job.agent && (
                                <Badge variant={job.agentMissing ? 'destructive' : 'outline'} className="console-cron-meta-badge">
                                  <Bot className="h-3 w-3" aria-hidden="true" />
                                  <span>{job.agentMissing ? i18n.t("Agent 不存在：{0}", [job.agent]) : job.agent}</span>
                                </Badge>
                              )}
                              {toolsCount > 0 && (
                                <Badge variant="outline" className="console-cron-meta-badge tabular-nums">
                                  <Wrench className="h-3 w-3" aria-hidden="true" />
                                  <span>{i18n.t("{0} 个工具", [String(toolsCount)])}</span>
                                </Badge>
                              )}
                              {targetBadge && (
                                <Badge variant={targetBadge.unresolved ? 'destructive' : 'outline'} className="console-cron-meta-badge">
                                  <Send className="h-3 w-3" aria-hidden="true" />
                                  <span className="truncate max-w-[14rem]">{targetBadge.label}</span>
                                </Badge>
                              )}
                            </div>

                            <PersistentRunStatus
                              state={jobStates.get(job.id)}
                              job={job}
                              now={now}
                              onViewHistory={(targetJob) => {
                                setHistoryFilter({
                                  jobId: targetJob.id,
                                  label: targetJob.label && targetJob.label !== targetJob.id ? targetJob.label : undefined,
                                  actionKind: targetJob.actionKind,
                                })
                                setActiveTab('history')
                              }}
                            />

                            <div id={detailsId} hidden={!isExpanded}>
                              {isExpanded && (
                                <div className="console-cron-details">
                                  {kind === 'template' ? (
                                    <div>
                                      <p className="console-cron-detail-label">{i18n.t("模板内容")}</p>
                                      <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{job.template ?? job.prompt}</pre>
                                    </div>
                                  ) : kind === 'tool' ? (
                                    <div className="space-y-2">
                                      <div>
                                        <p className="console-cron-detail-label">{i18n.t("目标工具")}</p>
                                        <code className="text-sm">{job.tool || '—'}</code>
                                      </div>
                                      {job.toolArgs && Object.keys(job.toolArgs).length > 0 && (
                                        <div>
                                          <p className="console-cron-detail-label">{i18n.t("工具参数 (JSON)")}</p>
                                          <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-xs">{JSON.stringify(job.toolArgs, null, 2)}</pre>
                                        </div>
                                      )}
                                    </div>
                                  ) : kind === 'webhook' ? (
                                    <div className="space-y-2">
                                      <div>
                                        <p className="console-cron-detail-label">{i18n.t("请求 URL")}</p>
                                        <code className="text-sm [overflow-wrap:anywhere]">{job.webhook?.method ?? 'POST'} {job.webhook?.url ?? '—'}</code>
                                      </div>
                                      {job.webhook?.body && (
                                        <div>
                                          <p className="console-cron-detail-label">{i18n.t("请求体 (Body)")}</p>
                                          <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-xs">{job.webhook.body}</pre>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div>
                                      <p className="console-cron-detail-label">{i18n.t("任务内容")}</p>
                                      <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{job.prompt}</pre>
                                    </div>
                                  )}
                                  <dl className="console-cron-metadata">
                                    {developerMode && (
                                      <div><dt>{i18n.t("Cron 表达式")}</dt><dd><code>{job.cronExpression}</code></dd></div>
                                    )}
                                    {scheduleKind !== 'solar' && scheduleKindMeta && (
                                      <div><dt>{i18n.t("调度日历")}</dt><dd>{i18n.t(scheduleKindMeta.labelKey)}</dd></div>
                                    )}
                                    {developerMode && (
                                      <div>
                                        <dt>{i18n.t("任务 ID")}</dt>
                                        <dd className="flex items-start gap-2">
                                          <code className="min-w-0 flex-1">{job.id}</code>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-6 w-6 shrink-0"
                                            title={i18n.t("复制 ID")}
                                            onClick={async () => {
                                              if (!isInboxCacheScopeActive(connectionScope)) return
                                              try {
                                                await navigator.clipboard.writeText(job.id)
                                                if (!isInboxCacheScopeActive(connectionScope)) return
                                                setCopiedId(job.id)
                                                setTimeout(() => { if (isInboxCacheScopeActive(connectionScope)) setCopiedId(null) }, 1500)
                                              } catch {
                                                if (isInboxCacheScopeActive(connectionScope)) toastError(i18n.t("复制失败，请手动选择任务 ID 复制。"))
                                              }
                                            }}
                                          >
                                            {copiedId === job.id ? <Check /> : <Copy />}
                                          </Button>
                                        </dd>
                                      </div>
                                    )}
                                    <div><dt>{i18n.t("创建时间")}</dt><dd className="tabular-nums">{job.createdAt ? new Date(job.createdAt).toLocaleString(i18n.locale) : '—'}</dd></div>
                                    {job.lastExecutedAt != null && (
                                      <div><dt>{i18n.t("最近执行")}</dt><dd className="tabular-nums">{new Date(job.lastExecutedAt).toLocaleString(i18n.locale)}</dd></div>
                                    )}
                                    {job.agent && (
                                      <div><dt>Agent</dt><dd><code>{job.agent}</code></dd></div>
                                    )}
                                    {Array.isArray(job.tools) && job.tools.length > 0 && (
                                      <div><dt>{i18n.t("可用工具")}</dt><dd><code>{job.tools.join(', ')}</code></dd></div>
                                    )}
                                    {targetBadge && (
                                      <div><dt>{i18n.t("投递目标")}</dt><dd>{targetBadge.label}</dd></div>
                                    )}
                                  </dl>
                                  <ScheduleExecutions key={`${connectionScope}:${job.id}`} jobId={job.id} label={job.label} actionKind={job.actionKind} connectionScope={connectionScope} />
                                </div>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                )}
              </section>

              <Separator />

              <section aria-labelledby="memory-crons-title">
                <div className="console-resource-section-heading flex items-center gap-2 mb-3">
                  <Cpu className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                  <h2 id="memory-crons-title" className="text-sm font-semibold tracking-tight">{i18n.t("插件定时任务")}</h2>
                  <Badge variant="outline" className="tabular-nums">{visibleMemoryCrons.length}</Badge>
                </div>
                {memoryCrons.length === 0 ? (
                  <Card className="console-glass-card rounded-[var(--console-card-radius)]">
                    <CardContent className="py-6 text-center text-muted-foreground text-sm">
                      {i18n.t("暂无插件注册的内存定时任务")}
                    </CardContent>
                  </Card>
                ) : visibleMemoryCrons.length === 0 ? (
                  <Card className="console-glass-card rounded-[var(--console-card-radius)]">
                    <CardContent className="py-10 text-center text-sm text-muted-foreground">
                      <p>{i18n.t("没有匹配的任务")}</p>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="console-resource-list console-schedule-list">
                    {[...visibleMemoryCrons]
                      .sort((x, y) => (x.plugin ?? '').localeCompare(y.plugin ?? '') || (x.nextExecution ?? 0) - (y.nextExecution ?? 0))
                      .map((cron, idx) => {
                        const schedule = previewCronExpression(cron.expression, i18n.locale)
                        const until = relativeUntil(cron.nextExecution, now, i18n.locale)
                        const displayTitle = cron.displayName || cron.title || cron.description || cron.plugin?.replace(/^root\//, '') || i18n.t("插件定时任务")
                        return (
                          <article key={cron.id ?? `${cron.plugin}-${cron.expression}-${idx}`} className="console-cron-memory-item">
                            <div className="console-cron-title-row">
                              <h3 className="console-cron-title">{displayTitle}</h3>
                              <Badge variant={cron.running ? 'secondary' : 'outline'}>
                                {cron.running ? i18n.t("运行中") : i18n.t("已停止")}
                              </Badge>
                            </div>
                            {cron.plugin && (cron.displayName || cron.title || cron.description) && (
                              <p className="console-cron-schedule">{cron.plugin.replace(/^root\//, '')}</p>
                            )}
                            <div className="console-cron-run-facts tabular-nums">
                              <span>{schedule ?? i18n.t("自定义执行时间")}</span>
                              <span className="tabular-nums">
                                {i18n.t("下次执行：")}{cron.nextExecution ? until ?? new Date(cron.nextExecution).toLocaleString(i18n.locale) : '—'}
                              </span>
                            </div>
                            {developerMode && (
                              <details className="console-cron-memory-details">
                                <summary>{i18n.t("任务详情")}</summary>
                                <dl className="console-cron-metadata">
                                  <div><dt>{i18n.t("Cron 表达式")}</dt><dd><code>{cron.expression}</code></dd></div>
                                  {cron.plugin && <div><dt>{i18n.t("插件")}</dt><dd><code>{cron.plugin}</code></dd></div>}
                                  {cron.id && <div><dt>{i18n.t("任务 ID")}</dt><dd><code>{cron.id}</code></dd></div>}
                                </dl>
                              </details>
                            )}
                          </article>
                        )
                      })}
                  </div>
                )}
              </section>
              </>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Sticky 3-Zone Liquid Glass Add / Edit Dialog */}
      {!readOnly && persistentAvailable && (
        <Dialog open={editorOpen} onOpenChange={(open) => { setEditorOpen(open); if (!open) { setEditingJob(null); closeModalDropdowns() } }}>
          <DialogContent className="console-dialog adapter-account-dialog sm:max-w-[580px]">
            <DialogHeader className="adapter-account-dialog-header">
              <DialogTitle>{editingJob ? i18n.t("编辑定时任务") : i18n.t("新建定时任务")}</DialogTitle>
              <DialogDescription>
                {form.actionKind === 'template'
                  ? i18n.t("到点后直接发送固定提醒文本，不消耗 AI 额度。")
                  : form.actionKind === 'tool'
                    ? i18n.t("到点后直接调用指定工具并推送结果，不经过 AI 推理。")
                    : form.actionKind === 'webhook'
                      ? i18n.t("到点后自动发起 HTTP 请求，可选将响应内容发送到指定聊天。")
                      : i18n.t("到点后让 AI 按你的说明生成内容，并发送到指定聊天。")}
              </DialogDescription>
            </DialogHeader>

            <div className="adapter-account-dialog-body space-y-5">
              {/* Task Name */}
              <div>
                <label htmlFor={`${fieldId}-label`} className="console-form-field-label mb-1.5 block font-medium">{i18n.t("任务名称（可选）")}</label>
                <Input
                  id={`${fieldId}-label`}
                  placeholder={i18n.t("例如：每日早报")}
                  value={form.label}
                  onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                />
              </div>

              {/* Execution Mode Segmented Picker (Primary everyday modes) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span id={`${fieldId}-mode`} className="console-form-field-label block font-medium">{i18n.t("执行模式")}</span>
                  {(form.actionKind === 'tool' || form.actionKind === 'webhook') && (
                    <Badge variant="secondary" className="text-xs">
                      {i18n.t(ACTION_MODES.find((m) => m.kind === form.actionKind)?.labelKey ?? '直调工具')}
                    </Badge>
                  )}
                </div>
                <div className="console-cron-mode-picker is-two-col" role="radiogroup" aria-labelledby={`${fieldId}-mode`}>
                  {PRIMARY_ACTION_MODES.map((mode) => {
                    const ModeIcon = mode.icon
                    const active = form.actionKind === mode.kind
                    return (
                      <button
                        key={mode.kind}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={active ? 'console-cron-mode-btn is-active' : 'console-cron-mode-btn'}
                        onClick={() => {
                          setForm((p) => ({ ...p, actionKind: mode.kind }))
                          setToolsMenuOpen(false)
                          setSingleToolMenuOpen(false)
                        }}
                      >
                        <ModeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{i18n.t(mode.labelKey)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Visual Frequency + Time Builder */}
              <div className="console-cron-schedule-box space-y-3" role="group" aria-labelledby={`${fieldId}-frequency`}>
                <div className="flex items-center justify-between gap-2">
                  <span id={`${fieldId}-frequency`} className="console-form-field-label font-medium">{i18n.t("执行时间")}</span>
                  {formPreview && (
                    <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium text-primary tabular-nums">
                      {formPreview}
                    </span>
                  )}
                </div>

                <div className="console-cron-presets" role="radiogroup" aria-label={i18n.t("执行频率")}>
                  {VISUAL_FREQUENCIES.map((freq) => {
                    const active = visual.frequency === freq.value
                    return (
                      <button
                        key={freq.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={active ? 'console-cron-preset-pill is-active' : 'console-cron-preset-pill'}
                        onClick={() => updateVisual({ frequency: freq.value as VisualFrequency })}
                      >
                        {i18n.t(freq.labelKey)}
                      </button>
                    )
                  })}
                </div>

                {visual.frequency === 'weekly' && (
                  <div className="space-y-1.5" role="group" aria-labelledby={`${fieldId}-weekdays`}>
                    <span id={`${fieldId}-weekdays`} className="console-form-field-label block text-xs">{i18n.t("选择星期")}</span>
                    <div className="console-cron-presets">
                      {WEEKDAY_OPTIONS.map((day) => {
                        const active = visual.weekdays.includes(day.value)
                        return (
                          <button
                            key={day.value}
                            type="button"
                            aria-pressed={active}
                            className={active ? 'console-cron-preset-pill is-active' : 'console-cron-preset-pill'}
                            onClick={() => toggleWeekday(day.value)}
                          >
                            {i18n.t(day.shortKey)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {visual.frequency === 'monthly' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label id={`${fieldId}-day-of-month`} className="console-form-field-label mb-1 block text-xs">{i18n.t("每月日期")}</label>
                      <SelectField
                        aria-labelledby={`${fieldId}-day-of-month`}
                        value={String(visual.dayOfMonth)}
                        onValueChange={(value) => updateVisual({ dayOfMonth: Number(value) || 1 })}
                        options={DAY_OF_MONTH_OPTIONS.map((day) => ({
                          value: String(day),
                          label: i18n.t("每月 {0} 日", [String(day)]),
                        }))}
                      />
                    </div>
                    <div role="group" aria-labelledby={`${fieldId}-time-monthly`}>
                      <span id={`${fieldId}-time-monthly`} className="console-form-field-label mb-1 block text-xs">{i18n.t("时间")}</span>
                      {(() => {
                        const { hour, minute } = parseTimeString(visual.time)
                        return (
                          <div className="flex items-center gap-1.5">
                            <SelectField
                              aria-label={i18n.t("小时")}
                              className="w-20 tabular-nums"
                              value={String(hour)}
                              onValueChange={(value) => updateVisual({ time: formatTimeString(Number(value), minute) })}
                              options={HOUR_OPTIONS}
                            />
                            <span className="text-sm font-medium text-muted-foreground" aria-hidden="true">:</span>
                            <SelectField
                              aria-label={i18n.t("分钟")}
                              className="w-20 tabular-nums"
                              value={String(minute)}
                              onValueChange={(value) => updateVisual({ time: formatTimeString(hour, Number(value)) })}
                              options={MINUTE_OPTIONS}
                            />
                          </div>
                        )
                      })()}
                    </div>
                  </div>
                )}

                {(visual.frequency === 'daily' || visual.frequency === 'workday' || visual.frequency === 'weekly') && (
                  <div role="group" aria-labelledby={`${fieldId}-time`}>
                    <span id={`${fieldId}-time`} className="console-form-field-label mb-1 block text-xs">{i18n.t("时间")}</span>
                    {(() => {
                      const { hour, minute } = parseTimeString(visual.time)
                      return (
                        <div className="flex items-center gap-1.5">
                          <SelectField
                            aria-label={i18n.t("小时")}
                            className="w-20 tabular-nums"
                            value={String(hour)}
                            onValueChange={(value) => updateVisual({ time: formatTimeString(Number(value), minute) })}
                            options={HOUR_OPTIONS}
                          />
                          <span className="text-sm font-medium text-muted-foreground" aria-hidden="true">:</span>
                          <SelectField
                            aria-label={i18n.t("分钟")}
                            className="w-20 tabular-nums"
                            value={String(minute)}
                            onValueChange={(value) => updateVisual({ time: formatTimeString(hour, Number(value)) })}
                            options={MINUTE_OPTIONS}
                          />
                        </div>
                      )
                    })()}
                    {visual.frequency === 'workday' && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {i18n.t("按中国法定工作日执行，自动跳过周末与节假日（含调休上班）。")}
                      </p>
                    )}
                  </div>
                )}

                {visual.frequency === 'hourly' && (
                  <div>
                    <label htmlFor={`${fieldId}-hourly-minute`} className="console-form-field-label mb-1 block text-xs">{i18n.t("每小时第几分钟")}</label>
                    <div className="flex items-center gap-2">
                      <Input
                        id={`${fieldId}-hourly-minute`}
                        type="number"
                        min={0}
                        max={59}
                        value={String(visual.minute)}
                        onChange={(e) => {
                          const raw = Number(e.target.value)
                          const minute = Number.isFinite(raw) ? Math.min(59, Math.max(0, Math.trunc(raw))) : 0
                          updateVisual({ minute })
                        }}
                        className="w-24 tabular-nums"
                      />
                      <span className="text-xs text-muted-foreground">{i18n.t("分（0 表示整点触发）")}</span>
                    </div>
                  </div>
                )}

                {visual.frequency === 'custom' && (
                  <div className="space-y-2.5">
                    <label htmlFor={`${fieldId}-cron`} className="console-form-field-label block text-xs">{i18n.t("Cron 表达式")}</label>
                    <div className="console-cron-presets" role="group" aria-label={i18n.t("常用定时预设")}>
                      {CRON_PRESETS.map((preset) => {
                        const active = form.cronExpression.trim() === preset.expression
                        return (
                          <button
                            key={preset.expression}
                            type="button"
                            aria-pressed={active}
                            className={active ? 'console-cron-preset-pill is-active' : 'console-cron-preset-pill'}
                            onClick={() => setForm((p) => ({ ...p, cronExpression: preset.expression }))}
                          >
                            {i18n.t(preset.labelKey)}
                          </button>
                        )
                      })}
                    </div>

                    <Input
                      id={`${fieldId}-cron`}
                      placeholder={i18n.t("秒 分 时 日 月 周，例如：0 0 9 * * *")}
                      value={form.cronExpression}
                      onChange={(e) => setForm((p) => ({ ...p, cronExpression: e.target.value }))}
                      className="font-mono text-sm"
                    />
                    <p className="text-xs text-muted-foreground">
                      {i18n.t("6 字段格式：秒(0-59) 分(0-59) 时(0-23) 日(1-31) 月(1-12) 周(0-7)")}
                    </p>
                  </div>
                )}

                {form.cronExpression.trim() && (visual.frequency === 'custom' || (cronValidation && !cronValidation.valid)) && (
                  <p role="status" className={cronValidation?.valid ? 'text-xs text-ok' : 'text-xs text-destructive'}>
                    {cronValidation
                      ? cronValidation.valid
                        ? i18n.t("表达式校验通过")
                        : i18n.t("表达式无效：{0}", [cronValidationMessage(cronValidation.error, i18n.locale)])
                      : i18n.t("正在校验表达式…")}
                  </p>
                )}
              </div>

              {/* Mode 1: AI Content Generation */}
              {form.actionKind === 'agent' && (
                <div>
                  <label htmlFor={`${fieldId}-prompt`} className="console-form-field-label mb-1.5 block font-medium">{i18n.t("执行说明")}</label>
                  <Textarea
                    id={`${fieldId}-prompt`}
                    placeholder={i18n.t("告诉 AI 到点后要做什么，例如：汇总今日天气与重要日程，整理成早报发给大家…")}
                    rows={4}
                    value={form.prompt}
                    onChange={(e) => setForm((p) => ({ ...p, prompt: e.target.value }))}
                  />
                </div>
              )}

              {/* Mode 2: Fixed Reminder Text */}
              {form.actionKind === 'template' && (
                <div className="space-y-2">
                  <label htmlFor={`${fieldId}-template`} className="console-form-field-label block font-medium">{i18n.t("提醒文本")}</label>
                  <Textarea
                    id={`${fieldId}-template`}
                    placeholder={i18n.t("到点后原样发送的固定提醒内容，例如：该站起来活动一下、喝杯水啦！")}
                    rows={4}
                    value={form.template}
                    onChange={(e) => setForm((p) => ({ ...p, template: e.target.value }))}
                  />
                  <p className="console-cron-mode-hint">
                    {i18n.t("零模型消耗 · 模板由 Zhin 原生组件机制直接解析并投递")}
                  </p>
                </div>
              )}

              {/* Mode 3: Direct Tool (enabled via Advanced Options) */}
              {form.actionKind === 'tool' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor={`${fieldId}-tool`} className="console-form-field-label block font-medium">{i18n.t("目标工具")}</label>
                    <div className="console-cron-dropdown-wrap">
                      <div className="console-cron-combobox">
                        <Input
                          id={`${fieldId}-tool`}
                          placeholder={i18n.t("选择或输入工具名称，例如：weather")}
                          value={form.tool}
                          onFocus={() => {
                            setSingleToolMenuOpen(true)
                            setAccountMenuOpen(false)
                            setSceneMenuOpen(false)
                          }}
                          onChange={(e) => {
                            setForm((p) => ({ ...p, tool: e.target.value }))
                            setSingleToolMenuOpen(true)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setSingleToolMenuOpen(false)
                          }}
                          className="pr-9 font-mono text-sm"
                        />
                        <button
                          type="button"
                          aria-label={i18n.t("展开工具列表")}
                          aria-expanded={singleToolMenuOpen}
                          className="console-cron-combobox-toggle"
                          onClick={() => {
                            setSingleToolMenuOpen((open) => !open)
                            setAccountMenuOpen(false)
                            setSceneMenuOpen(false)
                          }}
                        >
                          {toolsLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
                          ) : (
                            <ChevronDown className={singleToolMenuOpen ? 'h-4 w-4 text-muted-foreground rotate-180 transition-transform' : 'h-4 w-4 text-muted-foreground transition-transform'} aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      {singleToolMenuOpen && (
                        <div className="console-cron-dropdown-panel" role="listbox" aria-label={i18n.t("目标工具列表")}>
                          <div className="console-cron-dropdown-list">
                            {toolsLoading ? (
                              <div className="console-cron-dropdown-empty">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                <span>{i18n.t("正在加载工具列表…")}</span>
                              </div>
                            ) : filteredSingleTools.length === 0 ? (
                              <div className="console-cron-dropdown-empty">
                                <span>{i18n.t("未找到匹配工具，可直接输入工具名")}</span>
                              </div>
                            ) : (
                              filteredSingleTools.map((tool) => {
                                const selected = form.tool === tool.name
                                return (
                                  <button
                                    key={tool.name}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    className={selected ? 'console-cron-dropdown-option is-selected' : 'console-cron-dropdown-option'}
                                    onClick={() => {
                                      setForm((p) => ({ ...p, tool: tool.name }))
                                      setSingleToolMenuOpen(false)
                                    }}
                                  >
                                    <span className="min-w-0 flex-1 text-left">
                                      <span className="flex items-center gap-1.5">
                                        <span className="truncate font-mono text-xs font-medium text-foreground">{tool.name}</span>
                                        {tool.source && <span className="console-cron-source-tag">{tool.source}</span>}
                                      </span>
                                      {tool.description && (
                                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{tool.description}</span>
                                      )}
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                                  </button>
                                )
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor={`${fieldId}-tool-args`} className="console-form-field-label block font-medium">{i18n.t("工具参数 (JSON)")}</label>
                    <Textarea
                      id={`${fieldId}-tool-args`}
                      placeholder='{"city": "Shanghai"}'
                      rows={3}
                      value={form.toolArgsText}
                      onChange={(e) => setForm((p) => ({ ...p, toolArgsText: e.target.value }))}
                      className="font-mono text-xs"
                    />
                    {!toolArgsParsed.ok && (
                      <p role="status" className="text-xs text-destructive">
                        {i18n.t("请输入合法的 JSON 对象，例如 {}")}
                      </p>
                    )}
                    <p className="console-cron-mode-hint">
                      {i18n.t("零模型消耗 · 到点直接调用指定工具，若配置投递目标则自动发送结果")}
                    </p>
                  </div>
                </div>
              )}

              {/* Mode 4: Webhook (enabled via Advanced Options) */}
              {form.actionKind === 'webhook' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div>
                      <label id={`${fieldId}-webhook-method`} className="console-form-field-label mb-1 block font-medium">{i18n.t("请求方法")}</label>
                      <SelectField
                        aria-labelledby={`${fieldId}-webhook-method`}
                        value={form.webhookMethod}
                        onValueChange={(value) => setForm((p) => ({ ...p, webhookMethod: value as 'GET' | 'POST' | 'PUT' }))}
                        options={[
                          { value: 'POST', label: 'POST' },
                          { value: 'GET', label: 'GET' },
                          { value: 'PUT', label: 'PUT' },
                        ]}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor={`${fieldId}-webhook-url`} className="console-form-field-label mb-1 block font-medium">{i18n.t("请求 URL")}</label>
                      <Input
                        id={`${fieldId}-webhook-url`}
                        placeholder="https://example.com/webhook"
                        value={form.webhookUrl}
                        onChange={(e) => setForm((p) => ({ ...p, webhookUrl: e.target.value }))}
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>
                  {form.webhookUrl.trim() && !webhookUrlValid && (
                    <p role="status" className="text-xs text-destructive">
                      {i18n.t("URL 须以 http:// 或 https:// 开头")}
                    </p>
                  )}

                  <p className="console-cron-mode-hint">
                    {i18n.t("零模型消耗 · 到点自动发起 HTTP 请求，若配置投递目标则推送响应内容")}
                  </p>
                </div>
              )}

              {/* Delivery Target: Surfaced directly in main form so users immediately see「发到哪」 */}
              <div className="console-cron-delivery-box space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Send className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    {i18n.t("发到哪（可选）")}
                  </span>
                  {(form.platform || form.sceneId) && (
                    <span className="console-glass-pill px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
                      {[form.platform, form.accountId, form.sceneId].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>

                {/* Level 1: Grouped Account Select */}
                <div role="group" aria-labelledby={`${fieldId}-account`}>
                  <span id={`${fieldId}-account`} className="console-form-field-label mb-1 block text-xs">{i18n.t("投递账号")}</span>
                  <div className="console-cron-dropdown-wrap">
                    <button
                      type="button"
                      aria-label={i18n.t("选择投递账号")}
                      aria-expanded={accountMenuOpen}
                      className="console-cron-select-trigger"
                      onClick={() => {
                        setAccountMenuOpen((open) => !open)
                        setSceneMenuOpen(false)
                        setToolsMenuOpen(false)
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        {form.platform && form.accountId ? (
                          <>
                            <span
                              className={selectedEndpoint?.connected ? 'console-cron-status-dot is-online' : 'console-cron-status-dot'}
                              aria-hidden="true"
                            />
                            <span className="truncate font-medium text-foreground">
                              {selectedEndpoint ? selectedEndpoint.label : form.accountId}
                            </span>
                            <span className="console-cron-source-tag">{form.platform}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">{i18n.t("不指定投递目标")}</span>
                        )}
                      </span>
                      <ChevronDown className={accountMenuOpen ? 'h-4 w-4 shrink-0 text-muted-foreground rotate-180 transition-transform' : 'h-4 w-4 shrink-0 text-muted-foreground transition-transform'} aria-hidden="true" />
                    </button>

                    {accountMenuOpen && (
                      <div className="console-cron-dropdown-panel" role="listbox" aria-label={i18n.t("投递账号列表")}>
                        <div className="console-cron-dropdown-list">
                          <button
                            type="button"
                            role="option"
                            aria-selected={!form.platform && !form.accountId}
                            className={!form.platform && !form.accountId ? 'console-cron-dropdown-option is-selected' : 'console-cron-dropdown-option'}
                            onClick={() => selectAccount(null)}
                          >
                            <span className="min-w-0 flex-1 truncate text-left text-xs text-muted-foreground">
                              {i18n.t("不指定投递目标")}
                            </span>
                            {!form.platform && !form.accountId && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                          </button>

                          {endpointsLoading ? (
                            <div className="console-cron-dropdown-empty">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              <span>{i18n.t("正在加载账号列表…")}</span>
                            </div>
                          ) : groupedEndpoints.length === 0 ? (
                            <div className="console-cron-dropdown-empty">
                              <span>{i18n.t("暂无可用聊天账号")}</span>
                            </div>
                          ) : (
                            groupedEndpoints.map(([adapter, list]) => (
                              <div key={adapter} role="group" aria-label={adapter} className="console-cron-dropdown-group">
                                <div className="console-cron-dropdown-group-label">{adapter}</div>
                                {list.map((ep) => {
                                  const selected = form.platform === ep.adapter && form.accountId === ep.accountId
                                  return (
                                    <button
                                      key={`${ep.adapter}:${ep.accountId}`}
                                      type="button"
                                      role="option"
                                      aria-selected={selected}
                                      className={selected ? 'console-cron-dropdown-option is-selected' : 'console-cron-dropdown-option'}
                                      onClick={() => selectAccount(ep)}
                                    >
                                      <span className={ep.connected ? 'console-cron-status-dot is-online' : 'console-cron-status-dot'} aria-hidden="true" />
                                      <span className="min-w-0 flex-1 truncate text-left text-xs">
                                        <span className="font-medium text-foreground">{ep.label}</span>
                                        {ep.label !== ep.accountId && (
                                          <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">({ep.accountId})</span>
                                        )}
                                      </span>
                                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                                    </button>
                                  )
                                })}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Level 2 & Level 3: Scene Type + Cascade ComboBox Scene ID */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label id={`${fieldId}-scene-type`} className="console-form-field-label mb-1 block text-xs">{i18n.t("场景类型")}</label>
                    <SelectField
                      aria-labelledby={`${fieldId}-scene-type`}
                      value={form.sceneType}
                      onValueChange={(value) => {
                        setForm((p) => ({ ...p, sceneType: value }))
                        setSceneMenuOpen(false)
                      }}
                      options={[
                        { value: 'group', label: i18n.t("群聊") },
                        { value: 'private', label: i18n.t("私聊") },
                        { value: 'channel', label: i18n.t("频道") },
                      ]}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor={`${fieldId}-scene-id`} className="console-form-field-label mb-1 block text-xs">{i18n.t("会话 ID")}</label>
                    <div className="console-cron-dropdown-wrap">
                      <div className="console-cron-combobox">
                        <Input
                          id={`${fieldId}-scene-id`}
                          placeholder={form.platform && form.accountId ? i18n.t("选择候选会话或直接输入 ID") : i18n.t("群号或用户 ID")}
                          value={form.sceneId}
                          onFocus={() => {
                            if (form.platform && form.accountId) {
                              setSceneMenuOpen(true)
                              setAccountMenuOpen(false)
                              setToolsMenuOpen(false)
                            }
                          }}
                          onChange={(e) => {
                            setForm((p) => ({ ...p, sceneId: e.target.value }))
                            if (form.platform && form.accountId) setSceneMenuOpen(true)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setSceneMenuOpen(false)
                          }}
                          className="pr-9"
                        />
                        {form.platform && form.accountId && (
                          <button
                            type="button"
                            aria-label={i18n.t("展开候选会话")}
                            aria-expanded={sceneMenuOpen}
                            className="console-cron-combobox-toggle"
                            onClick={() => {
                              setSceneMenuOpen((open) => !open)
                              setAccountMenuOpen(false)
                              setToolsMenuOpen(false)
                            }}
                          >
                            {scenesLoading ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
                            ) : (
                              <ChevronDown className={sceneMenuOpen ? 'h-4 w-4 text-muted-foreground rotate-180 transition-transform' : 'h-4 w-4 text-muted-foreground transition-transform'} aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>

                      {sceneMenuOpen && form.platform && form.accountId && (
                        <div className="console-cron-dropdown-panel" role="listbox" aria-label={i18n.t("候选会话列表")}>
                          <div className="console-cron-dropdown-list">
                            {scenesLoading ? (
                              <div className="console-cron-dropdown-empty">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                <span>{i18n.t("正在加载会话列表…")}</span>
                              </div>
                            ) : filteredSceneCandidates.length === 0 ? (
                              <div className="console-cron-dropdown-empty">
                                <span>{i18n.t("未获取到候选会话，可直接手动输入 ID")}</span>
                              </div>
                            ) : (
                              filteredSceneCandidates.map((item) => {
                                const selected = form.sceneId === item.id
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    className={selected ? 'console-cron-dropdown-option is-selected' : 'console-cron-dropdown-option'}
                                    onClick={() => {
                                      setForm((p) => ({ ...p, sceneId: item.id }))
                                      setSceneMenuOpen(false)
                                    }}
                                  >
                                    <span className="min-w-0 flex-1 truncate text-left text-xs">
                                      <span className="font-medium text-foreground">{item.name}</span>
                                      {item.name !== item.id && (
                                        <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">({item.id})</span>
                                      )}
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                                  </button>
                                )
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Collapsed Advanced / Developer Options Disclosure */}
              <div className="console-cron-delivery-box">
                <button
                  type="button"
                  className="console-cron-delivery-trigger"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((open) => !open)}
                >
                  <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Wrench className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    {i18n.t("高级选项")}
                    {(form.actionKind === 'tool' || form.actionKind === 'webhook' || form.agent || form.tools.length > 0 || (form.scheduleKind !== 'solar' && form.scheduleKind !== 'workday')) && (
                      <span className="console-glass-pill px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
                        {i18n.t("已配置")}
                      </span>
                    )}
                  </span>
                  {advancedOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
                </button>

                {advancedOpen && (
                  <div className="mt-3 space-y-4">
                    {/* Developer Execution Modes: Direct Tool / Webhook */}
                    <div className="space-y-1.5" role="group" aria-labelledby={`${fieldId}-dev-modes`}>
                      <span id={`${fieldId}-dev-modes`} className="console-form-field-label block text-xs">{i18n.t("开发者执行模式")}</span>
                      <div className="console-cron-presets">
                        {DEVELOPER_ACTION_MODES.map((mode) => {
                          const ModeIcon = mode.icon
                          const active = form.actionKind === mode.kind
                          return (
                            <button
                              key={mode.kind}
                              type="button"
                              aria-pressed={active}
                              className={active ? 'console-cron-preset-pill is-active gap-1' : 'console-cron-preset-pill gap-1'}
                              onClick={() => {
                                setForm((p) => ({ ...p, actionKind: active ? 'agent' : mode.kind }))
                                setToolsMenuOpen(false)
                                setSingleToolMenuOpen(false)
                              }}
                            >
                              <ModeIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{i18n.t(mode.labelKey)}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Agent & Tools (when in AI mode) */}
                    {form.actionKind === 'agent' && (
                      <>
                        {availableAgents.length > 0 && (
                          <div>
                            <label id={`${fieldId}-agent`} className="console-form-field-label mb-1 block text-xs">{i18n.t("执行 Agent（可选）")}</label>
                            <SelectField
                              aria-labelledby={`${fieldId}-agent`}
                              value={form.agent}
                              onValueChange={(value) => setForm((p) => ({ ...p, agent: value }))}
                              options={[
                                { value: '', label: i18n.t("默认 Agent") },
                                ...availableAgents.map((agent) => ({ value: agent, label: agent })),
                              ]}
                            />
                          </div>
                        )}

                        {/* Multi-Select Dropdown: Available Tools */}
                        <div className="space-y-1.5" role="group" aria-labelledby={`${fieldId}-tools`}>
                          <span id={`${fieldId}-tools`} className="console-form-field-label block text-xs">{i18n.t("可用工具（可选）")}</span>
                          <div className="console-cron-dropdown-wrap">
                            <button
                              type="button"
                              aria-label={i18n.t("选择可用工具")}
                              aria-expanded={toolsMenuOpen}
                              className="console-cron-multiselect-trigger"
                              onClick={() => {
                                setToolsMenuOpen((open) => !open)
                                setAccountMenuOpen(false)
                                setSceneMenuOpen(false)
                              }}
                            >
                              <span className="console-cron-chips-area">
                                {form.tools.length === 0 ? (
                                  <span className="text-muted-foreground">{i18n.t("选择可用工具（留空表示不限制）")}</span>
                                ) : (
                                  form.tools.map((toolName) => (
                                    <span key={toolName} className="console-cron-tool-chip">
                                      <span className="font-mono text-xs">{toolName}</span>
                                      <span
                                        role="button"
                                        tabIndex={0}
                                        aria-label={i18n.t("移除工具 {0}", [toolName])}
                                        className="console-cron-tool-chip-remove"
                                        onClick={(e) => { e.stopPropagation(); toggleTool(toolName) }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            toggleTool(toolName)
                                          }
                                        }}
                                      >
                                        <X className="h-3 w-3" aria-hidden="true" />
                                      </span>
                                    </span>
                                  ))
                                )}
                              </span>
                              <ChevronDown className={toolsMenuOpen ? 'h-4 w-4 shrink-0 text-muted-foreground rotate-180 transition-transform' : 'h-4 w-4 shrink-0 text-muted-foreground transition-transform'} aria-hidden="true" />
                            </button>

                            {toolsMenuOpen && (
                              <div className="console-cron-dropdown-panel" role="listbox" aria-multiselectable="true" aria-label={i18n.t("可用工具列表")}>
                                <div className="console-cron-dropdown-search">
                                  <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                  <Input
                                    type="text"
                                    aria-label={i18n.t("搜索工具")}
                                    placeholder={i18n.t("搜索或输入工具名后按回车添加…")}
                                    value={toolSearch}
                                    onChange={(e) => setToolSearch(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && trimmedToolSearch) {
                                        e.preventDefault()
                                        addCustomTool(trimmedToolSearch)
                                      } else if (e.key === 'Escape') {
                                        setToolsMenuOpen(false)
                                      }
                                    }}
                                    className="h-8 border-0 bg-transparent pl-7 text-xs shadow-none focus-visible:ring-0"
                                  />
                                </div>

                                <div className="console-cron-dropdown-list">
                                  {toolsLoading ? (
                                    <div className="console-cron-dropdown-empty">
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                      <span>{i18n.t("正在加载工具列表…")}</span>
                                    </div>
                                  ) : (
                                    <>
                                      {canAddCustomTool && (
                                        <button
                                          type="button"
                                          className="console-cron-dropdown-option is-custom"
                                          onClick={() => addCustomTool(trimmedToolSearch)}
                                        >
                                          <Plus className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                                          <span className="truncate text-xs font-medium">{i18n.t("添加自定义工具「{0}」", [trimmedToolSearch])}</span>
                                        </button>
                                      )}
                                      {filteredTools.length === 0 && !canAddCustomTool ? (
                                        <div className="console-cron-dropdown-empty">
                                          <span>{i18n.t("没有匹配的工具，可输入工具名按回车添加")}</span>
                                        </div>
                                      ) : (
                                        filteredTools.map((tool) => {
                                          const checked = form.tools.includes(tool.name)
                                          return (
                                            <button
                                              key={tool.name}
                                              type="button"
                                              role="option"
                                              aria-selected={checked}
                                              className={checked ? 'console-cron-dropdown-option is-selected' : 'console-cron-dropdown-option'}
                                              onClick={() => toggleTool(tool.name)}
                                            >
                                              <span className={checked ? 'console-cron-check is-checked' : 'console-cron-check'} aria-hidden="true">
                                                {checked && <Check className="h-3 w-3" />}
                                              </span>
                                              <span className="min-w-0 flex-1 text-left">
                                                <span className="flex items-center gap-1.5">
                                                  <span className="truncate font-mono text-xs font-medium text-foreground">{tool.name}</span>
                                                  {tool.source && (
                                                    <span className="console-cron-source-tag">{tool.source}</span>
                                                  )}
                                                </span>
                                                {tool.description && (
                                                  <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{tool.description}</span>
                                                )}
                                              </span>
                                            </button>
                                          )
                                        })
                                      )}
                                    </>
                                  )}
                                </div>

                                <div className="console-cron-dropdown-footer">
                                  <span className="text-[11px] text-muted-foreground tabular-nums">
                                    {i18n.t("已选 {0} 项", [String(form.tools.length)])}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {form.tools.length > 0 && (
                                      <button
                                        type="button"
                                        className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                                        onClick={() => setForm((p) => ({ ...p, tools: [] }))}
                                      >
                                        {i18n.t("清空")}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="text-[11px] font-medium text-primary hover:underline"
                                      onClick={() => setToolsMenuOpen(false)}
                                    >
                                      {i18n.t("完成")}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Webhook Headers & Body (when in Webhook mode) */}
                    {form.actionKind === 'webhook' && (
                      <div className="space-y-3">
                        <div>
                          <label htmlFor={`${fieldId}-webhook-headers`} className="console-form-field-label mb-1 block text-xs">{i18n.t("请求头 (JSON)")}</label>
                          <Textarea
                            id={`${fieldId}-webhook-headers`}
                            placeholder='{"Authorization": "Bearer ..."}'
                            rows={2}
                            value={form.webhookHeadersText}
                            onChange={(e) => setForm((p) => ({ ...p, webhookHeadersText: e.target.value }))}
                            className="font-mono text-xs"
                          />
                          {!webhookHeadersParsed.ok && (
                            <p role="status" className="mt-1 text-xs text-destructive">
                              {i18n.t("请输入合法的 JSON 对象，例如 {}")}
                            </p>
                          )}
                        </div>
                        {form.webhookMethod !== 'GET' && (
                          <div>
                            <label htmlFor={`${fieldId}-webhook-body`} className="console-form-field-label mb-1 block text-xs">{i18n.t("请求体 (Body)")}</label>
                            <Textarea
                              id={`${fieldId}-webhook-body`}
                              placeholder='{"event": "daily_ping"}'
                              rows={3}
                              value={form.webhookBody}
                              onChange={(e) => setForm((p) => ({ ...p, webhookBody: e.target.value }))}
                              className="font-mono text-xs"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Schedule Calendar (for freeDay / holiday / lunar or manual override) */}
                    <div>
                      <label id={`${fieldId}-schedule-kind`} className="console-form-field-label mb-1 block text-xs">{i18n.t("调度日历")}</label>
                      <SelectField
                        aria-labelledby={`${fieldId}-schedule-kind`}
                        value={form.scheduleKind}
                        onValueChange={(value) => {
                          const nextKind = value as ScheduleKind
                          setForm((p) => ({ ...p, scheduleKind: nextKind }))
                          setVisual((prev) => {
                            if (nextKind === 'workday') return { ...prev, frequency: 'workday' }
                            if (nextKind === 'freeDay' || nextKind === 'holiday' || nextKind === 'lunar') {
                              return { ...prev, frequency: 'custom' }
                            }
                            return prev.frequency === 'workday' ? { ...prev, frequency: 'daily' } : prev
                          })
                        }}
                        options={SCHEDULE_KIND_OPTIONS.map((opt) => ({ value: opt.value, label: i18n.t(opt.labelKey) }))}
                      />
                      {(form.scheduleKind === 'workday' || form.scheduleKind === 'freeDay' || form.scheduleKind === 'holiday') && (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {i18n.t("日期、月份与星期字段将按中国法定日历自动判断，仅需关注时分秒（例如：0 30 8 * * *）。")}
                        </p>
                      )}
                    </div>

                    {/* Raw 6-field Cron inspector / direct editor when visual mode is active */}
                    {visual.frequency !== 'custom' && (
                      <div>
                        <label htmlFor={`${fieldId}-cron-advanced`} className="console-form-field-label mb-1 block text-xs">{i18n.t("生成的 Cron 表达式")}</label>
                        <Input
                          id={`${fieldId}-cron-advanced`}
                          value={form.cronExpression}
                          onChange={(e) => {
                            const nextExpr = e.target.value
                            setForm((p) => ({ ...p, cronExpression: nextExpr }))
                            setVisual((prev) => ({ ...prev, frequency: 'custom' }))
                          }}
                          className="font-mono text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {receiptInDialog ? <ActionReceipt controller={receipt} className="mx-6 my-3" /> : null}
            <DialogFooter className="adapter-account-dialog-footer">
              <DialogClose asChild>
                <Button variant="outline" disabled={submittingWrite?.kind === 'save'}>{i18n.t("取消")}</Button>
              </DialogClose>
              <Button
                onClick={handleSave}
                disabled={busy || !canSubmit}
              >
                {submittingWrite?.kind === 'save'
                  ? (editingJob ? i18n.t("保存中...") : i18n.t("创建中..."))
                  : (editingJob ? i18n.t("保存修改") : i18n.t("创建"))}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={dryRunJob !== null} onOpenChange={(open) => { if (!open) closeDryRunDialog() }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span>{i18n.t("试运行预览")}</span>
              {dryRunJob ? (
                <span className="text-sm font-normal text-muted-foreground">
                  · {jobName(dryRunJob)}
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription>
              {i18n.t("模拟执行一次定时任务，用于检查输出内容与工具配置。")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="inline-flex items-center gap-1">
                <FlaskConical className="h-3 w-3" aria-hidden="true" />
                {i18n.t("仅预览，未发送到目标群")}
              </Badge>
              {dryRunState.result?.durationMs !== undefined ? (
                <Badge variant="outline" className="tabular-nums">
                  {(dryRunState.result.durationMs / 1000).toFixed(1)}s
                </Badge>
              ) : null}
            </div>

            {dryRunState.loading ? (
              <StatusState kind="loading" compact title={i18n.t("正在试运行定时任务…")} />
            ) : dryRunState.error ? (
              <ErrorAlert
                error={dryRunState.error}
                onRetry={dryRunJob ? () => void handleDryRun(dryRunJob) : undefined}
              />
            ) : dryRunState.result ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    {i18n.t("预览输出内容")}
                  </div>
                  {dryRunState.result.text ? (
                    <div className="rounded-[var(--console-radius-3,12px)] bg-muted/45 p-3.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground">
                      {dryRunState.result.text}
                    </div>
                  ) : (
                    <div className="rounded-[var(--console-radius-3,12px)] bg-muted/35 p-3.5 text-xs text-muted-foreground">
                      {dryRunState.result.skipped
                        ? i18n.t("本次试运行已跳过发送。")
                        : i18n.t("本次试运行未生成发送内容。")}
                      {dryRunState.result.reason ? ` ${dryRunState.result.reason}` : ''}
                    </div>
                  )}
                </div>

                {dryRunState.result.tools.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{i18n.t("解析到的工具")}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {dryRunState.result.tools.map((tool) => (
                        <Badge key={tool} variant="outline" className="font-mono text-xs">
                          {tool}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}

                {dryRunState.result.unattendedApproval.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{i18n.t("无人值守审批说明")}</span>
                    </div>
                    <ul className="rounded-[var(--console-radius-3,12px)] border border-border/60 bg-card/60 p-3 space-y-1 text-xs text-foreground">
                      {dryRunState.result.unattendedApproval.map((note, idx) => (
                        <li key={idx} className="break-words">{note}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <DialogFooter>
            {dryRunJob ? (
              <Button
                type="button"
                variant="outline"
                disabled={dryRunState.loading}
                onClick={() => void handleDryRun(dryRunJob)}
              >
                <RefreshCw className={dryRunState.loading ? 'h-3.5 w-3.5 mr-1.5 animate-spin' : 'h-3.5 w-3.5 mr-1.5'} aria-hidden="true" />
                {i18n.t("重新试运行")}
              </Button>
            ) : null}
            <Button type="button" onClick={closeDryRunDialog}>
              {i18n.t("关闭")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </PageShell>
  )
}
