import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cpu, ExternalLink, FileCode2, KeyRound, Layers, Loader2, RefreshCw, Route, Save, Server, Sparkles, Store } from 'lucide-react'
import { useI18n } from '../i18n'
import { apiFetch } from '../utils/auth'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { Card } from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Alert, AlertDescription } from '../components/ui/alert'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/tooltip'
import { ModelPolicyScopeEditor } from './ModelPolicyScopeEditor'
import { modelPolicyFailure, policyAddressKey, readModelPolicyRefs, readModelPolicyView, type ModelPolicyRefs, type ModelPolicyView } from './model-policy-model.mjs'

interface InferenceServiceItem {
  id: string
  label?: string
  driverId?: string
  baseUrl?: string
  modelCount: number
}

interface InferenceAccountItem {
  id: string
  label?: string
  serviceId: string
  authMethod?: string
}

interface InferenceDeploymentItem {
  id: string
  label?: string
  model: string
  accountId: string
  kinds: string[]
}

interface InferenceStatusItem {
  status: string
  environment?: string
  preparation?: string
  lastCallOutcome?: string
}

interface InferenceViewData {
  revision: number
  ownerId?: string
  services: InferenceServiceItem[]
  accounts: InferenceAccountItem[]
  profileCount: number
  profileLabels: Record<string, string>
  statuses: Record<string, InferenceStatusItem>
  deployment: InferenceDeploymentItem[]
  purposes?: Record<string, unknown>
}

interface PurposeDisplayRow {
  key: string
  label: string
  primary: string
  fallbacks: string[]
  meta?: string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function parseInferenceView(raw: unknown): InferenceViewData | null {
  const data = asRecord(raw)
  if (!data) return null

  const servicesRecord = asRecord(data.services) ?? {}
  const services: InferenceServiceItem[] = Object.entries(servicesRecord).map(([key, value]) => {
    const item = asRecord(value)
    const driverRecord = asRecord(item?.driver)
    const optionsRecord = asRecord(item?.options)
    const modelsRecord = asRecord(item?.models)
    return {
      id: asString(item?.id) ?? key,
      label: asString(item?.label),
      driverId: asString(driverRecord?.id) ?? asString(item?.driver),
      baseUrl:
        asString(optionsRecord?.baseUrl) ??
        asString(optionsRecord?.baseURL) ??
        asString(optionsRecord?.url) ??
        asString(optionsRecord?.endpoint),
      modelCount: modelsRecord ? Object.keys(modelsRecord).length : 0,
    }
  })

  const accountsRecord = asRecord(data.accounts) ?? {}
  const accounts: InferenceAccountItem[] = Object.entries(accountsRecord).map(([key, value]) => {
    const item = asRecord(value)
    const authRecord = asRecord(item?.authentication)
    return {
      id: asString(item?.id) ?? key,
      label: asString(item?.label),
      serviceId: asString(item?.serviceId) ?? '',
      authMethod: asString(authRecord?.method),
    }
  })

  const profilesRecord = asRecord(data.profiles) ?? {}
  const profileLabels: Record<string, string> = {}
  for (const [key, value] of Object.entries(profilesRecord)) {
    const item = asRecord(value)
    const id = asString(item?.id) ?? key
    const label = asString(item?.label)
    if (label) profileLabels[id] = label
  }

  const statusesRecord = asRecord(data.statuses) ?? {}
  const statuses: Record<string, InferenceStatusItem> = {}
  for (const [key, value] of Object.entries(statusesRecord)) {
    const item = asRecord(value)
    if (!item) continue
    const lastCall = asRecord(item.lastCall)
    statuses[key] = {
      status: asString(item.status) ?? 'unknown',
      environment: asString(item.environment),
      preparation: asString(item.preparation),
      lastCallOutcome: asString(lastCall?.outcome),
    }
  }

  const rawDeployment = Array.isArray(data.deployment) ? data.deployment : []
  const deployment: InferenceDeploymentItem[] = rawDeployment
    .map((entry): InferenceDeploymentItem | null => {
      const item = asRecord(entry)
      if (!item) return null
      const id = asString(item.id)
      const model = asString(item.model)
      const accountId = asString(item.accountId)
      if (!id || !model || !accountId) return null
      const label = asString(item.label)
      if (label && !profileLabels[id]) profileLabels[id] = label
      const definition = asRecord(item.definition)
      return {
        id,
        label,
        model,
        accountId,
        kinds: asStringArray(definition?.kinds),
      }
    })
    .filter((item): item is InferenceDeploymentItem => item !== null)

  return {
    revision: typeof data.revision === 'number' && Number.isFinite(data.revision) ? data.revision : 0,
    ownerId: asString(data.ownerId),
    services,
    accounts,
    profileCount: Object.keys(profilesRecord).length,
    profileLabels,
    statuses,
    deployment,
    purposes: asRecord(data.purposes) ?? undefined,
  }
}

function resolveProfileLabel(id: string, profileLabels: Record<string, string>): string {
  return profileLabels[id] ? `${profileLabels[id]} (${id})` : id
}

function extractPurposeRows(
  purposes: Record<string, unknown> | undefined,
  profileLabels: Record<string, string>,
  t: (message: string, values?: readonly unknown[]) => string,
): PurposeDisplayRow[] {
  if (!purposes) return []
  const rows: PurposeDisplayRow[] = []
  const labelFor = (id: string) => resolveProfileLabel(id, profileLabels)

  const knownFlatLabels: Record<string, string> = {
    chat: t('默认聊天'),
    summary: t('摘要'),
    perception: t('识图与感知'),
    vision: t('视觉理解'),
    image: t('图像生成'),
    ambient: t('群聊插话'),
  }

  const defaults = asRecord(purposes.defaults)
  if (defaults) {
    const chat = asString(defaults.chat)
    if (chat) {
      rows.push({
        key: 'defaults.chat',
        label: t('默认聊天'),
        primary: labelFor(chat),
        fallbacks: asStringArray(defaults.chatFallbacks).map(labelFor),
      })
    }
    const summary = asString(defaults.summary)
    if (summary) {
      rows.push({
        key: 'defaults.summary',
        label: t('摘要'),
        primary: labelFor(summary),
        fallbacks: asStringArray(defaults.summaryFallbacks).map(labelFor),
      })
    }
    const perception = asRecord(defaults.perception)
    const perceptionProfile = asString(perception?.profile) ?? asString(defaults.perception)
    if (perceptionProfile) {
      rows.push({
        key: 'defaults.perception',
        label: t('识图与感知'),
        primary: labelFor(perceptionProfile),
        fallbacks: asStringArray(perception?.fallbacks).map(labelFor),
      })
    }
    const image = asString(defaults.image)
    if (image) {
      rows.push({
        key: 'defaults.image',
        label: t('图像生成'),
        primary: labelFor(image),
        fallbacks: [],
      })
    }
    if (!purposes.ambient) {
      const legacyAmbient = asString(defaults.ambient)
      if (legacyAmbient) {
        rows.push({
          key: 'defaults.ambient',
          label: t('群聊插话'),
          primary: labelFor(legacyAmbient),
          fallbacks: asStringArray(defaults.ambientFallbacks).map(labelFor),
        })
      }
    }
  }

  if (purposes.ambient !== undefined) {
    const ambientStr = asString(purposes.ambient)
    const ambientObj = asRecord(purposes.ambient)
    if (ambientStr) {
      rows.push({
        key: 'ambient',
        label: t('群聊插话'),
        primary: labelFor(ambientStr),
        fallbacks: [],
      })
    } else if (ambientObj) {
      const profile = asString(ambientObj.profile)
      const metaParts: string[] = []
      const mode = asString(ambientObj.mode)
      if (mode) metaParts.push(mode)
      if (typeof ambientObj.minConfidence === 'number') metaParts.push(`≥ ${ambientObj.minConfidence}`)
      rows.push({
        key: 'ambient',
        label: t('群聊插话'),
        primary: profile ? labelFor(profile) : t('继承默认聊天'),
        fallbacks: asStringArray(ambientObj.fallbacks).map(labelFor),
        meta: metaParts.length > 0 ? metaParts.join(' · ') : undefined,
      })
    }
  }

  const agents = asRecord(purposes.agents)
  const agentFallbacks = asRecord(purposes.agentFallbacks)
  if (agents) {
    for (const [agentName, value] of Object.entries(agents)) {
      const profile = asString(value)
      if (!profile) continue
      rows.push({
        key: `agents.${agentName}`,
        label: `Agent · ${agentName}`,
        primary: labelFor(profile),
        fallbacks: asStringArray(agentFallbacks?.[agentName]).map(labelFor),
      })
    }
  }

  const decisions = asRecord(purposes.decisions)
  if (decisions) {
    for (const [decisionName, value] of Object.entries(decisions)) {
      const policy = asRecord(value)
      const profile = asString(policy?.profile) ?? asString(value)
      const mode = asString(policy?.mode)
      if (!profile && !mode) continue
      rows.push({
        key: `decisions.${decisionName}`,
        label: `${t('决策')} · ${decisionName}`,
        primary: profile ? labelFor(profile) : t('默认'),
        fallbacks: [],
        meta: mode,
      })
    }
  }

  const scopedGroups: Array<[string, string]> = [
    ['adapters', t('适配器')],
    ['endpoints', t('端点')],
    ['scenes', t('会话')],
  ]
  for (const [groupKey, groupLabel] of scopedGroups) {
    const group = asRecord(purposes[groupKey])
    if (!group) continue
    for (const [scopeId, value] of Object.entries(group)) {
      const entry = asRecord(value)
      if (!entry) continue
      const chat = asString(entry.chat)
      if (chat) {
        rows.push({
          key: `${groupKey}.${scopeId}.chat`,
          label: `${groupLabel} · ${scopeId}`,
          primary: labelFor(chat),
          fallbacks: asStringArray(entry.chatFallbacks).map(labelFor),
        })
      }
      const perception = asRecord(entry.perception)
      const perceptionProfile = asString(perception?.profile)
      if (perceptionProfile) {
        rows.push({
          key: `${groupKey}.${scopeId}.perception`,
          label: `${groupLabel} · ${scopeId} (${t('识图与感知')})`,
          primary: labelFor(perceptionProfile),
          fallbacks: asStringArray(perception?.fallbacks).map(labelFor),
        })
      }
    }
  }

  const handledKeys = new Set(['defaults', 'ambient', 'agents', 'agentFallbacks', 'decisions', 'adapters', 'endpoints', 'scenes'])
  for (const [key, value] of Object.entries(purposes)) {
    if (handledKeys.has(key)) continue
    const label = knownFlatLabels[key] ?? key
    const str = asString(value)
    if (str) {
      rows.push({ key, label, primary: labelFor(str), fallbacks: [] })
      continue
    }
    const arr = asStringArray(value)
    if (arr.length > 0) {
      rows.push({ key, label, primary: labelFor(arr[0]), fallbacks: arr.slice(1).map(labelFor) })
      continue
    }
    const obj = asRecord(value)
    if (obj) {
      const primary = asString(obj.profile) ?? asString(obj.primary) ?? asString(obj.model)
      if (primary) {
        rows.push({
          key,
          label,
          primary: labelFor(primary),
          fallbacks: asStringArray(obj.fallbacks).map(labelFor),
          meta: asString(obj.mode),
        })
      } else {
        for (const [subKey, subVal] of Object.entries(obj)) {
          const subStr = asString(subVal)
          if (subStr) {
            rows.push({
              key: `${key}.${subKey}`,
              label: `${label} · ${subKey}`,
              primary: labelFor(subStr),
              fallbacks: [],
            })
          }
        }
      }
    }
  }

  return rows
}

function resolveStatusPresentation(
  statusItem: InferenceStatusItem | undefined,
  t: (message: string) => string,
): { label: string; dotClass: string; badgeClass: string } | null {
  if (!statusItem) return null
  if (statusItem.environment === 'missing') {
    return {
      label: t('环境变量缺失'),
      dotClass: 'bg-rose-500',
      badgeClass: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    }
  }
  switch (statusItem.status) {
    case 'ready':
      return {
        label: t('就绪'),
        dotClass: 'bg-emerald-500',
        badgeClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      }
    case 'authenticated':
      return {
        label: t('已认证'),
        dotClass: 'bg-emerald-500',
        badgeClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      }
    case 'pending':
      return {
        label: statusItem.preparation === 'required' ? t('需要准备') : t('待处理'),
        dotClass: 'bg-amber-500',
        badgeClass: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      }
    case 'expired':
      return {
        label: t('已过期'),
        dotClass: 'bg-rose-500',
        badgeClass: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
      }
    case 'failed':
    case 'error':
      return {
        label: t('异常'),
        dotClass: 'bg-rose-500',
        badgeClass: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
      }
    case 'unconfigured':
      return {
        label: t('未配置'),
        dotClass: 'bg-muted-foreground/60',
        badgeClass: 'border-border/70 bg-muted/50 text-muted-foreground',
      }
    default:
      return {
        label: statusItem.status,
        dotClass: 'bg-muted-foreground/60',
        badgeClass: 'border-border/70 bg-muted/50 text-muted-foreground',
      }
  }
}

function isAiRouteUnavailable(status: number, body: unknown): boolean {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  const code = typeof record?.code === 'string' ? record.code : undefined
  const error = typeof record?.error === 'string' ? record.error : undefined
  const outcome = typeof record?.requestOutcome === 'string' ? record.requestOutcome : undefined
  if (status === 404 || status === 501) return true
  if (
    status === 403 &&
    error === 'Route is not registered with a Console permission' &&
    (outcome === undefined || outcome === 'not-dispatched')
  ) {
    return true
  }
  return code === 'agent_unavailable' || code === 'ai_unavailable'
}

export function ModelPolicySettings({ connectionScope }: { connectionScope: string }) {
  const i18n = useI18n()
  const [view, setView] = useState<ModelPolicyView | null>(null)
  const [inferenceView, setInferenceView] = useState<InferenceViewData | null>(null)
  const [draft, setDraft] = useState<ModelPolicyRefs>({})
  const [loading, setLoading] = useState(false), [saving, setSaving] = useState(false)
  const [error, setError] = useState(''), [blocked, setBlocked] = useState(false)
  const [aiUnavailable, setAiUnavailable] = useState(false)
  const sceneOffset = useRef(0)
  const sequence = useRef(0), alive = useRef(true)
  const controller = useRef<AbortController | null>(null)
  const current = (id: number) => alive.current && sequence.current === id && isInboxCacheScopeActive(connectionScope)
  async function load() {
    if (!isInboxCacheScopeActive(connectionScope)) return
    const id = ++sequence.current
    controller.current?.abort(); controller.current = new AbortController()
    setLoading(true); setError(''); setAiUnavailable(false)
    let failure = modelPolicyFailure()
    try {
      const response = await apiFetch('/api/agent/model-policy', { signal: controller.current.signal })
      const body = await response.json().catch(() => null)
      if (!current(id)) return
      if (!response.ok || body?.success !== true) {
        if (isAiRouteUnavailable(response.status, body)) {
          const inferenceResponse = await apiFetch('/api/agent/inference', { signal: controller.current.signal })
          const inferenceBody = await inferenceResponse.json().catch(() => null)
          if (!current(id)) return
          if (inferenceResponse.ok && inferenceBody?.success === true) {
            const parsed = parseInferenceView(inferenceBody.data)
            if (parsed) {
              setView(null); setInferenceView(parsed); setBlocked(false); setAiUnavailable(false); setError('')
              return
            }
          }
          if (isAiRouteUnavailable(inferenceResponse.status, inferenceBody)) {
            setView(null); setInferenceView(null); setBlocked(true); setAiUnavailable(true); setError('')
            return
          }
          failure = modelPolicyFailure(inferenceResponse.status, inferenceBody?.code); throw new Error('read_failed')
        }
        failure = modelPolicyFailure(response.status, body?.code); throw new Error('read_failed')
      }
      const next = readModelPolicyView(body)
      setView(next); setInferenceView(null); setDraft(next.refsOverride); setBlocked(false); setAiUnavailable(false); sceneOffset.current = 0
    } catch { if (current(id)) { setBlocked(true); setError(failure) } }
    finally { if (current(id)) setLoading(false) }
  }
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; sequence.current++; controller.current?.abort() } }, [connectionScope])
  async function loadScenes() {
    if (!view || loading || saving || !isInboxCacheScopeActive(connectionScope)) return
    const id = ++sequence.current
    setLoading(true)
    try {
      const response = await apiFetch(`/api/agent/model-policy?targetsLimit=50&targetsOffset=${sceneOffset.current}`)
      const body = await response.json()
      if (!current(id)) return
      if (!response.ok || body.success !== true) { setError(modelPolicyFailure(response.status, body.code)); return }
      const next = readModelPolicyView(body)
      if (next.rootId !== view.rootId || !next.targets) throw new Error('invalid_response')
      setView(previous => previous ? { ...previous, targets: { ...next.targets!, scenes: [...new Map([
        ...(previous.targets?.scenes ?? []), ...next.targets!.scenes,
      ].map(row => [policyAddressKey(row.address), row])).values()] } } : previous)
      if (next.targets.scenesAvailable) sceneOffset.current += 50
    } catch { if (current(id)) setError(modelPolicyFailure()) }
    finally { if (current(id)) setLoading(false) }
  }
  async function save() {
    if (!view || blocked || loading || saving || !isInboxCacheScopeActive(connectionScope)) return
    let refsOverride: ModelPolicyRefs
    try { refsOverride = readModelPolicyRefs(draft) } catch { setError(modelPolicyFailure(400)); return }
    const id = ++sequence.current
    let failure = modelPolicyFailure(undefined, undefined, true), block = true
    setSaving(true); setError('')
    try {
      const response = await apiFetch('/api/agent/model-policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: view.revision, refsOverride }) })
      const body = await response.json()
      if (!current(id)) return
      if (!response.ok || body.success !== true) { failure = modelPolicyFailure(response.status, body.code, true); block = response.status !== 400; throw new Error('write_failed') }
      const next = readModelPolicyView(body)
      setView(next); setDraft(next.refsOverride)
    } catch {
      if (current(id)) { setBlocked(block); setError(failure) }
    } finally { if (current(id)) setSaving(false) }
  }
  if (inferenceView && !view) {
    const purposeRows = extractPurposeRows(inferenceView.purposes, inferenceView.profileLabels, i18n.t)
    const kpiItems = [
      { label: i18n.t('推理服务'), value: inferenceView.services.length, icon: Server },
      { label: i18n.t('已接入账号'), value: inferenceView.accounts.length, icon: KeyRound },
      { label: i18n.t('模型配置'), value: inferenceView.profileCount, icon: Layers },
      { label: i18n.t('已部署模型'), value: inferenceView.deployment.length, icon: Cpu },
    ]
    return (
      <section className="min-w-0 space-y-5" aria-label={i18n.t('AI 推理与模型路由')}>
        <header className="console-glass-card rounded-[22px] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3.5 min-w-0">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
                aria-hidden="true"
              >
                <Sparkles className="h-5 w-5" />
              </span>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold tracking-tight text-foreground">
                    {i18n.t('AI 推理与模型路由')}
                  </h3>
                  <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {i18n.t('修订 #{0}', [inferenceView.revision])}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {i18n.t('当前由推理图驱动，模型路由配置位于 ai.plan.yml')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="console-glass-pill h-9 w-9 rounded-full p-0"
                    onClick={() => void load()}
                    disabled={loading}
                    aria-label={i18n.t('刷新')}
                  >
                    <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{i18n.t('刷新')}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    size="icon"
                    className="h-9 w-9 rounded-full p-0"
                    aria-label={i18n.t('编辑 ai.plan.yml')}
                  >
                    <Link to="/files">
                      <FileCode2 className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{i18n.t('编辑 ai.plan.yml')}</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </header>

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {i18n.t(error)}
              <Button variant="outline" size="sm" className="ml-2" onClick={() => void load()} disabled={loading}>
                {i18n.t('重新读取')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {kpiItems.map((item) => {
            const Icon = item.icon
            return (
              <div
                key={item.label}
                className="console-glass-card flex min-w-0 flex-col gap-2 rounded-[20px] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-muted-foreground">{item.label}</span>
                  <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground/75" aria-hidden="true" />
                </div>
                <strong className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {i18n.number(item.value)}
                </strong>
              </div>
            )
          })}
        </div>

        <section className="console-glass-card rounded-[22px] p-5 sm:p-6 space-y-4" aria-label={i18n.t('已部署模型')}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Cpu className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <h4 className="text-sm font-semibold tracking-tight text-foreground">{i18n.t('已部署模型')}</h4>
            </div>
            <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
              {i18n.number(inferenceView.deployment.length)}
            </span>
          </div>

          {inferenceView.deployment.length > 0 ? (
            <ul className="space-y-2.5">
              {inferenceView.deployment.map((item) => {
                const status = resolveStatusPresentation(inferenceView.statuses[item.accountId], i18n.t)
                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-background/45 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-white/[0.03]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {item.label || item.id}
                        </span>
                        {item.label && item.label !== item.id ? (
                          <code className="truncate rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {item.id}
                          </code>
                        ) : null}
                        {item.kinds.map((kind) => (
                          <span
                            key={kind}
                            className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground"
                          >
                            {kind}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <code className="rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 font-mono text-xs text-foreground">
                        {item.model}
                      </code>
                      <span className="console-glass-pill px-2.5 py-0.5 text-xs text-muted-foreground">
                        {item.accountId}
                      </span>
                      {status ? (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`} aria-hidden="true" />
                          {status.label}
                        </span>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              {i18n.t('暂未部署模型配置')}
            </p>
          )}
        </section>

        {purposeRows.length > 0 ? (
          <section className="console-glass-card rounded-[22px] p-5 sm:p-6 space-y-4" aria-label={i18n.t('用途分配')}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Route className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <h4 className="text-sm font-semibold tracking-tight text-foreground">{i18n.t('用途分配')}</h4>
              </div>
              <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                {i18n.number(purposeRows.length)}
              </span>
            </div>

            <div className="divide-y divide-border/50 rounded-2xl border border-border/60 bg-background/40 dark:bg-white/[0.02]">
              {purposeRows.map((row) => (
                <div
                  key={row.key}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{row.label}</span>
                    <code className="hidden truncate rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline">
                      {row.key}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium text-foreground">
                      {row.primary}
                    </span>
                    {row.fallbacks.length > 0 ? (
                      <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        <span className="text-[11px]">{i18n.t('备用')}:</span>
                        {row.fallbacks.map((fallback, index) => (
                          <span
                            key={`${row.key}-fb-${index}`}
                            className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground"
                          >
                            {fallback}
                          </span>
                        ))}
                      </span>
                    ) : null}
                    {row.meta ? (
                      <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                        {row.meta}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="console-glass-card rounded-[22px] p-5 space-y-3" aria-label={i18n.t('推理服务')}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Server className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <h4 className="text-sm font-semibold tracking-tight text-foreground">{i18n.t('推理服务')}</h4>
              </div>
              <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                {i18n.number(inferenceView.services.length)}
              </span>
            </div>

            {inferenceView.services.length > 0 ? (
              <ul className="space-y-2">
                {inferenceView.services.map((service) => (
                  <li
                    key={service.id}
                    className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-background/45 px-3.5 py-2.5 dark:bg-white/[0.03]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {service.label || service.id}
                        </span>
                        {service.driverId ? (
                          <code className="shrink-0 rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {service.driverId}
                          </code>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {i18n.t('{0} 个模型', [service.modelCount])}
                      </span>
                    </div>
                    {service.baseUrl ? (
                      <span className="truncate font-mono text-[11px] text-muted-foreground" title={service.baseUrl}>
                        {service.baseUrl}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{i18n.t('暂无推理服务')}</p>
            )}
          </section>

          <section className="console-glass-card rounded-[22px] p-5 space-y-3" aria-label={i18n.t('已接入账号')}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <h4 className="text-sm font-semibold tracking-tight text-foreground">{i18n.t('已接入账号')}</h4>
              </div>
              <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                {i18n.number(inferenceView.accounts.length)}
              </span>
            </div>

            {inferenceView.accounts.length > 0 ? (
              <ul className="space-y-2">
                {inferenceView.accounts.map((account) => {
                  const status = resolveStatusPresentation(inferenceView.statuses[account.id], i18n.t)
                  return (
                    <li
                      key={account.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/45 px-3.5 py-2.5 dark:bg-white/[0.03]"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {account.label || account.id}
                        </span>
                        {account.serviceId ? (
                          <code className="truncate rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {account.serviceId}
                          </code>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {account.authMethod ? (
                          <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {account.authMethod}
                          </span>
                        ) : null}
                        {status ? (
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${status.badgeClass}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`} aria-hidden="true" />
                            {status.label}
                          </span>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{i18n.t('暂无已接入账号')}</p>
            )}
          </section>
        </div>
      </section>
    )
  }
  if (aiUnavailable && !view) {
    return (
      <section
        className="console-glass-card p-6 sm:p-7"
        aria-label={i18n.t('运行时模型策略')}
        role="status"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
              aria-hidden="true"
            >
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0 space-y-1.5">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {i18n.t('AI 能力尚未启用')}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {i18n.t('当前项目运行在轻量 IM 模式，尚未安装或启用 AI Agent 能力。')}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <Button asChild size="sm" className="rounded-full">
                  <Link to="/plugins?tab=marketplace">
                    <Store className="h-3.5 w-3.5" aria-hidden="true" />
                    {i18n.t('前往功能商店')}
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="console-glass-pill rounded-full">
                  <a href="https://zhin.js.org/ai" target="_blank" rel="noopener noreferrer">
                    {i18n.t('查看 AI 文档')}
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-full text-muted-foreground hover:text-foreground"
                  onClick={() => void load()}
                  disabled={loading}
                >
                  <RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden="true" />
                  {i18n.t('重新读取')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>
    )
  }
  return <Card className="p-4 space-y-4" aria-label={i18n.t('运行时模型策略')}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{i18n.t('运行时模型策略')}</h3>
      <Button size="sm" onClick={() => void save()} disabled={!view || loading || saving || blocked}>{saving ? <Loader2 className="animate-spin" /> : <Save />}{i18n.t('保存模型策略')}</Button></div>
    <p className="text-sm text-muted-foreground">{i18n.t('下一轮生效；清空覆盖项可恢复继承。')}</p>
    {error ? <Alert variant="destructive"><AlertDescription>{i18n.t(error)}<Button variant="outline" size="sm" className="ml-2" onClick={() => void load()} disabled={loading || saving}>{i18n.t('重新读取')}</Button></AlertDescription></Alert> : null}
    {loading && !view ? <p role="status">{i18n.t('正在读取模型策略…')}</p> : null}
    {view ? <><details><summary className="cursor-pointer text-sm">{i18n.t('配置文件默认值')}</summary><pre className="mt-2 whitespace-pre-wrap break-words text-xs">{JSON.stringify(view.baseline, null, 2)}</pre></details>
      <fieldset disabled={loading || saving}><ModelPolicyScopeEditor view={view} draft={draft} onChange={value => { setDraft(value); if (!blocked) setError('') }} onLoadScenes={() => void loadScenes()} loading={loading} /></fieldset></> : null}
  </Card>
}
