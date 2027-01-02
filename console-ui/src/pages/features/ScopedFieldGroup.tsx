import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, RotateCcw, Save, X } from 'lucide-react'
import { Badge, Button, cn } from '@zhin.js/ui'
import { useI18n } from '../../i18n'
import { SchemaFieldEditor } from '../../components/PluginConfigForm/SchemaFieldEditor'
import type { SchemaEditorDrafts } from '../../components/PluginConfigForm/types'
import { CONSOLE_PATHS } from '../../console-routes.mjs'
import type { Scope } from '../../scope/scope-tree.mjs'
import {
  containsEnvironmentReference, containsRedacted, jsonSchemaToField, overrideDraftSeed,
  type FeatureFieldRow, type FeatureOverrideLevel, type FeatureSummary,
} from './feature-model.mjs'
import { featureFieldTitle } from './feature-field-title.mjs'
import { featureValueText } from './feature-scope-model.mjs'
import { bucketScopedFields, readOnlyEditTarget, sameFieldValue } from './scoped-field-group-model.mjs'

export interface ScopedFieldGroupProps {
  readonly scope: Scope
  readonly feature: FeatureSummary
  readonly level: FeatureOverrideLevel
  readonly fields: readonly FeatureFieldRow[]
  readonly configurable: boolean
  readonly canConfigure: boolean
  readonly busy: boolean
  readonly onSave: (field: FeatureFieldRow, value: unknown) => void
  readonly onRemove: (field: FeatureFieldRow) => void
  /** Global ops.env.write: the Host accepts environment references from this identity. */
  readonly canReferenceEnv: boolean
  /** Field whose last save was refused for an environment reference. */
  readonly envRefused: string | null
}

/**
 * Splits a feature's fields at a scope below 全局 into three clean buckets:
 * 1. Primary editable fields (already customized here, or ≤ 3 defaults shown directly).
 * 2. Remaining unmodified editable fields inside a collapsible `更多设置 (N)`.
 * 3. Non-editable fields rendered separately as muted read-only key → current value rows.
 */
export function ScopedFieldGroup({
  scope, feature, level, fields, configurable, canConfigure, busy, onSave, onRemove, canReferenceEnv, envRefused,
}: ScopedFieldGroupProps) {
  const i18n = useI18n()
  if (!fields.length) {
    return (
      <p className="console-feature-note">
        {configurable ? i18n.t('这个功能没有可配置的字段，只有开关。') : i18n.t('这个功能只有开关，没有可改的设置。')}
      </p>
    )
  }

  const editTarget = readOnlyEditTarget(level, scope, feature.plugin, feature.levels)

  // Identities without feature.configure only see compact read-only key → current value rows.
  if (!canConfigure) {
    return <ReadOnlyFieldList fields={fields} editTarget={null} />
  }

  const { primary, more, readOnly } = bucketScopedFields(fields)

  return (
    <div className="console-scoped-group">
      {primary.length > 0 ? (
        <div className="console-scoped-fields">
          {primary.map(field => (
            <ScopedEditableField
              key={field.name}
              field={field}
              busy={busy}
              onSave={next => onSave(field, next)}
              onRemove={() => onRemove(field)}
              canReferenceEnv={canReferenceEnv}
              refused={envRefused === field.name}
            />
          ))}
        </div>
      ) : null}

      {more.length > 0 ? (
        <details className="console-scoped-more">
          <summary className="console-scoped-more-trigger">
            <ChevronRight className="console-scoped-more-chevron" aria-hidden="true" />
            <span>{i18n.t('更多设置 ({0})', [more.length])}</span>
          </summary>
          <div className="console-scoped-more-body console-scoped-fields">
            {more.map(field => (
              <ScopedEditableField
                key={field.name}
                field={field}
                busy={busy}
                onSave={next => onSave(field, next)}
                onRemove={() => onRemove(field)}
                canReferenceEnv={canReferenceEnv}
                refused={envRefused === field.name}
              />
            ))}
          </div>
        </details>
      ) : null}

      {readOnly.length > 0 ? <ReadOnlyFieldList fields={readOnly} editTarget={editTarget} /> : null}
    </div>
  )
}

interface ScopedEditableFieldProps {
  readonly field: FeatureFieldRow
  readonly busy: boolean
  readonly onSave: (value: unknown) => void
  readonly onRemove: () => void
  readonly canReferenceEnv: boolean
  readonly refused: boolean
}

function ScopedEditableField({ field, busy, onSave, onRemove, canReferenceEnv, refused }: ScopedEditableFieldProps) {
  const i18n = useI18n()
  const seed = useMemo(() => overrideDraftSeed(field), [field])
  const seedSignature = useMemo(() => {
    try { return `${field.overridden ? '1' : '0'}:${JSON.stringify(seed)}` }
    catch { return `${field.overridden ? '1' : '0'}:${String(seed)}` }
  }, [field.overridden, seed])

  const [draft, setDraft] = useState<unknown>(() => seed)
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set())
  const [drafts] = useState<SchemaEditorDrafts>(() => ({ json: new Map(), unions: new Map(), originals: new Map() }))
  const schema = useMemo(() => jsonSchemaToField(field.schema), [field.schema])

  // Keep the local draft synced when the server state reloads after a save or reset.
  useEffect(() => {
    setDraft(seed)
    setInvalid(new Set())
    drafts.json.clear()
    drafts.unions.clear()
    drafts.originals?.clear()
  }, [seedSignature, seed, drafts])

  const dirty = !sameFieldValue(draft, seed)
  const masked = containsRedacted(field.effective) || containsRedacted(field.stored)
  const referenceBlocked = !canReferenceEnv && containsEnvironmentReference(draft)

  const resetDraft = () => {
    setDraft(seed)
    setInvalid(new Set())
    drafts.json.clear()
    drafts.unions.clear()
    drafts.originals?.clear()
  }

  const headerActions = field.overridden ? (
    <>
      <Badge variant="info" size="sm">{i18n.t('已自定义')}</Badge>
      <Button type="button" variant="ghost" size="sm" className="console-scoped-reset-btn" disabled={busy} onClick={onRemove}>
        <RotateCcw className="h-3 w-3" aria-hidden="true" />
        {i18n.t('恢复默认')}
      </Button>
    </>
  ) : undefined

  return (
    <div className={cn('console-scoped-field', field.overridden && 'is-customized')}>
      <SchemaFieldEditor
        name={field.name}
        field={schema}
        value={draft}
        onChange={setDraft}
        path={`$/${field.name}`}
        drafts={drafts}
        clearable={false}
        allowEnvironmentReferences={canReferenceEnv}
        actions={headerActions}
        onValidityChange={(path, bad) => setInvalid(previous => {
          if (previous.has(path) === bad) return previous
          const next = new Set(previous)
          if (bad) next.add(path)
          else next.delete(path)
          return next
        })}
      />
      {masked && !dirty ? (
        <p className="console-feature-note">{i18n.t('当前为已隐藏的敏感值，输入新值后可保存。')}</p>
      ) : null}
      {referenceBlocked || refused ? (
        <p role="alert" className="console-feature-env-note">
          {i18n.t('不能在这里引用环境变量；如需使用密钥，请在环境变量页配置')}{' '}
          <Link to={CONSOLE_PATHS.opsEnv}>{i18n.t('打开环境变量')}</Link>
        </p>
      ) : null}
      {dirty ? (
        <div className="console-scoped-field-bar">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={resetDraft}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {i18n.t('取消')}
          </Button>
          <Button type="button" size="sm" disabled={busy || draft === undefined || invalid.size > 0 || referenceBlocked} onClick={() => onSave(draft)}>
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {i18n.t('保存')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function ReadOnlyFieldList({ fields, editTarget }: {
  readonly fields: readonly FeatureFieldRow[]
  readonly editTarget: { readonly kind: 'parent' | 'global'; readonly href: string } | null
}) {
  const i18n = useI18n()
  const valueCopy = { unset: i18n.t('未设置'), masked: i18n.t('已隐藏的敏感值') }
  return (
    <div className="console-scoped-readonly">
      <div className="console-scoped-readonly-head">
        <span className="console-scoped-readonly-title">{i18n.t('当前生效值（只读）')}</span>
        {editTarget ? (
          <Link to={editTarget.href} className="console-scoped-readonly-link">
            {editTarget.kind === 'parent' ? i18n.t('去上级修改') : i18n.t('去全局修改')}
          </Link>
        ) : null}
      </div>
      <dl className="console-scoped-readonly-list">
        {fields.map(field => {
          const title = featureFieldTitle(field, i18n.locale)
          return (
            <div key={field.name} className="console-scoped-readonly-row">
              <dt className="console-scoped-readonly-key">
                <span>{title}</span>
                {title !== field.name ? <code>{field.name}</code> : null}
              </dt>
              <dd className="console-scoped-readonly-val">{featureValueText(field.effective, valueCopy)}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
