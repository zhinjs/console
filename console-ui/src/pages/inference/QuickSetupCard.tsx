import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Sparkles } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle, Button, Card, ErrorAlert, Input, SelectField } from '@zhin.js/ui'
import { useI18n } from '../../i18n'
import { useToast } from '../../components/toast'
import {
  buildQuickSetupPlan,
  canReferenceEnvironment,
  driverKey,
  driverLabel,
  isEnvApiKeyReference,
  quickSetupDrivers,
  quickSetupRecommendedModels,
  quickSetupRequiredOptions,
  quickSetupServiceForDriver,
  type Driver,
} from './model.mjs'
import type { InferenceManagement, InferenceSource } from './useInferenceManagement'
import './quick-setup.css'

type QuickSetupPhase = 'idle' | 'creating' | 'saving-key' | 'key-failed'

interface CreatedAccountState {
  accountId: string
  profileLabel: string
  committed: InferenceSource | null
}

function suggestedEnvReference(driver: Driver | undefined): string {
  const token = String(driver?.id ?? 'model')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
  return `env://${token || 'MODEL'}_API_KEY`
}

export interface QuickSetupCardProps {
  management: InferenceManagement
  onEscapeHatch: () => void
  onPhaseChange?: (active: boolean) => void
  onComplete?: (profileLabel: string) => void
  /** `'add'` lets users add another model without overwriting the existing default chat model. */
  mode?: 'onboarding' | 'add'
  /** Omit the outer `<Card>` shell when rendered inside a `<Dialog>`. */
  embedded?: boolean
}

/**
 * 30-second progressive onboarding / add-model card:
 * Provider + API Key (or env://*_API_KEY) + Model → atomic Service + Account + Profile (+ optional default chat binding).
 */
export function QuickSetupCard({
  management: m,
  onEscapeHatch,
  onPhaseChange,
  onComplete,
  mode = 'onboarding',
  embedded = false,
}: QuickSetupCardProps) {
  const i18n = useI18n()
  const toast = useToast()
  const view = m.view!
  const hasExistingChat = Boolean(view.purposes?.defaults?.chat)
  const isAddMode = mode === 'add'
  const [setAsDefaultChat, setSetAsDefaultChat] = useState<boolean>(() => !isAddMode || !hasExistingChat)
  const drivers = quickSetupDrivers(view)
  const initialDriver = drivers[0]
  const [driverId, setDriverId] = useState<string>(() => (initialDriver ? driverKey(initialDriver) : ''))
  const selectedDriver = drivers.find((item) => driverKey(item) === driverId) ?? initialDriver
  const activeDriverKey = selectedDriver ? driverKey(selectedDriver) : ''
  const recommended = quickSetupRecommendedModels(view, selectedDriver)
  const [modelId, setModelId] = useState<string>(() => recommended[0] ?? '')
  // Settings the service cannot do without, e.g. the address of an OpenAI compatible one. A service that
  // already exists fills them in, so a second model of the same relay needs no retyping.
  const requiredOptions = quickSetupRequiredOptions(selectedDriver)
  const [typedOptions, setTypedOptions] = useState<Record<string, string>>({})
  const knownOptions = requiredOptions.length ? quickSetupServiceForDriver(view, selectedDriver)?.options : undefined
  const optionValue = (name: string) => typedOptions[name] ?? String((knownOptions as Record<string, unknown> | undefined)?.[name] ?? '')
  const optionLabel = (name: string) => (name === 'baseUrl' ? i18n.t("接口地址") : name === 'accountId' ? 'Account ID' : name)
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [phase, setPhase] = useState<QuickSetupPhase>('idle')
  const [formError, setFormError] = useState('')
  const [createdAccount, setCreatedAccount] = useState<CreatedAccountState | null>(null)
  const pendingKeyRef = useRef('')
  const keyStepStartedRef = useRef(false)

  const allowEnv = canReferenceEnvironment(view)
  const envDetected = isEnvApiKeyReference(apiKey)
  const working = phase === 'creating' || phase === 'saving-key' || m.busy
  const locked = !m.canConfigure || working || !!m.pending
  const keyRetryOnly = phase === 'key-failed' && createdAccount !== null

  // Run step 2 (/key/prepare) on the fresh render right after step 1 commits,
  // so `m.active()` reflects the updated revision epoch and reads the new account's revision.
  useEffect(() => {
    if (phase !== 'saving-key' || !createdAccount || m.busy || !m.source || keyStepStartedRef.current) return
    keyStepStartedRef.current = true
    const keySource = createdAccount.committed ?? m.source
    const expectedRevision = keySource.view.statuses[createdAccount.accountId]?.revision ?? 0
    const secret = pendingKeyRef.current
    void (async () => {
      const saved = await m.save(
        '/key/prepare',
        {
          accountId: createdAccount.accountId,
          expectedRevision,
          key: secret,
        },
        { source: keySource },
      )
      if (saved) {
        pendingKeyRef.current = ''
        setApiKey('')
        setCreatedAccount(null)
        setPhase('idle')
        onPhaseChange?.(false)
        toast.success(
          setAsDefaultChat
            ? i18n.t("已启用 {0} 并设为默认聊天模型", [createdAccount.profileLabel])
            : i18n.t("已添加模型 {0}", [createdAccount.profileLabel]),
        )
        onComplete?.(createdAccount.profileLabel)
      } else {
        setPhase('key-failed')
      }
    })()
  }, [phase, createdAccount, m.busy, m.source]) // eslint-disable-line react-hooks/exhaustive-deps

  function selectDriver(nextKey: string) {
    setDriverId(nextKey)
    setTypedOptions({})
    setFormError('')
    const nextDriver = drivers.find((item) => driverKey(item) === nextKey)
    const nextModels = quickSetupRecommendedModels(view, nextDriver)
    setModelId(nextModels[0] ?? '')
  }

  async function submitRetryKey() {
    if (!createdAccount) return
    const trimmedKey = apiKey.trim()
    if (!trimmedKey) {
      setFormError(i18n.t("请填写 API Key。"))
      return
    }
    const keySource = m.source ?? createdAccount.committed
    if (!keySource) return
    setFormError('')
    pendingKeyRef.current = trimmedKey
    if (!keySource.view.accounts[createdAccount.accountId]) {
      // The configuration was saved but could not be read back: read it first, then the effect above
      // saves the key against it. The old view would be refused as a conflict every time.
      keyStepStartedRef.current = false
      setCreatedAccount({ ...createdAccount, committed: null })
      setPhase('saving-key')
      void m.load()
      return
    }
    keyStepStartedRef.current = true
    setPhase('saving-key')
    const expectedRevision = keySource.view.statuses[createdAccount.accountId]?.revision ?? 0
    const saved = await m.save(
      '/key/prepare',
      {
        accountId: createdAccount.accountId,
        expectedRevision,
        key: trimmedKey,
      },
      { source: keySource },
    )
    if (saved) {
      pendingKeyRef.current = ''
      setApiKey('')
      setCreatedAccount(null)
      setPhase('idle')
      onPhaseChange?.(false)
      toast.success(i18n.t("已启用 {0} 并设为默认聊天模型", [createdAccount.profileLabel]))
      onComplete?.(createdAccount.profileLabel)
    } else {
      setPhase('key-failed')
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (keyRetryOnly) {
      await submitRetryKey()
      return
    }
    if (!m.source) return
    const built = buildQuickSetupPlan({
      view: m.source.view,
      driverId: activeDriverKey,
      apiKey,
      modelId,
      options: Object.fromEntries(requiredOptions.map((name) => [name, optionValue(name)])),
      setAsDefaultChat,
    })
    if (!built.ok) {
      const errorText =
        built.code === 'driver-required'
          ? i18n.t("请选择一个服务商。")
          : built.code === 'option-required'
            ? i18n.t("请填写{0}。", [optionLabel(built.option)])
          : built.code === 'url-invalid'
            ? i18n.t("接口地址要以 http:// 或 https:// 开头，例如 https://api.example.com/v1。")
          : built.code === 'model-required'
            ? i18n.t("请填写或选择一个模型 ID。")
            : built.code === 'key-required'
              ? i18n.t("请填写 API Key。")
              : i18n.t("Console 用户的账号不能引用 Host 环境变量，请直接填写密钥，或由 Host 管理员在本机用命令添加（zhin ai account add）")
      setFormError(errorText)
      return
    }

    setFormError('')
    const trimmedKey = apiKey.trim()
    let committedReceived = false
    // `/key/prepare` needs the id the Host stored the account under, not the one the plan proposed.
    let accountId = built.accountId
    setPhase('creating')
    onPhaseChange?.(true)

    const saved = await m.savePlan(built.plan, {
      source: m.source,
      onBindings: (bindings) => { accountId = bindings.accounts?.[built.accountId] ?? accountId },
      onCommitted: (committed) => {
        committedReceived = true
        if (!built.needsKeyPrepare) {
          setApiKey('')
          setPhase('idle')
          onPhaseChange?.(false)
          toast.success(
            setAsDefaultChat
              ? i18n.t("已启用 {0} 并设为默认聊天模型", [built.profileLabel])
              : i18n.t("已添加模型 {0}", [built.profileLabel]),
          )
          onComplete?.(built.profileLabel)
        } else {
          pendingKeyRef.current = trimmedKey
          keyStepStartedRef.current = false
          setCreatedAccount({
            accountId,
            profileLabel: built.profileLabel,
            committed,
          })
          setPhase('saving-key')
        }
      },
    })

    if (!saved) {
      setPhase('idle')
      onPhaseChange?.(false)
      return
    }

    if (!committedReceived) {
      if (built.needsKeyPrepare) {
        pendingKeyRef.current = trimmedKey
        setCreatedAccount({
          accountId,
          profileLabel: built.profileLabel,
          committed: null,
        })
        setPhase('key-failed')
      } else {
        setApiKey('')
        setPhase('idle')
        onPhaseChange?.(false)
        toast.success(
          setAsDefaultChat
            ? i18n.t("已启用 {0} 并设为默认聊天模型", [built.profileLabel])
            : i18n.t("已添加模型 {0}", [built.profileLabel]),
        )
        onComplete?.(built.profileLabel)
      }
    }
  }

  const featuredDrivers = drivers.slice(0, 6)

  const body = (
    <>
      {!embedded ? (
        <div className="console-quick-setup-header">
          <span className="console-quick-setup-eyebrow">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {isAddMode ? i18n.t("一步添加") : i18n.t("30 秒快速上手")}
          </span>
          <h3 className="text-lg font-semibold tracking-tight text-foreground">
            {isAddMode ? i18n.t("添加新模型") : i18n.t("快速接入 AI（30 秒可用）")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {isAddMode
              ? i18n.t("选一个服务商、填写密钥并选定模型，自动创建底层服务与账号。")
              : i18n.t("选一个服务商、填好密钥并选定模型，自动完成服务、账号、模型与默认聊天配置。")}
          </p>
        </div>
      ) : null}

      {formError ? <ErrorAlert error={formError} /> : null}

      {keyRetryOnly ? (
        <Alert variant="warning" role="status" data-quick-setup-recovery="">
          <AlertTitle>{i18n.t("模型配置已创建，仅剩保存 API Key")}</AlertTitle>
          <AlertDescription>
            {i18n.t("服务、账号与模型「{0}」已保存并设为默认聊天模型，但密钥尚未写入。确认密钥后点击「重试保存密钥」，不会重复创建配置。", [createdAccount.profileLabel])}
          </AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
        <fieldset disabled={locked} className="space-y-5">
          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-foreground">{i18n.t("服务商")}</span>
            <div
              className="console-quick-setup-providers"
              role="group"
              aria-label={i18n.t("快捷选择服务商")}
            >
              {featuredDrivers.map((driver) => {
                const key = driverKey(driver)
                const selected = key === activeDriverKey
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    disabled={locked || keyRetryOnly}
                    className="console-quick-setup-provider"
                    onClick={() => selectDriver(key)}
                  >
                    <span className="truncate w-full text-sm font-medium">
                      {driverLabel(driver, view.drivers)}
                    </span>
                    <span className="truncate w-full text-xs text-muted-foreground font-mono">
                      {driver.id}
                    </span>
                  </button>
                )
              })}
            </div>
            {drivers.length > 6 ? (
              <label className="block space-y-1.5 text-sm">
                <span className="text-xs text-muted-foreground">{i18n.t("更多服务商")}</span>
                <SelectField
                  disabled={locked || keyRetryOnly}
                  value={activeDriverKey}
                  onValueChange={selectDriver}
                  options={drivers.map((driver) => ({
                    value: driverKey(driver),
                    label: driverLabel(driver, view.drivers),
                  }))}
                />
              </label>
            ) : null}
          </div>

          {requiredOptions.map((name) => (
            <label key={name} className="block space-y-2 text-sm">
              <span className="font-medium text-foreground">{optionLabel(name)}</span>
              <Input
                className="font-mono"
                autoComplete="off"
                disabled={locked || keyRetryOnly}
                data-quick-setup-option={name}
                placeholder={name === 'baseUrl' ? 'https://api.example.com/v1' : undefined}
                value={optionValue(name)}
                onChange={(event) => {
                  const { value } = event.target
                  setTypedOptions((previous) => ({ ...previous, [name]: value }))
                  setFormError('')
                }}
                required
              />
              {name === 'baseUrl' ? (
                <span className="block text-xs text-muted-foreground">
                  {i18n.t("服务商文档里的 OpenAI 兼容地址（Base URL），通常以 /v1 结尾。")}
                </span>
              ) : null}
            </label>
          ))}

          <div className="space-y-2">
            <label className="block space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{i18n.t("API Key")}</span>
                {allowEnv && !keyRetryOnly ? (
                  <button
                    type="button"
                    disabled={locked}
                    className="text-xs text-primary hover:underline cursor-pointer disabled:opacity-50"
                    onClick={() => {
                      setApiKey(suggestedEnvReference(selectedDriver))
                      setShowKey(true)
                      setFormError('')
                    }}
                  >
                    {i18n.t("使用环境变量引用")}
                  </button>
                ) : null}
              </div>
              <div className="console-quick-setup-key-wrap">
                <Input
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  className="font-mono"
                  placeholder={allowEnv ? i18n.t("粘贴 API Key，或填写 {0}", [suggestedEnvReference(selectedDriver)]) : i18n.t("粘贴 API Key")}
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value)
                    setFormError('')
                  }}
                  required
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="console-quick-setup-key-toggle h-8 w-8"
                  aria-label={showKey ? i18n.t("隐藏 API Key") : i18n.t("显示 API Key")}
                  onClick={() => setShowKey((prev) => !prev)}
                >
                  {showKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </div>
            </label>
            {allowEnv ? (
              <p className="text-xs text-muted-foreground">
                {envDetected
                  ? i18n.t("已识别为 Host 环境变量引用（以 _API_KEY 结尾），将直接绑定，无需明文写入密钥。")
                  : i18n.t("密钥仅加密保存在 Host；也支持填写 env://*_API_KEY 引用 Host 环境变量。")}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {i18n.t("密钥仅加密保存在 Host，不会回显到浏览器。")}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="block space-y-2 text-sm">
              <span className="font-medium text-foreground">{i18n.t("模型")}</span>
              <Input
                className="font-mono"
                autoComplete="off"
                disabled={locked || keyRetryOnly}
                placeholder={i18n.t("选择推荐模型或输入自定义模型 ID")}
                value={modelId}
                onChange={(event) => {
                  setModelId(event.target.value)
                  setFormError('')
                }}
                required
              />
            </label>
            {recommended.length > 0 && !keyRetryOnly ? (
              <div className="console-quick-setup-chips" role="group" aria-label={i18n.t("推荐模型")}>
                {recommended.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    aria-pressed={modelId.trim() === candidate}
                    disabled={locked}
                    className="console-quick-setup-chip"
                    onClick={() => {
                      setModelId(candidate)
                      setFormError('')
                    }}
                  >
                    {candidate}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {phase === 'creating' || phase === 'saving-key' ? (
            <div className="console-quick-setup-progress" role="status" data-quick-setup-progress={phase}>
              <Loader2 className="h-4 w-4 animate-spin shrink-0 text-primary" aria-hidden="true" />
              <span>
                {phase === 'creating'
                  ? i18n.t("1/2 创建服务与模型配置…")
                  : i18n.t("2/2 安全写入密钥…")}
              </span>
            </div>
          ) : null}

          {isAddMode && hasExistingChat && !keyRetryOnly ? (
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-[hsl(var(--primary))]"
                checked={setAsDefaultChat}
                disabled={locked}
                onChange={(event) => setSetAsDefaultChat(event.target.checked)}
              />
              <span>{i18n.t("同时设为默认聊天模型")}</span>
            </label>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" disabled={locked}>
              {keyRetryOnly ? (
                <>
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  {i18n.t("重试保存密钥")}
                </>
              ) : (
                <>
                  {setAsDefaultChat ? i18n.t("一键启用并设为默认聊天模型") : i18n.t("添加模型")}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        </fieldset>
      </form>

      <div className="console-quick-setup-footer">
        <span className="text-xs text-muted-foreground">
          {i18n.t("需要自定义接口地址、OAuth 订阅登录或备用模型链？")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={working}
          data-quick-setup-escape=""
          onClick={() => {
            onPhaseChange?.(false)
            onEscapeHatch()
          }}
        >
          {isAddMode
            ? i18n.t("前往高级管理")
            : i18n.t("切换到完整配置（服务 / 账号 / 模型 / 用途）")}
        </Button>
      </div>
    </>
  )

  if (embedded) {
    return (
      <div className="space-y-5" data-quick-setup-card="">
        {body}
      </div>
    )
  }

  return (
    <Card className="console-quick-setup" data-quick-setup-card="">
      {body}
    </Card>
  )
}
