import { StatusState } from '../StatusState'
import { useI18n } from '../../i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Settings, AlertCircle, Save } from 'lucide-react'
import type { PluginConfigFormProps, SchemaField, SchemaEditorDrafts } from './types.js'
import { usePluginConfigDraft } from './usePluginConfigDraft'
import { AgentPresetsEditor } from './AgentPresetsEditor'
import { SchemaFieldEditor } from './SchemaFieldEditor'
import { objectFields, declaredDefaults, initialSchemaValue, updateObjectField, hostValidationSummary, configFieldLayout, isWideConfigField } from './schema-model.mjs'
import { Alert, AlertDescription, Button, Card } from '@zhin.js/console-ui'
import { createConfigDraftGuard } from './draft-guard.mjs'
import { requestConsole } from '../../utils/console-rpc'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { ConfigurationLiveStatus } from './ConfigurationLiveStatus'
import { ApplyFeedback, type ApplyOutcome, type ReadBackMismatch } from '../ApplyFeedback'
import { outcomeFromConfigSave, readBackMismatch, schemaSecretAt } from '../apply-outcome-model.mjs'
import { configurationSupportsApply } from './config-live-status.mjs'
import { filterExcludedValidation, preserveExcludedFields, resolveExcludedFields, shouldAutoApplyConfig } from './exclude-fields-model.mjs'
import { SaveButton, useSaveFeedback } from '../SaveButton'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'

interface ConfigValidation { valid: boolean; schemaAvailable?: boolean; errors: Array<{ path: string; message: string }>; missingEnv: string[] }

export type EditableConfigProps = Omit<PluginConfigFormProps, 'schema' | 'initialConfig'> & {
  sourceRevision?: string
  /** Presentation only: the owner retains one complete draft and CAS baseline. */
  fieldNames?: readonly string[]; excludedFieldNames?: readonly string[]
  /** Root object fields omitted from the form and preserved untouched on save (e.g. `['endpoints']`). */
  excludeFields?: readonly string[]
  /** Automatically omit `endpoints` when the plugin schema declares it. */
  excludeAdapterEndpoints?: boolean
  /** Automatically dispatch `config:apply` after saving so users get 1-step「保存并生效」. */
  autoApply?: boolean
  /** Where an adapter plugin's form is rendered; controls the 1-line account guidance banner. */
  adapterContext?: 'scope-tab' | 'config-page'
  displayTitle?: string
  /** Render flat without an outer card chrome (e.g. inside slide-over drawers). */
  embedded?: boolean
  /** Reports whether this form holds an unsaved draft; reported false again on unmount. */
  onDirtyChange?: (dirty: boolean) => void
}

function initialFormDraft(schema: SchemaField | null, config: unknown, scoped: boolean): unknown {
  // A category must never turn unrelated inherited defaults into explicit file values.
  if (scoped) return config === undefined ? undefined : structuredClone(config)
  return schema ? declaredDefaults(schema, config === undefined && ['object', 'dict', 'list', 'tuple', 'intersect'].includes(schema.type) ? initialSchemaValue(schema) : config) : config
}

export function PluginConfigForm(props: EditableConfigProps) {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope)) return <Card className="mt-4 p-4" role="status">{i18n.t("连接身份已变化，请登录当前 Host 后重新读取配置。")}</Card>
  // A different Host or credential owns a fresh draft and confirmation session.
  return <PluginConfigFormSession key={JSON.stringify([scope, props.pluginName])} {...props} connectionScope={scope} />
}

function PluginConfigFormSession({ pluginName, onSuccess, onDirtyChange, sourceRevision, fieldNames, excludedFieldNames, excludeFields, excludeAdapterEndpoints = false, autoApply = false, adapterContext = 'config-page', displayTitle, embedded, connectionScope }: EditableConfigProps & { connectionScope: string }) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const form = usePluginConfigDraft(pluginName)
  const fields = objectFields(form.schema)
  const isAdapterPlugin = Object.hasOwn(fields, 'endpoints')
  const effectiveExcludedFields = resolveExcludedFields(excludedFieldNames, excludeFields, {
    isAdapter: isAdapterPlugin,
    excludeAdapterEndpoints,
  })
  const scoped = fieldNames !== undefined || excludedFieldNames !== undefined || Boolean(excludeFields?.length) || effectiveExcludedFields.length > 0
  const filtersRootFields = fieldNames !== undefined || effectiveExcludedFields.length > 0
  const applicationSnapshot = form.applicationSnapshot ?? form.snapshot
  const supportsApply = configurationSupportsApply(applicationSnapshot)
  const [localConfig, setLocalConfig] = useState<unknown>(undefined)
  const [draftName, setDraftName] = useState<string | null>(null)
  const [invalidFields, setInvalidFields] = useState<ReadonlySet<string>>(new Set())
  const [draftVersion, setDraftVersion] = useState(0)
  const editorDrafts = useRef<SchemaEditorDrafts>({ json: new Map(), unions: new Map(), originals: new Map() })
  // An unmounted category can still own an invalid JSON draft. Keep saving blocked until it is fixed or discarded.
  const hasInvalidFields = invalidFields.size > 0 || scoped && [...editorDrafts.current.json.values()].some(draft => draft.error)
  const [saving, setSaving] = useState(false)
  const saveFeedback = useSaveFeedback()
  const [saveError, setSaveError] = useState<string | null>(null)
  // The last save's outcome next to 保存: 已生效 / 需要重启 / 未生效, or the read-back that differs.
  const [message, setMessage] = useState<{ outcome: ApplyOutcome; mismatch: ReadBackMismatch | null; unverified: boolean } | null>(null)
  const [validation, setValidation] = useState<ConfigValidation | null>(null)
  const guard = useRef(createConfigDraftGuard())
  const operation = useRef(0)
  const currentName = useRef(pluginName)
  currentName.current = pluginName
  useEffect(() => {
    operation.current++; setSaving(false); setSaveError(null); setMessage(null); setValidation(null)
    return () => { operation.current++ }
  }, [pluginName, connectionScope])
  useEffect(() => {
    if (!form.loaded) return
    if (guard.current.receive(pluginName, form.config, form.snapshot)) {
      setDraftName(pluginName)
      const next = initialFormDraft(form.schema, form.config, scoped)
      setLocalConfig(next); setInvalidFields(new Set())
      editorDrafts.current.json.clear(); editorDrafts.current.unions.clear(); editorDrafts.current.originals?.clear(); setDraftVersion(previous => previous + 1)
      setSaveError(null); setValidation(null)
    }
  }, [pluginName, form.loaded, form.config, form.schema, form.snapshot])
  const dirty = guard.current.dirty
  const reportDirty = useRef(onDirtyChange)
  reportDirty.current = onDirtyChange
  useEffect(() => { reportDirty.current?.(dirty) }, [dirty])
  useEffect(() => () => { reportDirty.current?.(false) }, [])
  const externalRevision = useRef(sourceRevision)
  useEffect(() => {
    if (sourceRevision === externalRevision.current) return
    externalRevision.current = sourceRevision
    if (sourceRevision && sourceRevision !== form.snapshot?.revision) void form.load()
  }, [sourceRevision, form.load, form.snapshot?.revision])
  const objectConfig = localConfig && typeof localConfig === 'object' && !Array.isArray(localConfig) ? localConfig as Record<string, unknown>
    : localConfig === undefined && form.schema?.type === 'object' ? {} : undefined
  const rootObject = form.schema?.type === 'object' && objectConfig !== undefined
  const categoryFields = Object.entries(fields).filter(([name, field]) => !field.hidden
    && (fieldNames === undefined || fieldNames.includes(name)) && !effectiveExcludedFields.includes(name))
  const adapterWithoutGlobalFields = isAdapterPlugin && fieldNames === undefined && rootObject && effectiveExcludedFields.includes('endpoints') && !categoryFields.length
  const unavailableCategory = fieldNames !== undefined ? (!rootObject || !categoryFields.length)
    : (rootObject && effectiveExcludedFields.length > 0 && !categoryFields.length && !adapterWithoutGlobalFields)
  const changeValue = (value: unknown) => {
    if (!isInboxCacheScopeActive(connectionScope)) return
    guard.current.edited(); setValidation(null); setMessage(null)
    setLocalConfig(value)
  }
  const change = (name: string, value: unknown) => changeValue(updateObjectField(localConfig, name, value))
  const fieldValidity = useCallback((path: string, invalid: boolean) => {
    if (!isInboxCacheScopeActive(connectionScope)) return
    if (invalid) guard.current.edited()
    setInvalidFields(previous => {
      if (previous.has(path) === invalid) return previous
      const next = new Set(previous); invalid ? next.add(path) : next.delete(path); return next
    })
  }, [connectionScope])
  // Field-group headers stick right under the action bar, whose height changes as it wraps.
  const actionbarObserver = useRef<ResizeObserver | null>(null)
  const actionbarRef = useCallback((node: HTMLDivElement | null) => {
    actionbarObserver.current?.disconnect()
    actionbarObserver.current = null
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => node.parentElement?.style.setProperty('--config-sticky-top', `${node.offsetHeight}px`))
    observer.observe(node)
    actionbarObserver.current = observer
  }, [])
  const handleSave = async () => {
    if (!isInboxCacheScopeActive(connectionScope) || form.scope !== connectionScope || form.snapshot?.connectionScope !== connectionScope
      || saving || !form.loaded || draftName !== pluginName || hasInvalidFields || !form.schema) return
    const name = pluginName
    const operationId = ++operation.current
    const currentOperation = () => isInboxCacheScopeActive(connectionScope) && currentName.current === name && operation.current === operationId
    setSaving(true); setSaveError(null); setMessage(null); saveFeedback.reset()
    try {
      const submitted = preserveExcludedFields(localConfig, form.config, effectiveExcludedFields)
      const rawChecked = await requestConsole<ConfigValidation>({ type: 'plugin:validate-config', pluginName: name, data: submitted })
      if (!currentOperation()) return
      const checked = filterExcludedValidation(rawChecked, effectiveExcludedFields)
      setValidation(checked)
      if (checked.schemaAvailable === false) throw new Error(i18n.t("配置字段定义不可用，请在文件管理中查看配置。"))
      if (!checked.valid || checked.missingEnv.length > 0) return
      const result = await form.setConfig(submitted, guard.current.snapshot)
      if (!currentOperation()) return
      guard.current.saved()
      let effectiveResult: { revision?: string; restartRequired?: boolean; application?: unknown; applicationError?: string } = result
      if (autoApply && shouldAutoApplyConfig(result, supportsApply || configurationSupportsApply(result))) {
        try {
          const applied = await requestConsole<
            | { status: 'applied'; application?: unknown }
            | { status: 'conflict'; revision?: string; message?: string }
            | { status: 'invalid'; message?: string }
            | { status: 'unconfirmed'; message?: string }
          >({ type: 'config:apply', expectedRevision: result.revision })
          if (!currentOperation()) return
          if (applied?.status === 'applied') effectiveResult = { ...result, application: applied.application, applicationError: undefined }
          else if (applied?.status === 'invalid') effectiveResult = { ...result, applicationError: 'invalid' }
          else if (applied?.status === 'conflict') effectiveResult = { ...result, applicationError: 'superseded' }
          else if (applied?.status === 'unconfirmed') effectiveResult = { ...result, applicationError: 'unconfirmed' }
        } catch {
          // Saving already succeeded; keep the save receipt if auto-apply could not be confirmed.
        }
      }
      onSuccess?.()
      // Read back what the Host now holds: a value that differs is never reported as saved.
      const reread = await form.load()
      if (!currentOperation()) return
      const schema = reread ? form.schema : null
      const mismatch = reread ? readBackMismatch(submitted, reread.config, { isSecret: path => schemaSecretAt(schema, path) }) : null
      setMessage({
        outcome: outcomeFromConfigSave(effectiveResult, result.revision),
        mismatch,
        unverified: !reread,
      })
      // 已保存 on the button only when the Host reads back what was submitted.
      if (reread && !mismatch) saveFeedback.markSaved()
    } catch (cause) { if (currentOperation()) setSaveError(cause instanceof Error ? cause.message : i18n.t("保存失败，草稿已保留")) }
    finally { if (currentOperation()) setSaving(false) }
  }
  if (!form.loaded && !form.error) return <StatusState kind="loading" className="mt-4" title={i18n.t("正在读取插件配置和字段定义…")} onRetry={() => void form.load()} />
  if (form.error && !form.loaded) return <Card className="mt-4 p-4 space-y-2" role="alert"><p>{i18n.t("配置读取失败。")}</p><p className="text-xs">{form.error}</p><Button variant="secondary" onClick={() => void form.load()}>{i18n.t("重试读取")}</Button><Link className="text-sm underline" to="/ops/files">{i18n.t("打开文件管理")}</Link></Card>
  if (form.schemaError || !form.schema) return <Card className="mt-4 p-4 space-y-2" role="alert">
    <p>{i18n.t("配置字段定义不可用，请在文件管理中查看配置。")}</p>
    {form.schemaError ? <p className="text-xs text-muted-foreground">{form.schemaError}</p> : null}
    <Link className="text-sm underline" to="/ops/files">{i18n.t("打开文件管理")}</Link>
  </Card>
  const body = <>
    <div ref={actionbarRef} className="console-config-actionbar">
      <div className="flex min-w-0 items-center gap-2"><Settings className="h-4 w-4 shrink-0 text-muted-foreground" /><h3 className="truncate text-sm font-semibold">{displayTitle ?? `${i18n.t("配置 · ")}${pluginName}`}</h3>{dirty ? <span className="console-dirty-pill" role="status">{i18n.t("有未保存的修改")}</span> : null}</div>
      <SaveButton size="sm" onClick={() => void handleSave()} saving={saving} saved={saveFeedback.saved} disabled={saving || draftName !== pluginName || form.loading || !!form.error || hasInvalidFields || adapterWithoutGlobalFields}><Save className="h-4 w-4" />{scoped && pluginName === 'ai' ? i18n.t("保存全部修改") : autoApply ? i18n.t("保存并生效") : i18n.t("保存配置")}</SaveButton>
    </div>
    {isAdapterPlugin ? (
      <Alert className="py-2.5">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {adapterContext === 'scope-tab' ? (
            <span>{i18n.t('账号请在「概览 / 账号工作台」标签页实时管理，此处仅调整插件全局默认参数。')}</span>
          ) : (
            <>
              <span>{i18n.t('账号请在对应适配器工作台增删和启停（实时生效），此处仅修改插件全局默认参数。')}</span>
              <Link className="font-medium text-primary underline underline-offset-2 whitespace-nowrap" to={`/scope/${encodeURIComponent(pluginName)}`}>
                {i18n.t('前往适配器工作台')}
              </Link>
            </>
          )}
        </AlertDescription>
      </Alert>
    ) : null}
    {(saveError || form.error) ? <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{saveError ?? form.error}{i18n.t("。草稿已保留。")}<Link className="ml-2 underline" to="/ops/files">{i18n.t("打开文件管理")}</Link>{form.errorOperation === 'read' ? <Button variant="secondary" size="sm" onClick={() => void form.load()}>{i18n.t("重试读取")}</Button> : null}</AlertDescription></Alert> : null}
    {validation && (!validation.valid || validation.missingEnv.length > 0) ? <Alert variant={validation.valid && !validation.missingEnv.length ? 'default' : 'destructive'}><AlertDescription><p>{hostValidationSummary(validation, i18n.locale)}</p>{validation.errors.map(item => <p key={`${item.path}:${item.message}`}>{item.path}: {item.message}</p>)}{validation.missingEnv.length ? <p>{i18n.t("缺少环境变量：")}{validation.missingEnv.join('、')}。<Link className="underline" to="/ops/env">{i18n.t("配置环境变量")}</Link>{i18n.t("后重新校验。")}</p> : null}</AlertDescription></Alert> : null}
    {message ? <ApplyFeedback outcome={message.outcome} mismatch={message.mismatch} unverified={message.unverified} onRestarted={async () => {
      // After the restart the file's application status for its revision is the evidence.
      const reread = await form.load()
      return reread ? outcomeFromConfigSave(reread.snapshot, reread.snapshot.revision) : null
    }} /> : null}
    <ConfigurationLiveStatus result={applicationSnapshot}
      revision={applicationSnapshot?.revision} onRefresh={() => void form.load()}
      onApply={supportsApply ? () => void form.applyConfiguration() : undefined}
      disabled={form.loading || saving || form.applyBlocked} applying={form.applyLoading} actionError={form.applyError} />
    {hasInvalidFields && <p role="alert" className="text-sm text-destructive">{i18n.t("有字段 JSON 草稿格式错误，修正后才能保存。")}</p>}
    <fieldset key={draftVersion} disabled={saving || form.loading} className="console-config-fieldset">{unavailableCategory ? <div role="alert"><p>{i18n.t("此分类暂时无法编辑。")}</p><Link className="text-sm underline" to="/ops/files">{i18n.t("打开文件管理")}</Link></div> : adapterWithoutGlobalFields ? <p className="text-sm text-muted-foreground">{i18n.t("此适配器没有额外的全局默认参数，账号请在「概览 / 账号工作台」标签页管理。")}</p> : rootObject ? <>{configFieldLayout(categoryFields).map(group => <section key={group.title ?? ''} className="console-config-group" aria-label={group.title ?? undefined}>
      {group.title ? <h4 className="console-config-group-title">{group.title}</h4> : null}
      <div className="console-config-grid">{group.fields.map(([name, field]) => <div key={name} className={isWideConfigField(field) || (pluginName === 'ai' && name === 'agents') ? 'console-config-cell is-wide' : 'console-config-cell'}>{pluginName === 'ai' && name === 'agents' ? <AgentPresetsEditor value={objectConfig[name]} field={field} ai={objectConfig} onChange={value => change(name, value)} drafts={editorDrafts.current} onValidityChange={fieldValidity} /> : <SchemaFieldEditor path={`$/${JSON.stringify(name)}`} drafts={editorDrafts.current} onValidityChange={fieldValidity} name={name} useDeclaredDefaults={scoped} developerMode={developerMode} field={form.schema?.secret ? { ...field, secret: true } : field} value={objectConfig[name]} onChange={value => change(name, value)} />}</div>)}</div>
    </section>)}{(!Object.keys(fields).length && !Object.keys(objectConfig).length && !form.schema.additional) ? <p className="text-sm text-muted-foreground">{i18n.t("此项无需配置。")}</p> : null}{!filtersRootFields && (form.schema.additional || Object.keys(objectConfig).some(key => !Object.hasOwn(fields, key))) ? <div className="console-config-cell is-wide"><SchemaFieldEditor name={i18n.t("其他字段")} path="$/additional" drafts={editorDrafts.current} onValidityChange={fieldValidity} reservedKeys={Object.keys(fields)} developerMode={developerMode} field={{ type: 'object', object: {}, additional: form.schema.additional, secret: form.schema.secret }} value={Object.fromEntries(Object.entries(objectConfig).filter(([key]) => !Object.hasOwn(fields, key)))} onChange={value => {
      const next = Object.fromEntries(Object.entries(objectConfig).filter(([key]) => Object.hasOwn(fields, key)))
      if (value && typeof value === 'object' && !Array.isArray(value)) for (const [key, child] of Object.entries(value)) if (!Object.hasOwn(fields, key)) Object.defineProperty(next, key, { value: child, enumerable: true, configurable: true, writable: true })
      changeValue(next)
    }} /></div> : null}</> : <SchemaFieldEditor name={displayTitle ?? pluginName} field={form.schema} value={localConfig} useDeclaredDefaults={scoped} developerMode={developerMode} onChange={changeValue} drafts={editorDrafts.current} onValidityChange={fieldValidity} />}</fieldset>
  </>
  if (embedded) return <div className="console-config-form is-embedded">{body}</div>
  return <Card className="console-config-form mt-0">{body}</Card>
}
