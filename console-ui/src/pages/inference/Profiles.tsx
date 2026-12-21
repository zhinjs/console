import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Plus, Pencil, Trash2, RefreshCw } from 'lucide-react'
import { Button, Card, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, ErrorAlert, Input, SearchableSelectField, SelectField, useConfirm } from '@zhin.js/console-ui'
import { ModelCapabilities } from './ModelCapabilities'
import { SupportLabel, SupportNotice, supportLabel } from './SupportInfo'
import { accountChoices, chatModelBadge, draftForModelId, harnessProfileHelperText, harnessProfileOptions, usagePurposeFocus, ignoredReasonText, inferenceError, languageInputMissing, modelEntryView, omitHarnessProfile, profileBenchmark, withHarnessProfile, withModelProtocol, profileServiceGroups, profileSupport, readHarnessProfile, serviceDriver, stripHarnessProfileFromSchema, type HarnessProfileSelection, type HarnessProfileTier, type ProfileServiceGroup, type ProfileUsage } from './model.mjs'
import {
  driverKey,
  type Profile,
  type ObjectValue,
  type ModelDefinition,
} from './model.mjs'
import { SchemaFields } from './SchemaFields'
import { useToast } from '../../components/toast'
import type { InferenceManagement, InferenceSource } from './useInferenceManagement'

const HARNESS_TAG_CLASSES: Record<HarnessProfileTier, string> = {
  minimal: 'inline-flex items-center rounded-md border border-teal-500/25 bg-teal-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-teal-700 dark:text-teal-300',
  standard: 'inline-flex items-center rounded-md border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-muted-foreground',
  guided: 'inline-flex items-center rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-700 dark:text-amber-300',
}

export function Profiles({ management: m, onCreateAccount, addModelFor, onAddModelOpened, onOpenPurpose }: {
  management: InferenceManagement
  onCreateAccount: () => void
  /** An account whose 「添加模型」 was pressed on 账号: open the add dialog with it selected. */
  addModelFor?: string | null
  onAddModelOpened?: () => void
  /** Open 用途 at a usage (a `?purpose=` value); absent when this owner has no 用途 tab. */
  onOpenPurpose?: (focus: string) => void
}) {
  const i18n = useI18n()
  const view = m.view!,
    [editing, setEditing] = useState<{ profile: Profile | null; source: InferenceSource; accountId?: string } | null>(null),
    { confirm, ConfirmDialog: dialog } = useConfirm(),
    toast = useToast()
  // Writes need `agent.configure`; without it every action here stays visible but disabled.
  const locked = !m.canConfigure || m.busy || !!m.pending
  useEffect(() => {
    if (!addModelFor || !m.source || !m.canConfigure) return
    if (Object.hasOwn(view.accounts, addModelFor)) setEditing({ profile: null, source: m.source, accountId: addModelFor })
    onAddModelOpened?.()
  }, [addModelFor]) // eslint-disable-line react-hooks/exhaustive-deps
  async function remove(profile: Profile) {
    const source = m.source ?? undefined
    if (
      await confirm({
        title: i18n.t("删除 {0}？", [profile.label ?? profile.model]),
        description: i18n.t("已使用此模型的用途和会话需要重新选择。"),
        variant: 'destructive',
      })
      && await m.savePlan(
        { version: 1, remove: { profiles: [profile.id] } },
        { source, onError: (message) => toast.error(message) }
      )
    )
      toast.success(i18n.t("已删除 {0}", [profile.label ?? profile.model]))
  }
  return (
    <div className="space-y-4">
      {dialog}
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{i18n.t("模型", undefined, 'plural')}</h3>
        <Button
          disabled={locked}
          onClick={() => Object.keys(view.accounts).length ? setEditing({ profile: null, source: m.source! }) : onCreateAccount()}
        >
          <Plus />
          {Object.keys(view.accounts).length ? i18n.t("添加模型") : i18n.t("添加账号")}
        </Button>
      </div>
      {!Object.keys(view.profiles).length ? (
        <Card className="p-8 text-center text-muted-foreground">
          {i18n.t("先添加账号，再选择模型。")}
        </Card>
      ) : (
        <ProfileServiceList
          groups={profileServiceGroups(view, i18n.locale)}
          renderRow={(entry) => {
            const { profile, account, usages, inUse, capabilities, harnessProfile } = entry
            // 「当前聊天模型」 only when no adapter, account or conversation chats through another model.
            const chat = chatModelBadge(view.purposes, profile.id, i18n.locale)
            return (
              <div key={profile.id} className="flex items-start justify-between gap-4 px-4 py-3.5">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">
                      <SupportLabel
                        label={profile.label ?? profile.model}
                        support={profileSupport(view, profile)}
                      />
                    </span>
                    {usages !== null ? (
                      inUse ? (
                        <span
                          data-profile-tag="status"
                          data-status="active"
                          className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-xs font-medium leading-4 text-emerald-700 dark:text-emerald-300"
                        >
                          {i18n.t("在用")}
                        </span>
                      ) : (
                        <span
                          data-profile-tag="status"
                          data-status="unused"
                          className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-xs font-medium leading-4 text-muted-foreground"
                        >
                          {i18n.t("未引用")}
                        </span>
                      )
                    ) : null}
                    {chat ? (
                      <span
                        className="inline-flex items-center rounded-full bg-tint-3 px-2.5 py-0.5 text-xs font-medium leading-5 text-ink"
                        title={chat.title ?? undefined}
                      >
                        {chat.label}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="break-all">
                      {profile.model}{account ? ` · ${account.label ?? account.id}` : ''}
                    </span>
                    {capabilities.map((cap) => (
                      <span
                        key={cap.key}
                        data-profile-tag="capability"
                        data-capability={cap.key}
                        className="inline-flex items-center rounded-md border border-indigo-500/20 bg-indigo-500/8 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-indigo-700 dark:text-indigo-300"
                      >
                        {cap.label}
                      </span>
                    ))}
                    {harnessProfile ? (
                      <span
                        data-profile-tag="harness"
                        data-harness-profile={harnessProfile.tier}
                        data-harness-source={harnessProfile.manual ? 'manual' : 'auto'}
                        title={harnessProfile.title}
                        className={HARNESS_TAG_CLASSES[harnessProfile.tier]}
                      >
                        {harnessProfile.label}
                      </span>
                    ) : null}
                  </div>
                  {usages?.length ? <ProfileUsageTags usages={usages} onOpen={onOpenPurpose} /> : null}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={i18n.t("编辑 {0}", [profile.label ?? profile.model])}
                    disabled={locked}
                    onClick={() => setEditing({ profile, source: m.source! })}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={i18n.t("删除 {0}", [profile.label ?? profile.model])}
                    disabled={locked}
                    onClick={() => void remove(profile)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            )
          }}
        />
      )}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
      >
        <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle>{editing?.profile ? i18n.t("编辑模型") : i18n.t("添加模型")}</DialogTitle>
            <DialogDescription>{i18n.t("同一账号可添加多个模型，无需重复认证。")}</DialogDescription>
          </DialogHeader>
          {editing ? (
            <ProfileForm
              key={editing.profile?.id ?? 'new'}
              profile={editing.profile}
              defaultAccountId={editing.accountId}
              source={editing.source}
              management={m}
              onSaved={(name) => {
                setEditing(null)
                toast.success(i18n.t("已保存 {0}", [name]))
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
type ProfileSchemaResult =
  | { key: string; status: 'loading' }
  | { key: string; status: 'ready'; schema: Record<string, unknown> }
  | { key: string; status: 'failed'; error: string }

function ProfileForm({
  profile,
  defaultAccountId,
  source,
  management,
  onSaved,
}: {
  profile: Profile | null
  /** A new model: the account to start with. */
  defaultAccountId?: string
  source: InferenceSource
  management: InferenceManagement
  /** Called after a confirmed save with the saved model's name. */
  onSaved: (name: string) => void
}) {
  const i18n = useI18n()
  const view = source.view
  const [accountId, setAccountId] = useState(profile?.accountId ?? defaultAccountId ?? '')
  const [label, setLabel] = useState(profile?.label ?? '')
  const [modelId, setModelId] = useState(profile?.model ?? '')
  const [committedModelId, setCommittedModelId] = useState(profile?.model ?? '')
  const [validating, setValidating] = useState(false)
  const [parameters, setParameters] = useState<ObjectValue>(() => omitHarnessProfile(profile?.parameters))
  const [harnessProfile, setHarnessProfile] = useState<HarnessProfileSelection>(() => readHarnessProfile(profile?.parameters))
  const [modelDraft, setModelDraft] = useState<ModelDefinition | null>(null)
  // The catalog model whose declaration a new model ID started from (asked to confirm next to the form).
  const [inheritedFrom, setInheritedFrom] = useState<string | null>(null)
  const [manualEntry, setManualEntry] = useState(false)
  const [parametersValid, setParametersValid] = useState(true)
  const [observations, setObservations] = useState<Array<{ id: string; label?: string }>>([])
  const [discovered, setDiscovered] = useState(false)
  const [schemaResult, setSchemaResult] = useState<ProfileSchemaResult | null>(null)
  const [formError, setFormError] = useState('')
  const account = view.accounts[accountId]
  const service = account && view.services[account.serviceId]
  const driver =
    service && view.drivers.find((value) => driverKey(value) === driverKey(service.driver))
  const known = service?.models[modelId]
  const declaration = modelDraft ?? known
  const canEditDeclaration = service?.ownerId === view.ownerId
  const declarationKey = JSON.stringify(declaration)
  const choices = [
    ...new Map(
      [
        ...Object.values(service?.models ?? {}).map((value) => ({ id: value.id, label: value.id })),
        ...observations,
      ].map((value) => [value.id, value])
    ).values(),
  ]
  const disabled = !management.canConfigure || management.busy || !!management.pending
  const entry = modelEntryView({ editing: !!profile, manualEntry, choiceCount: choices.length, discovery: driver?.discovery === true, discovered })

  // Only explicit selection, blur or Save commits an ID for local Driver validation.
  const schemaKey = JSON.stringify([accountId, declarationKey, driver?.contractVersion, view.revision, management.revisionEpoch])
  const currentSchemaKey = useRef(schemaKey)
  currentSchemaKey.current = schemaKey
  const schemaRequest = useRef<{ key: string; promise: Promise<Record<string, unknown> | undefined> } | null>(null)
  function readSchema(): Promise<Record<string, unknown> | undefined> {
    if (!account || !driver || !declaration?.protocol || !declaration.kinds.length) return Promise.resolve(undefined)
    if (schemaResult?.key === schemaKey && schemaResult.status === 'ready') return Promise.resolve(schemaResult.schema)
    if (schemaRequest.current?.key === schemaKey) return schemaRequest.current.promise
    setSchemaResult({ key: schemaKey, status: 'loading' })
    const key = schemaKey
    const promise = management.request<{ inputSchema: Record<string, unknown> }>('/profile-schema', { accountId, model: declaration })
      .then(result => {
        if (schemaRequest.current?.promise !== promise || currentSchemaKey.current !== key || !management.active()) return undefined
        setSchemaResult({ key, status: 'ready', schema: result.inputSchema })
        return result.inputSchema
      })
      .catch(error => {
        if (schemaRequest.current?.promise === promise && currentSchemaKey.current === key && management.active()) {
          setSchemaResult({ key, status: 'failed', error: inferenceError(error, i18n.locale) })
        }
        return undefined
      })
      .finally(() => { if (schemaRequest.current?.promise === promise) schemaRequest.current = null })
    schemaRequest.current = { key, promise }
    return promise
  }
  useEffect(() => {
    if (modelId !== committedModelId || !account || !driver || !declaration?.protocol || !declaration.kinds.length) {
      return
    }
    void readSchema()
  }, [schemaKey, committedModelId])
  useEffect(() => () => { currentSchemaKey.current = '' }, [])

  const currentSchema = modelId === committedModelId && schemaResult?.key === schemaKey ? schemaResult : null
  const schema = currentSchema?.status === 'ready' ? stripHarnessProfileFromSchema(currentSchema.schema) : null
  const schemaError = currentSchema?.status === 'failed' ? currentSchema.error : ''
  const activeBenchmark = profile && modelId === profile.model ? profileBenchmark(view, profile) : undefined

  function chooseModel(id: string, commit = true) {
    if (commit) setCommittedModelId(id)
    setModelId(id)
    const existing = service?.models[id]
    const defaults = (next: string): ModelDefinition => driver?.modelContracts.length === 1
      ? withModelProtocol({ id: next, protocol: '', kinds: [] }, driver.modelContracts[0].protocol, driver)
      : { id: next, protocol: '', kinds: [] }
    if (existing) { setModelDraft(null); setInheritedFrom(null) }
    else if (!modelDraft) {
      // A new ID replacing a catalog model keeps that model's declaration instead of starting over.
      const { draft, inherited } = draftForModelId(id, { replaced: service?.models[modelId] ?? null, defaults })
      setModelDraft(draft)
      setInheritedFrom(inherited)
    } else setModelDraft((previous) => draftForModelId(id, { previous, defaults }).draft)
    setFormError('')
  }
  function chooseAccount(id: string) {
    setAccountId(id)
    setModelId('')
    setCommittedModelId('')
    setModelDraft(null)
    setInheritedFrom(null)
    setObservations([])
    setDiscovered(false)
  }
  async function discover() {
    if (!account) return
    const result = await management.action<{ observations: Array<{ id: string; label?: string }> }>(
      '/discover',
      { accountId }
    )
    if (result) {
      setObservations(result.observations)
      setDiscovered(true)
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!account || !service) { setFormError(i18n.t("请选择账号。")); return }
    if (!driver) { setFormError(i18n.t("此服务的 Driver 不可用，请检查服务配置。")); return }
    if (!modelId.trim()) { setFormError(i18n.t("请填写模型 ID。")); return }
    if (!declaration?.protocol) { setFormError(i18n.t("请选择模型协议。")); return }
    if (!declaration.kinds.length) { setFormError(i18n.t("请选择模型用途。")); return }
    if (modelDraft && languageInputMissing(modelDraft)) { setFormError(i18n.t("语言模型至少要选一种输入类型。")); return }
    if (modelDraft && !canEditDeclaration) { setFormError(i18n.t("请在自己可管理的服务中声明模型。")); return }
    if (!parametersValid) { setFormError(i18n.t("请检查生成参数。")); return }
    setFormError('')
    setCommittedModelId(modelId)
    setValidating(true)
    const key = schemaKey
    const checkedSchema = await readSchema()
    if (!checkedSchema || currentSchemaKey.current !== key || !management.active()) {
      setValidating(false)
      return
    }
    const id = profile?.id ?? `profile-${crypto.randomUUID()}`
    const saved = await management.savePlan({
      version: 1,
      ...(modelDraft
        ? {
            services: {
              [service.id]: {
                driver: service.driver,
                options: service.options,
                models: { ...service.models, [modelId]: modelDraft },
                ...(service.label ? { label: service.label } : {}),
              },
            },
          }
        : {}),
      profiles: {
        [id]: {
          account: account.id,
          model: modelId,
          parameters: withHarnessProfile(parameters, harnessProfile),
          label: label || modelId,
        },
      },
    }, { source })
    setValidating(false)
    if (saved) onSaved(label || modelId)
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto pb-4 pr-1">
        <fieldset disabled={disabled || validating} className="space-y-4">
        {formError ? <ErrorAlert error={formError} /> : null}
        {management.error ? <ErrorAlert error={management.error} /> : null}
        {driver ? <SupportNotice support={driver.support} /> : null}
        <label className="block space-y-2 text-sm">
          <span>{i18n.t("名称")}</span>
          <Input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={i18n.t("如：日常聊天")}
          />
        </label>
        <label className="block space-y-2 text-sm">
          <span>{i18n.t("账号")}</span>
          {/* Grouped by service (服务商), like the model list; searchable once there are many accounts. */}
          <SearchableSelectField
            aria-label={i18n.t("账号")}
            disabled={!!profile}
            value={accountId}
            onValueChange={chooseAccount}
            options={[
              { value: '', label: i18n.t("选择账号") },
              ...accountChoices(view, i18n.locale).map(({ account, ...choice }) => ({
                ...choice,
                label: supportLabel(account.label ?? account.id, serviceDriver(view, account.serviceId)?.support),
              })),
            ]}
          />
        </label>
        {service ? (
          <>
            <label className="block space-y-2 text-sm">
              <span>{i18n.t("模型")}</span>
              {entry.input ? (
                <Input
                  value={modelId}
                  onChange={(event) => chooseModel(event.target.value, false)}
                  onBlur={() => setCommittedModelId(modelId)}
                  required
                  autoComplete="off"
                  placeholder={i18n.t("填写服务的真实模型 ID")}
                />
              ) : (
                <SelectField
                  value={modelId}
                  onValueChange={chooseModel}
                  options={[
                    { value: '', label: i18n.t("选择模型") },
                    ...choices.map((value) => ({
                      value: value.id,
                      label: value.label ?? value.id,
                    })),
                  ]}
                />
              )}
              {entry.hint === 'discoverable' ? <span className="block text-xs text-muted-foreground">{i18n.t("这个服务没有内置模型目录，可以从服务读取，或者手填模型 ID。")}</span>
                : entry.hint === 'manual-only' ? <span className="block text-xs text-muted-foreground">{i18n.t("这个服务没有内置模型目录，请手填模型 ID。")}</span>
                  : entry.hint === 'none-returned' ? <span className="block text-xs text-muted-foreground">{i18n.t("服务没有返回任何模型，请手填模型 ID。")}</span>
                    : null}
            </label>
            {entry.canToggle || driver?.discovery === true || (known && canEditDeclaration && !modelDraft) ? (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {entry.canToggle ? <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setManualEntry((value) => !value)}
                >
                  {manualEntry ? i18n.t("从目录选择") : i18n.t("输入模型 ID")}
                </Button> : null}
                {driver?.discovery === true ? (
                  <Button type="button" variant="secondary" size="sm" onClick={() => void discover()}>
                    <RefreshCw />
                    {i18n.t("从服务读取模型")}
                  </Button>
                ) : null}
                {known && canEditDeclaration && !modelDraft ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setModelDraft(structuredClone(known))}
                  >
                    {i18n.t("调整模型能力")}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
        {modelDraft && driver && canEditDeclaration && inheritedFrom ? (
          <p className="text-xs text-muted-foreground" role="status">{i18n.t("已沿用原模型 {0} 的能力声明，请确认是否适用于新的模型 ID。", [inheritedFrom])}</p>
        ) : null}
        {modelDraft && driver && canEditDeclaration ? (
          <ModelCapabilities driver={driver} value={modelDraft} onChange={value => { setModelDraft(value); setFormError('') }} />
        ) : null}
        {modelDraft && !canEditDeclaration ? (
          <p role="alert" className="text-sm text-destructive">
            {i18n.t("此服务的模型目录由部署管理员维护；可新增自己的服务声明模型。")}
          </p>
        ) : null}
        <label className="block space-y-2 text-sm">
          <span>{i18n.t("推理策略档位")}</span>
          <SelectField
            value={harnessProfile}
            onValueChange={(value) => setHarnessProfile(value as HarnessProfileSelection)}
            options={harnessProfileOptions(i18n.locale)}
          />
          <span className="block text-xs text-muted-foreground" data-harness-profile-hint="">
            {harnessProfileHelperText(activeBenchmark, i18n.locale)}
          </span>
        </label>
        {currentSchema?.status === 'loading' ? (
          <StatusState kind="loading" compact title={i18n.t("正在读取生成参数…")} />
        ) : null}
        {schemaError ? <ErrorAlert error={schemaError} /> : null}
        {schema ? (
          <fieldset>
            <SchemaFields
              key={`${accountId}:${modelId}`}
              schema={schema}
              value={parameters}
              onChange={setParameters}
              onValidityChange={setParametersValid}
            />
          </fieldset>
        ) : null}
        </fieldset>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
        {schemaError ? (
          <Button
            type="button"
            variant="secondary"
            disabled={disabled || validating}
            onClick={() => void readSchema()}
          >
            {i18n.t("重新读取参数")}
          </Button>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          disabled={disabled || validating}
        >
          {i18n.t("保存")}
        </Button>
      </div>
    </form>
  )
}

/**
 * Service-grouped model list: each service renders as a collapsible Card with a summary header.
 * Groups with active models expand by default (and all groups expand when total models <= 8 or
 * nothing is in use yet); unused services start collapsed.
 */
function ProfileServiceList({ groups, renderRow }: {
  groups: ProfileServiceGroup[]
  renderRow: (entry: ProfileServiceGroup['entries'][number]) => ReactNode
}) {
  const i18n = useI18n()
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <Card key={group.key} className="console-profile-list overflow-hidden" data-service-group={group.serviceId ?? 'unknown'}>
          <details open={group.defaultExpanded}>
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 select-none hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="truncate font-medium text-foreground">{group.label}</span>
                {group.driverLabel ? (
                  <span className="truncate text-xs text-muted-foreground">{group.driverLabel}</span>
                ) : null}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {group.inUseCount > 0
                  ? i18n.t("{0} 在用 · 共 {1} 个模型", [group.inUseCount, group.entries.length])
                  : i18n.t("共 {0} 个模型", [group.entries.length])}
              </span>
            </summary>
            <div className="divide-y border-t">
              {group.entries.map((entry) => renderRow(entry))}
            </div>
          </details>
        </Card>
      ))}
    </div>
  )
}

/** 用途 Tag：每个有效用途渲染为可点击的浅蓝色药丸标签，最多显示 4 个并用 +N 折叠；未生效引用灰显。 */
function ProfileUsageTags({ usages, onOpen }: { usages: ProfileUsage[] | null; onOpen?: (focus: string) => void }) {
  const i18n = useI18n()
  if (usages === null) return null
  const effective = usages.filter((usage) => !usage.ignored)
  // References that do not take effect (ADR 0066 D7) are listed after, dimmed, with the reason.
  const ignored = usages.filter((usage) => usage.ignored)
  const shown = effective.slice(0, 4)
  const overflow = effective.length - shown.length
  // c111-repeated-help-text: when every name shown is a button, 「（在「用途」页签修改）」 would only repeat
  // itself. A plain-text name (a usage 用途 cannot focus, an ignored reference) or no usage in effect
  // leaves nothing to click, so the hint stays (review L1).
  const allLinked = Boolean(onOpen) && shown.length > 0 && !ignored.length && shown.every((usage) => usagePurposeFocus(usage.key))
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs text-muted-foreground" data-profile-usages="">
      {shown.map((usage) => {
        // #64 profile-usage-not-linked: each usage opens 用途 at the row where it is set.
        const focus = onOpen ? usagePurposeFocus(usage.key) : undefined
        return focus ? (
          <button
            key={usage.key}
            type="button"
            data-profile-tag="usage"
            className="inline-flex items-center rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-xs font-medium leading-4 text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300"
            onClick={() => onOpen?.(focus)}
          >
            {usage.label}
          </button>
        ) : (
          <span
            key={usage.key}
            data-profile-tag="usage"
            className="inline-flex items-center rounded-full border border-sky-500/20 bg-sky-500/8 px-2 py-0.5 text-xs font-medium leading-4 text-sky-700/80 dark:text-sky-300/80"
          >
            {usage.label}
          </span>
        )
      })}
      {overflow > 0 ? (
        <span
          data-profile-tag="usage-overflow"
          className="inline-flex items-center rounded-full border border-sky-500/20 bg-sky-500/8 px-2 py-0.5 text-xs font-medium leading-4 text-sky-700 dark:text-sky-300"
          title={effective.map((usage) => usage.label).join(' · ')}
        >
          +{overflow}
        </span>
      ) : null}
      {ignored.map((usage) => (
        <span
          key={usage.key}
          data-profile-tag="usage"
          data-usage-ignored=""
          className="inline-flex items-center rounded-full border border-dashed border-border px-2 py-0.5 text-xs italic leading-4 text-muted-foreground"
        >
          {i18n.t("{0}（未生效：{1}）", [usage.label, ignoredReasonText(usage.reason, i18n.locale)])}
        </span>
      ))}
      {allLinked ? null : <span className="ml-1">{i18n.t("（在「用途」页签修改）")}</span>}
    </div>
  )
}
