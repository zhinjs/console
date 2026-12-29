import { useEffect, useRef, useState, type ReactElement } from 'react'
import {
  CheckCircle2,
  FlaskConical,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ErrorAlert,
  SelectField,
  useConfirm,
} from '@zhin.js/ui'
import { useI18n } from '../../i18n'
import { useToast } from '../../components/toast'
import { StatusState } from '../../components/StatusState'
import AmbientEngagementPage from '../ambient-engagement'
import { useInferenceManagement } from './useInferenceManagement'
import { QuickSetupCard } from './QuickSetupCard'
import {
  cleanFallbacks,
  describeProbe,
  inferenceError,
  InferenceRequestError,
  profileSelectorLabel,
  profileSelectorLabels,
  profileServiceGroups,
  purposePlan,
  purposeProfileChoices,
  quickSetupDrivers,
  supportsPurposeFallbacks,
  type Owner,
  type ProbeResult,
  type Purposes,
  type Targets,
} from './model.mjs'
import {
  ambientJudgeChoices,
  ambientJudgeSupport,
  readAmbientJudgeView,
  type AmbientJudgeView,
} from './ambient-judge-model.mjs'
import {
  FOLLOW_CHAT_VALUE,
  UNSET_VALUE,
  modelCardStatus,
  summarizeMorePurposes,
} from './one-screen-model.mjs'

export interface OneScreenConfigProps {
  connectionScope?: string
  /** Owners the page already read on opening (see `useInferenceManagement`). */
  takeOwners?: () => Owner[] | undefined
  onOpenAdvanced: (extra?: { tab?: string; account?: string; purpose?: string }) => void
}

interface ProbeOutcome {
  ok: boolean
  text: string
}

export function OneScreenConfig({ connectionScope, takeOwners, onOpenAdvanced }: OneScreenConfigProps): ReactElement {
  const i18n = useI18n()
  const toast = useToast()
  const m = useInferenceManagement(connectionScope, undefined, takeOwners)
  const { confirm, ConfirmDialog } = useConfirm()

  const [targets, setTargets] = useState<Targets | null>(null)
  const [judgeRead, setJudgeRead] = useState<{ judge: AmbientJudgeView | null; error: unknown } | null>(null)
  // The 群聊插话 card reads the judge as it opens, in the same tick as the read below (child effects run
  // first): that read uses the request just sent. Any later one sends its own.
  const sentJudge = useRef<Promise<unknown> | null>(null)
  const shareJudge = (request: Promise<unknown>) => {
    sentJudge.current = request
    queueMicrotask(() => { if (sentJudge.current === request) sentJudge.current = null })
  }
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [probingId, setProbingId] = useState<string | null>(null)
  const [probeResults, setProbeResults] = useState<Record<string, ProbeOutcome>>({})

  const view = m.view

  useEffect(() => {
    if (!view?.hostAdministrator) {
      setTargets(null)
      setJudgeRead(null)
      return
    }
    let cancelled = false
    void m.request<Targets>('/targets')
      .then((next) => { if (!cancelled && m.active()) setTargets(next) })
      .catch(() => { if (!cancelled && m.active()) setTargets(null) })
    void (sentJudge.current ?? m.request<unknown>('/ambient-judge'))
      .then((data) => { if (!cancelled && m.active()) setJudgeRead({ judge: readAmbientJudgeView(data), error: null }) })
      .catch((error: unknown) => { if (!cancelled && m.active()) setJudgeRead({ judge: null, error }) })
    return () => { cancelled = true }
  }, [view?.rootId, view?.revision, view?.hostAdministrator]) // eslint-disable-line react-hooks/exhaustive-deps

  const locked = !m.canConfigure || m.busy || !!m.pending

  async function probeProfile(profileId: string) {
    if (!profileId || probingId) return
    setProbingId(profileId)
    try {
      const result = await m.request<ProbeResult>('/probe', { profileId })
      if (!m.active()) return
      const ok = result.status === 'ok'
      const text = describeProbe(result, i18n.locale)
      setProbeResults((prev) => ({ ...prev, [profileId]: { ok, text } }))
      if (ok) toast.success(text)
      else toast.error(text)
    } catch (error) {
      if (!m.active()) return
      const text = error instanceof InferenceRequestError && error.code === 'not-installed'
        ? i18n.t("当前 Host 版本暂不支持快速连通性测试。")
        : inferenceError(error, i18n.locale)
      setProbeResults((prev) => ({ ...prev, [profileId]: { ok: false, text } }))
      toast.error(text)
    } finally {
      if (m.active()) setProbingId(null)
    }
  }

  async function savePurposesUpdate(
    mutate: (next: Purposes) => void,
    options?: { ambientProfile?: string | null; successMessage?: string },
  ) {
    if (!view?.purposes || !m.source || locked) return
    const next = structuredClone(view.purposes)
    mutate(next)
    const support = ambientJudgeSupport({ view, judge: judgeRead?.judge, judgeError: judgeRead?.error })
    let ambientJudge: { entry: NonNullable<Purposes['ambient']> | undefined } | undefined
    if (support === 'merged') {
      if (options?.ambientProfile !== undefined) {
        const basePolicy = judgeRead?.judge?.policy ?? view.purposes.ambient ?? {}
        const entry = {
          ...basePolicy,
          ...(Array.isArray(basePolicy.fallbacks) ? { fallbacks: [...basePolicy.fallbacks] } : {}),
        }
        if (options.ambientProfile) {
          entry.profile = options.ambientProfile
          if (Array.isArray(entry.fallbacks)) {
            const cleaned = cleanFallbacks(options.ambientProfile, entry.fallbacks)
            if (cleaned.length > 0) entry.fallbacks = cleaned
            else delete entry.fallbacks
          }
          if (entry.compare === options.ambientProfile) delete entry.compare
        } else {
          delete entry.profile
          delete entry.fallbacks
        }
        ambientJudge = { entry }
      } else {
        ambientJudge = { entry: undefined }
      }
    } else if (options?.ambientProfile !== undefined) {
      if (options.ambientProfile) next.defaults.ambient = options.ambientProfile
      else delete next.defaults.ambient
    }
    const purposes = purposePlan(next, view.purposes, {
      fallbacks: supportsPurposeFallbacks(view),
      ambientJudge,
    })
    const ok = await m.savePlan({ version: 1, purposes }, { source: m.source })
    if (ok && options?.successMessage) {
      toast.success(options.successMessage)
    }
  }

  async function deleteProfile(profileId: string, label: string) {
    if (!m.source || locked) return
    const confirmed = await confirm({
      title: i18n.t("删除模型？"),
      description: i18n.t("将从可用模型列表移除「{0}」。底层账号与密钥会保留。", [label]),
      confirmLabel: i18n.t("删除"),
      variant: 'destructive',
    })
    if (!confirmed) return
    const ok = await m.savePlan({ version: 1, remove: { profiles: [profileId] } }, { source: m.source })
    if (ok) toast.success(i18n.t("已删除模型 {0}", [label]))
  }

  if (!connectionScope) {
    return (
      <Card className="p-5 text-sm text-muted-foreground" role="status">
        {i18n.t("请先连接并登录 Host。")}
      </Card>
    )
  }

  if (!view) {
    if (m.busy) {
      return <StatusState kind="loading" compact title={i18n.t("正在读取模型配置…")} />
    }
    if (m.readError) {
      return <StatusState kind="error" compact description={m.readError.text} error={m.readError.detail} onRetry={() => void m.load()} />
    }
    if (m.error) {
      return <ErrorAlert error={m.error} />
    }
    return <StatusState kind="loading" compact title={i18n.t("正在读取模型配置…")} />
  }

  const languageChoices = purposeProfileChoices(view, 'language', i18n.locale)
  const imageChoices = purposeProfileChoices(view, 'image', i18n.locale)
  const judgeChoices = ambientJudgeChoices(view, i18n.locale)
  const selectorLabels = profileSelectorLabels(view)
  const optionLabel = (profileId: string) => profileSelectorLabel(view, profileId, selectorLabels)
  const compareChoices = judgeChoices.map((choice) => ({ value: choice.value, label: optionLabel(choice.value) }))
  const serviceGroups = profileServiceGroups(view, i18n.locale)
  const totalProfiles = Object.keys(view.profiles).length
  const canQuickAdd = view.hostAdministrator && m.canConfigure && quickSetupDrivers(view).length > 0

  const purposes = view.purposes
  const chatId = purposes?.defaults?.chat ?? ''
  const chatFallbacks = purposes?.defaults?.chatFallbacks ?? []
  const judgePolicy = judgeRead?.judge?.policy ?? purposes?.ambient
  const agents = targets?.agents ?? []
  const moreSummary = summarizeMorePurposes(purposes, judgePolicy, agents)
  const showFallbacks = supportsPurposeFallbacks(view)
  const availableFallbacks = languageChoices.filter(
    (choice) => choice.value !== chatId && !chatFallbacks.includes(choice.value),
  )
  const chatProbe = chatId ? probeResults[chatId] : undefined

  const languageOptions = languageChoices.map((choice) => ({
    value: choice.value,
    label: optionLabel(choice.value),
  }))

  const followChatLanguageOptions = [
    { value: FOLLOW_CHAT_VALUE, label: i18n.t("跟随聊天模型") },
    ...languageOptions,
  ]

  const imageOptions = [
    { value: UNSET_VALUE, label: i18n.t("未配置") },
    ...imageChoices.map((choice) => ({ value: choice.value, label: optionLabel(choice.value) })),
  ]

  const ambientJudgeOptions = [
    { value: FOLLOW_CHAT_VALUE, label: i18n.t("跟随聊天模型") },
    ...judgeChoices.map((choice) => ({ value: choice.value, label: optionLabel(choice.value) })),
  ]

  return (
    <div className="console-aihub-stack" data-ai-one-screen-config="">
      {ConfirmDialog}

      {!m.canConfigure ? (
        <Alert role="note" data-inference-read-only="">
          <AlertDescription>{i18n.t("当前身份只能查看，修改模型配置需要 agent.configure 权限。")}</AlertDescription>
        </Alert>
      ) : null}

      {m.readError ? (
        <StatusState kind="error" compact description={m.readError.text} error={m.readError.detail} onRetry={() => void m.load()} />
      ) : null}
      {m.error ? <ErrorAlert error={m.error} /> : null}

      {m.pending ? (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{i18n.t("上次保存结果待确认。")}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void m.queryPending()}
              disabled={m.busy}
            >
              {i18n.t("查询保存结果")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Card 1: 正在使用 */}
      {view.hostAdministrator && purposes ? (
        <Card data-ai-card="in-use">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base">{i18n.t("正在使用")}</CardTitle>
              <CardDescription>{i18n.t("所有对话默认使用这里选定的模型，按需为特定场景单独覆盖")}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {m.owners.length > 1 ? (
                <SelectField
                  className="w-44"
                  aria-label={i18n.t("模型管理身份")}
                  value={m.ownerId}
                  onValueChange={m.setOwnerId}
                  disabled={m.busy}
                  options={m.owners.map((owner) => ({ value: owner.id, label: owner.label }))}
                />
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={i18n.t("重新读取模型配置")}
                onClick={() => void m.load()}
                disabled={m.busy}
              >
                <RefreshCw className={m.busy ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden="true" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Primary row: 默认聊天模型 */}
            <div className="console-aihub-primary-row">
              <div className="min-w-0 flex-1 space-y-1.5">
                <label className="block text-sm font-medium text-foreground">
                  {i18n.t("默认聊天模型")}
                </label>
                {languageOptions.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1 sm:max-w-md">
                      <SelectField
                        aria-label={i18n.t("默认聊天模型")}
                        disabled={locked}
                        value={chatId || UNSET_VALUE}
                        onValueChange={(value) => {
                          if (value === UNSET_VALUE || value === chatId) return
                          void savePurposesUpdate(
                            (next) => {
                              next.defaults.chat = value
                              if (Array.isArray(next.defaults.chatFallbacks)) {
                                next.defaults.chatFallbacks = cleanFallbacks(value, next.defaults.chatFallbacks)
                              }
                            },
                            { successMessage: i18n.t("已更新默认聊天模型") },
                          )
                        }}
                        options={
                          chatId
                            ? languageOptions
                            : [{ value: UNSET_VALUE, label: i18n.t("请选择默认聊天模型") }, ...languageOptions]
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={!chatId || probingId !== null || m.busy}
                      onClick={() => void probeProfile(chatId)}
                    >
                      {probingId === chatId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {i18n.t("测试连通")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 rounded-[var(--console-radius-2)] bg-[hsl(var(--console-sunken))] px-3.5 py-3 text-sm text-muted-foreground">
                    <span>{i18n.t("还没有可用的聊天模型，先添加一个即可开始对话。")}</span>
                    {canQuickAdd ? (
                      <Button type="button" variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        {i18n.t("添加模型")}
                      </Button>
                    ) : null}
                  </div>
                )}

                {chatProbe ? (
                  <p
                    role="status"
                    className={chatProbe.ok ? 'inline-flex items-center gap-1.5 text-xs text-primary' : 'inline-flex items-center gap-1.5 text-xs text-destructive'}
                  >
                    {chatProbe.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{chatProbe.text}</span>
                  </p>
                ) : null}
              </div>
            </div>

            {/* Collapsible: 更多用途 (zero internal auxiliary deciders!) */}
            <details className="console-aihub-disclosure" data-more-purposes="">
              <summary className="console-aihub-disclosure-summary">
                <span>{i18n.t("更多用途")}</span>
                <span className="text-xs text-muted-foreground">
                  {moreSummary.customizedCount > 0
                    ? i18n.t("已自定义 {0} 项", [moreSummary.customizedCount])
                    : i18n.t("均跟随聊天模型")}
                </span>
              </summary>

              <div className="console-aihub-disclosure-body space-y-3">
                {/* 摘要 */}
                <PurposeSlotRow
                  label={i18n.t("摘要模型")}
                  hint={i18n.t("压缩长对话上下文")}
                  customized={moreSummary.summaryCustomized}
                  disabled={locked}
                  onReset={() => void savePurposesUpdate((next) => { delete next.defaults.summary }, { successMessage: i18n.t("摘要模型已恢复跟随默认聊天模型") })}
                >
                  <SelectField
                    aria-label={i18n.t("摘要模型")}
                    disabled={locked}
                    value={purposes.defaults.summary || FOLLOW_CHAT_VALUE}
                    onValueChange={(value) => void savePurposesUpdate(
                      (next) => {
                        if (value === FOLLOW_CHAT_VALUE) delete next.defaults.summary
                        else next.defaults.summary = value
                      },
                      { successMessage: i18n.t("已更新摘要模型") },
                    )}
                    options={followChatLanguageOptions}
                  />
                </PurposeSlotRow>

                {/* 识图 */}
                <PurposeSlotRow
                  label={i18n.t("识图模型")}
                  hint={i18n.t("理解图片与视觉消息")}
                  customized={moreSummary.perceptionCustomized}
                  disabled={locked}
                  onReset={() => void savePurposesUpdate((next) => { delete next.defaults.perception }, { successMessage: i18n.t("识图模型已恢复跟随默认聊天模型") })}
                >
                  <SelectField
                    aria-label={i18n.t("识图模型")}
                    disabled={locked}
                    value={purposes.defaults.perception?.profile || FOLLOW_CHAT_VALUE}
                    onValueChange={(value) => void savePurposesUpdate(
                      (next) => {
                        if (value === FOLLOW_CHAT_VALUE) delete next.defaults.perception
                        else next.defaults.perception = { profile: value }
                      },
                      { successMessage: i18n.t("已更新识图模型") },
                    )}
                    options={followChatLanguageOptions}
                  />
                </PurposeSlotRow>

                {/* 生图 */}
                <PurposeSlotRow
                  label={i18n.t("生图模型")}
                  hint={i18n.t("生成图片内容")}
                  customized={moreSummary.imageCustomized}
                  disabled={locked}
                  onReset={() => void savePurposesUpdate((next) => { delete next.defaults.image }, { successMessage: i18n.t("已清除生图模型") })}
                >
                  <SelectField
                    aria-label={i18n.t("生图模型")}
                    disabled={locked || imageChoices.length === 0}
                    value={purposes.defaults.image || UNSET_VALUE}
                    onValueChange={(value) => void savePurposesUpdate(
                      (next) => {
                        if (value === UNSET_VALUE) delete next.defaults.image
                        else next.defaults.image = value
                      },
                      { successMessage: i18n.t("已更新生图模型") },
                    )}
                    options={imageOptions}
                  />
                </PurposeSlotRow>

                {/* 备用模型 */}
                {showFallbacks ? (
                  <PurposeSlotRow
                    label={i18n.t("备用模型")}
                    hint={i18n.t("默认模型失败或限流时自动切换")}
                    customized={moreSummary.fallbacksCustomized}
                    disabled={locked}
                    onReset={() => void savePurposesUpdate((next) => { delete next.defaults.chatFallbacks }, { successMessage: i18n.t("已清空备用模型") })}
                  >
                    <div className="space-y-2">
                      {chatFallbacks.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {chatFallbacks.map((fbId) => {
                            const fbLabel = optionLabel(fbId)
                            return (
                              <span key={fbId} className="console-aihub-fallback-chip">
                                <span className="truncate">{fbLabel}</span>
                                <button
                                  type="button"
                                  disabled={locked}
                                  aria-label={i18n.t("移除备用模型 {0}", [fbLabel])}
                                  className="console-aihub-fallback-remove"
                                  onClick={() => void savePurposesUpdate(
                                    (next) => {
                                      const remaining = (next.defaults.chatFallbacks ?? []).filter((id) => id !== fbId)
                                      if (remaining.length > 0) next.defaults.chatFallbacks = remaining
                                      else delete next.defaults.chatFallbacks
                                    },
                                    { successMessage: i18n.t("已更新备用模型") },
                                  )}
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </span>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">{i18n.t("未配置（默认模型失败时不自动切换）")}</p>
                      )}
                      {availableFallbacks.length > 0 ? (
                        <SelectField
                          aria-label={i18n.t("添加备用模型")}
                          disabled={locked}
                          value={UNSET_VALUE}
                          onValueChange={(value) => {
                            if (value === UNSET_VALUE) return
                            void savePurposesUpdate(
                              (next) => {
                                next.defaults.chatFallbacks = cleanFallbacks(chatId, [...(next.defaults.chatFallbacks ?? []), value])
                              },
                              { successMessage: i18n.t("已添加备用模型") },
                            )
                          }}
                          options={[
                            { value: UNSET_VALUE, label: i18n.t("+ 添加备用模型…") },
                            ...availableFallbacks.map((choice) => ({ value: choice.value, label: optionLabel(choice.value) })),
                          ]}
                        />
                      ) : null}
                    </div>
                  </PurposeSlotRow>
                ) : null}

                {/* 群聊插话判断 */}
                <PurposeSlotRow
                  label={i18n.t("群聊插话判断")}
                  hint={i18n.t("决定群聊未被 @ 时是否插话")}
                  customized={moreSummary.ambientCustomized}
                  disabled={locked}
                  onReset={() => void savePurposesUpdate(() => {}, { ambientProfile: null, successMessage: i18n.t("群聊插话判断已恢复跟随默认聊天模型") })}
                >
                  <SelectField
                    aria-label={i18n.t("群聊插话判断")}
                    disabled={locked}
                    value={moreSummary.ambientProfile || FOLLOW_CHAT_VALUE}
                    onValueChange={(value) => void savePurposesUpdate(
                      () => {},
                      {
                        ambientProfile: value === FOLLOW_CHAT_VALUE ? null : value,
                        successMessage: i18n.t("已更新群聊插话判断模型"),
                      },
                    )}
                    options={ambientJudgeOptions}
                  />
                </PurposeSlotRow>

                {/* 子助手模型 (only when >1 agent or an override exists) */}
                {moreSummary.showAgents ? (
                  <div className="space-y-2.5 border-t border-border/60 pt-3">
                    <span className="block text-xs font-medium text-muted-foreground">{i18n.t("子助手模型")}</span>
                    {(agents.length > 0
                      ? agents
                      : Object.keys(purposes.agents ?? {}).map((name) => ({ name, nickname: undefined }))
                    ).map((agent) => {
                      const assigned = purposes.agents?.[agent.name] ?? ''
                      const agentLabel = agent.nickname ? `${agent.nickname} (${agent.name})` : agent.name
                      return (
                        <PurposeSlotRow
                          key={agent.name}
                          label={agentLabel}
                          customized={Boolean(assigned)}
                          disabled={locked}
                          onReset={() => void savePurposesUpdate(
                            (next) => {
                              if (next.agents) delete next.agents[agent.name]
                            },
                            { successMessage: i18n.t("已恢复子助手默认模型") },
                          )}
                        >
                          <SelectField
                            aria-label={agentLabel}
                            disabled={locked}
                            value={assigned || FOLLOW_CHAT_VALUE}
                            onValueChange={(value) => void savePurposesUpdate(
                              (next) => {
                                next.agents ??= {}
                                if (value === FOLLOW_CHAT_VALUE) delete next.agents[agent.name]
                                else next.agents[agent.name] = value
                              },
                              { successMessage: i18n.t("已更新子助手模型") },
                            )}
                            options={followChatLanguageOptions}
                          />
                        </PurposeSlotRow>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            </details>
          </CardContent>
        </Card>
      ) : null}

      {/* Card 2: 我的模型 */}
      <Card data-ai-card="my-models">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">{i18n.t("我的模型")}</CardTitle>
              <Badge variant="secondary">{totalProfiles}</Badge>
            </div>
            <CardDescription>{i18n.t("按服务商分组管理已接入的模型与连接状态")}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {canQuickAdd ? (
              <Button type="button" variant="primary" size="sm" onClick={() => setAddModalOpen(true)} data-add-model-button="">
                <Plus className="h-4 w-4" aria-hidden="true" />
                {i18n.t("添加模型")}
              </Button>
            ) : (
              <Button type="button" variant="secondary" size="sm" onClick={() => onOpenAdvanced({ tab: 'profiles' })}>
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                {i18n.t("管理模型")}
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {serviceGroups.length === 0 ? (
            <div className="rounded-[var(--console-radius-2)] bg-[hsl(var(--console-sunken))] p-5 text-center space-y-3">
              <p className="text-sm text-muted-foreground">{i18n.t("尚未添加任何模型。")}</p>
              {canQuickAdd ? (
                <Button type="button" variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {i18n.t("添加第一个模型")}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {serviceGroups.map((group) => (
                <div key={group.key} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {group.label}
                      {group.driverLabel && group.driverLabel !== group.label ? ` · ${group.driverLabel}` : ''}
                    </span>
                    <span className="text-xs text-muted-foreground">{group.entries.length}</span>
                  </div>
                  <div className="console-aihub-model-list">
                    {group.entries.map((entry) => {
                      const { profile, account, usages } = entry
                      const status = modelCardStatus(view, profile.accountId, profile.id, i18n.locale)
                      const probe = probeResults[profile.id]
                      const isLanguage = languageChoices.some((c) => c.value === profile.id)
                      const isDefaultChat = chatId === profile.id
                      const displayName = profile.label || profile.model
                      return (
                        <div key={profile.id} className="console-aihub-model-row" data-model-row={profile.id}>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`console-aihub-status-dot is-${status.tone}`}
                                title={status.label}
                                aria-label={status.label}
                              />
                              <span className="truncate text-sm font-medium text-foreground">{displayName}</span>
                              <span className="text-xs text-muted-foreground">{status.label}</span>
                              {account?.label && account.label !== displayName ? (
                                <span className="text-xs text-muted-foreground">· {account.label}</span>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {usages && usages.length > 0 ? (
                                usages.slice(0, 4).map((usage) => (
                                  <Badge key={usage.key} variant={usage.ignored ? 'secondary' : 'outline'} className="text-[11px]">
                                    {usage.label}
                                  </Badge>
                                ))
                              ) : (
                                <span className="text-xs text-muted-foreground">{i18n.t("备用 / 未分配")}</span>
                              )}
                              {probe ? (
                                <span className={probe.ok ? 'text-xs text-primary' : 'text-xs text-destructive'}>
                                  · {probe.text}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {status.needsLogin ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => onOpenAdvanced({ tab: 'accounts', account: profile.accountId })}
                              >
                                {i18n.t("去登录")}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={probingId !== null || m.busy}
                                onClick={() => void probeProfile(profile.id)}
                              >
                                {probingId === profile.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  i18n.t("测试")
                                )}
                              </Button>
                            )}

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={i18n.t("更多操作")}
                                >
                                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {view.hostAdministrator && isLanguage && !isDefaultChat ? (
                                  <DropdownMenuItem
                                    disabled={locked}
                                    onSelect={() => void savePurposesUpdate(
                                      (next) => {
                                        next.defaults.chat = profile.id
                                        if (Array.isArray(next.defaults.chatFallbacks)) {
                                          next.defaults.chatFallbacks = cleanFallbacks(profile.id, next.defaults.chatFallbacks)
                                        }
                                      },
                                      { successMessage: i18n.t("已设为默认聊天模型") },
                                    )}
                                  >
                                    {i18n.t("设为默认聊天")}
                                  </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuItem onSelect={() => onOpenAdvanced({ tab: 'profiles' })}>
                                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                                  {i18n.t("在高级管理中编辑")}
                                </DropdownMenuItem>
                                {m.canConfigure ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      disabled={locked}
                                      className="text-destructive focus:text-destructive"
                                      onSelect={() => void deleteProfile(profile.id, displayName)}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      {i18n.t("删除模型")}
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Card 3: 群聊插话 (compact 3-setting card) */}
      <AmbientEngagementPage embedded compact compareChoices={compareChoices} onJudgeRequest={shareJudge} />

      {/* + 添加模型 Dialog (QuickSetupCard) */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{i18n.t("添加模型")}</DialogTitle>
            <DialogDescription>
              {i18n.t("选择服务商、填写 API Key（或环境变量引用）并选定模型，自动完成底层配置。")}
            </DialogDescription>
          </DialogHeader>
          <QuickSetupCard
            management={m}
            mode="add"
            embedded
            onEscapeHatch={() => {
              setAddModalOpen(false)
              onOpenAdvanced({ tab: 'accounts' })
            }}
            onComplete={() => setAddModalOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function PurposeSlotRow({
  label,
  hint,
  customized,
  disabled,
  onReset,
  children,
}: {
  label: string
  hint?: string
  customized: boolean
  disabled: boolean
  onReset: () => void
  children: ReactElement
}) {
  const i18n = useI18n()
  return (
    <div className="console-aihub-purpose-row">
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-foreground">{label}</span>
          {customized ? (
            <button
              type="button"
              disabled={disabled}
              className="console-aihub-reset-btn"
              onClick={onReset}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              {i18n.t("恢复默认")}
            </button>
          ) : null}
        </div>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="min-w-0 w-full sm:w-72 sm:min-w-[260px] sm:shrink-0">{children}</div>
    </div>
  )
}
