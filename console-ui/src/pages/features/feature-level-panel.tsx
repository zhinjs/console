import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, Lock, RefreshCw, RotateCcw, Search } from 'lucide-react'
import { Alert, AlertDescription, Badge, Button, Card, cn, Input, Skeleton, Switch } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'
import { StatusState } from '../../components/StatusState'
import { ActionReceipt, useActionReceipt } from '../../components/ActionReceipt'
import { outcomeFromFeatureWrite } from '../../components/apply-outcome-model.mjs'
import { receiptBlocksActions, type ReceiptPlan } from '../../components/action-receipt-model.mjs'
import { featureGlobalHref } from '../../console-routes.mjs'
import { FEATURE_RPC } from '../../contracts/zhin-console'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission, scopePermissionTarget } from '../../utils/console-access.mjs'
import { requestConsole } from '../../utils/console-rpc'
import { statusFromError } from '../../components/status-state-model.mjs'
import { ObjectSection } from '../../scope/ObjectPageLayout'
import { SCOPE_LEVEL_LABELS, scopeHref, scopeKey, type Scope } from '../../scope/scope-tree.mjs'
import {
  featuresAtLevel, readFeatureDetail, readFeatureWriteResult, removeOverrideRequest, setEnabledRequest,
  setOverrideRequest, type FeatureDetail, type FeatureFieldRow, type FeatureLevel, type FeatureOverrideLevel, type FeatureSummary,
} from './feature-model.mjs'
import {
  FEATURE_ROW_FILTERS, featureChangeApplied, featureLevelRow, featureLockHref,
  featureReadBackMismatch, featureReceiptOutcome, featureRowCounts, featureValueText, featureWriteSharesRevision, filterFeatureRows, overrideProvenance,
  type FeatureChange, type FeatureLevelRow, type FeatureRowFilter,
} from './feature-scope-model.mjs'
import { useFeatureList } from './use-feature-data'
import { SwitchHitArea } from './feature-switch'
import { ScopedFieldGroup } from './ScopedFieldGroup'
import { featureReceiptKey } from './adapter-switch-model.mjs'
import './feature-level-panel.css'

type I18n = ReturnType<typeof useI18n>
type DetailState = { status: 'loading' | 'ready' | 'failed'; value: FeatureDetail | null; error: unknown }

function levelTitle(level: FeatureOverrideLevel, i18n: I18n): string {
  if (level === 'adapter') return i18n.t('这个适配器的功能')
  if (level === 'endpoint') return i18n.t('这个账号的功能')
  return i18n.t('这个会话的功能')
}

function filterLabel(id: FeatureRowFilter, i18n: I18n): string {
  return id === 'all' ? i18n.t('全部') : id === 'overridden' ? i18n.t('已自定义') : id === 'disabled' ? i18n.t('已关闭') : i18n.t('上级已关闭')
}

function detailRequest(plugin: string, level: FeatureLevel, key?: string) {
  return { type: FEATURE_RPC.GET, plugin, level, ...(key ? { key } : {}) }
}

async function readDetail(plugin: string, level: FeatureLevel, key?: string): Promise<FeatureDetail> {
  return readFeatureDetail(await requestConsole<unknown>(detailRequest(plugin, level, key)))
}

/** `feature.get` of every listed plugin at one level, read in parallel; one plugin can be re-read alone. */
function useLevelDetails(plugins: readonly string[], level: FeatureLevel, key: string) {
  const [details, setDetails] = useState<Record<string, DetailState>>({})
  const generation = useRef(0)
  const names = plugins.join('\u0000')
  const loadOne = useCallback((plugin: string, ticket = generation.current) => {
    setDetails(previous => ({ ...previous, [plugin]: { status: previous[plugin]?.value ? previous[plugin].status : 'loading', value: previous[plugin]?.value ?? null, error: null } }))
    readDetail(plugin, level, key).then(
      value => { if (ticket === generation.current) setDetails(previous => ({ ...previous, [plugin]: { status: 'ready', value, error: null } })) },
      (error: unknown) => { if (ticket === generation.current) setDetails(previous => ({ ...previous, [plugin]: { status: 'failed', value: previous[plugin]?.value ?? null, error } })) },
    )
  }, [level, key])
  const loadAll = useCallback(() => {
    const ticket = ++generation.current
    for (const plugin of names ? names.split('\u0000') : []) loadOne(plugin, ticket)
  }, [names, loadOne])
  useEffect(() => {
    loadAll()
    return () => { generation.current += 1 }
  }, [loadAll])
  // A file-level write answers with the file's new revision: every row adopts it at once, before
  // the re-read lands, so a second row written meanwhile does not send the old one.
  const adoptRevision = useCallback((revision: string) => {
    if (!revision) return
    setDetails(previous => Object.fromEntries(Object.entries(previous).map(([plugin, state]) => [plugin,
      state.value ? { ...state, value: { ...state.value, revision } } : state])))
  }, [])
  return { details, reload: loadOne, reloadAll: loadAll, adoptRevision }
}

/**
 * 功能 tab below 全局 (ADR 0050 / 0052 / 0055): one row per plugin with its effective state,
 * subtle `已自定义` indicator when customized here, and clean parent-disabled link when turned off
 * above. Expanded, `<ScopedFieldGroup>` shows editable fields directly, tucks extra defaults into
 * `更多设置`, and separates read-only fields into compact key → value rows.
 */
export function FeatureLevelPanel({ scope }: { scope: Scope }) {
  const i18n = useI18n()
  const level = scope.level as FeatureOverrideLevel
  const key = scopeKey(scope) ?? ''
  const list = useFeatureList()
  const features = useMemo(() => list.value ? featuresAtLevel(list.value.features, level) : [], [list.value, level])
  const plugins = useMemo(() => features.map(feature => feature.plugin), [features])
  const { details, reload, reloadAll, adoptRevision } = useLevelDetails(plugins, level, key)
  const [filter, setFilter] = useState<FeatureRowFilter>('all')
  const [query, setQuery] = useState('')
  const rows = useMemo(() => features.map(feature => featureLevelRow(feature, details[feature.plugin]?.value ?? null, level)), [features, details, level])
  const counts = featureRowCounts(rows)
  const visible = filterFeatureRows(rows, filter, query)
  const title = levelTitle(level, i18n)
  const refresh = () => { list.refresh(); reloadAll() }
  if (list.status === 'unsupported' || list.status === 'forbidden') {
    return (
      <StatusState kind={list.status} permissions={list.status === 'forbidden' ? ['feature.view'] : undefined}
        description={list.status === 'unsupported' ? i18n.t('按{0}配置功能需要新版 Host。升级前这里沿用上级的配置。', [i18n.t(SCOPE_LEVEL_LABELS[level])]) : undefined} />
    )
  }
  return (
    <ObjectSection title={title}
      actions={<Button variant="secondary" size="sm" onClick={refresh} disabled={list.status === 'loading'}><RefreshCw className={list.status === 'loading' ? 'animate-spin' : ''} />{i18n.t('刷新')}</Button>}>
      <FeatureReadOnlyNote scope={scope} />
      {level === 'conversation' && Object.values(details).some(state => state.value?.persistent === false) ? (
        <Alert role="status" variant="warning"><AlertDescription>{i18n.t('当前数据库不支持持久化，重启后丢失')}</AlertDescription></Alert>
      ) : null}
      {list.status === 'error' ? <StatusState error={list.error} onRetry={list.refresh} /> : null}
      {list.status === 'loading' && !list.value ? (
        <StatusState kind="loading" onRetry={list.refresh} placeholder={<div className="space-y-2">{[0, 1, 2].map(index => <Skeleton key={index} className="h-16" />)}</div>} />
      ) : list.value && !features.length ? (
        <StatusState kind="empty" title={i18n.t('没有可在这一层设置的功能')} description={i18n.t('只支持全局配置的功能不会出现在这里；它们在全局「功能」页签里。')}
          actions={<Button asChild size="sm" variant="secondary"><Link to={scopeHref({}, 'features')}>{i18n.t('查看全局功能')}</Link></Button>} />
      ) : list.value ? (
        <>
          <div className="console-feature-toolbar">
            <div className="console-feature-filters" role="group" aria-label={i18n.t('筛选功能')}>
              {FEATURE_ROW_FILTERS.map(id => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn('console-feature-filter', filter === id && 'is-active')}>
                  {filterLabel(id, i18n)}<span className="console-feature-filter-count">{counts[id]}</span>
                </button>
              ))}
            </div>
            <label className="console-feature-search">
              <Search aria-hidden="true" />
              <Input className="h-8" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={i18n.t('搜索功能')} aria-label={i18n.t('搜索功能')} />
            </label>
          </div>
          {!visible.length ? (
            <StatusState kind="empty" compact title={i18n.t('没有符合条件的功能')} actions={<Button size="sm" variant="secondary" onClick={() => { setFilter('all'); setQuery('') }}>{i18n.t('清除筛选')}</Button>} />
          ) : (
            <Card className="console-feature-rows overflow-hidden p-0" role="list" aria-label={title}>
              {visible.map(row => {
                const feature = features.find(item => item.plugin === row.plugin)!
                return <FeatureRow key={row.plugin} scope={scope} level={level} levelKey={key} feature={feature} row={row}
                  detail={details[row.plugin] ?? { status: 'loading', value: null, error: null }}
                  reload={() => { if (featureWriteSharesRevision(level)) reloadAll(); else reload(row.plugin) }}
                  adoptRevision={featureWriteSharesRevision(level) ? adoptRevision : undefined} />
              })}
            </Card>
          )}
        </>
      ) : null}
    </ObjectSection>
  )
}

function StateBadge({ row }: { row: FeatureLevelRow }) {
  const i18n = useI18n()
  if (row.state === 'locked') return null
  if (row.state === 'enabled') return <Badge variant="outline" size="sm">{i18n.t('启用')}</Badge>
  if (row.state === 'disabled') return <Badge variant="outline" size="sm">{i18n.t('已关闭')}</Badge>
  return <Badge variant="outline" size="sm">{i18n.t('状态未知')}</Badge>
}

/** Clean read-only state when turned off at a higher scope: 「由全局关闭」 + compact 「去修改 →」 link. */
function LockLink({ row, scope }: { row: FeatureLevelRow; scope: Scope }) {
  const i18n = useI18n()
  if (!row.lockedBy) return null
  const label = row.lockedBy === 'global' ? i18n.t('由全局关闭')
    : row.lockedBy === 'adapter' ? i18n.t('由适配器关闭') : i18n.t('由账号关闭')
  // A nested plugin is locked wherever an ancestor is off at a level above (ADR 0050 §4): the Host
  // names the level, not which of the two switched it off.
  const parent = row.plugin.includes('/') ? row.plugin.slice(0, row.plugin.lastIndexOf('/')) : null
  return (
    <span className="console-feature-lock">
      <Badge variant="secondary" size="sm"><Lock className="h-3 w-3" aria-hidden="true" />{label}</Badge>
      <Link to={featureLockHref(row.lockedBy, scope)} className="console-feature-lock-link">
        {i18n.t('去修改 →')}
      </Link>
      {parent ? <span className="console-feature-source">{i18n.t('本插件或上级插件 {0} 在那一层停用', [parent])}</span> : null}
    </span>
  )
}

interface PendingChange { readonly body: Record<string, unknown> & { type: string }; readonly change: FeatureChange }

const pendingOf = (plan: ReceiptPlan) => plan.payload as PendingChange | undefined

interface FeatureRowProps {
  readonly scope: Scope
  readonly level: FeatureOverrideLevel
  readonly levelKey: string
  readonly feature: FeatureSummary
  readonly row: FeatureLevelRow
  readonly detail: DetailState
  readonly reload: () => void
  /** File levels: the new revision a write answered with, for every row of the level. */
  readonly adoptRevision?: (revision: string) => void
}

function FeatureRow({ scope, level, levelKey, feature, row, detail, reload, adoptRevision }: FeatureRowProps) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  // An adapter- or account-scoped binding may toggle / configure here (a conversation counts as its account).
  const target = scopePermissionTarget(scope)
  const canToggle = hasConsolePermission('feature.toggle', access, target)
  const canConfigure = hasConsolePermission('feature.configure', access, target)
  const [open, setOpen] = useState(false)
  const value = detail.value
  // Kept per scope + plugin outside the tab (action-receipt-store): leaving 功能 mid-write or with an
  // unknown outcome and coming back shows the same receipt, so the write cannot be sent twice.
  const receipt = useActionReceipt({
    persistKey: featureReceiptKey(level, levelKey, feature.plugin),
    submit: async plan => {
      const current = pendingOf(plan)
      if (!current) throw new Error('No change')
      try {
        let reply: unknown
        try {
          reply = await requestConsole<unknown>(current.body)
        } catch (error) {
          // 400 `environment-reference`: refused, nothing written; the field editor says why in place.
          if (statusFromError(error).serverCode === 'environment-reference') {
            return { status: 'failed', message: i18n.t('不能在这里引用环境变量；如需使用密钥，请在环境变量页配置'), reason: 'environment-reference' }
          }
          throw error
        }
        const result = readFeatureWriteResult(reply)
        if (result.status === 'saved' || result.status === 'unchanged') adoptRevision?.(result.revision)
        const outcome = featureReceiptOutcome(result)
        if (outcome.locked) throw Object.assign(new Error(outcome.message), { code: 'locked', lockedBy: outcome.lockedBy })
        // What the write does to the running instance (features.md「生效方式」) and whether a fresh
        // read shows it: a read-back that differs is reported instead of success.
        const apply = outcomeFromFeatureWrite(result, level) ?? undefined
        let mismatch = null
        if (result.status === 'saved') {
          try { mismatch = featureReadBackMismatch(await readDetail(feature.plugin, level, levelKey), current.change) }
          catch { return { ...outcome, apply, message: [outcome.message, i18n.t('保存后没能重新读取核对，请刷新确认保存的值。')].filter(Boolean).join('\n') } }
        }
        // Saved, but only in memory: say so next to the receipt (ADR 0055 §6).
        if (result.status === 'saved' && result.persistent === false) {
          return { ...outcome, apply, ...(mismatch ? { mismatch } : {}), message: [outcome.message, i18n.t('当前数据库不支持持久化，重启后丢失')].filter(Boolean).join('\n') }
        }
        return { ...outcome, apply, ...(mismatch ? { mismatch } : {}) }
      } finally {
        // Every outcome re-reads: a conflict or lock shows the newer state, a success its effect.
        reload()
      }
    },
    verify: async plan => {
      const current = pendingOf(plan)
      if (!current) return undefined
      const applied = featureChangeApplied(await readDetail(feature.plugin, level, levelKey), current.change)
      reload()
      // A verified write applies like any other at this level (features.md「生效方式」).
      return { applied, ...(applied && (level === 'adapter' || level === 'endpoint' || level === 'conversation') ? { apply: outcomeFromFeatureWrite({ status: 'saved' }, level) ?? undefined } : {}) }
    },
  })
  const busy = receiptBlocksActions(receipt.state)
  // The field whose last save the Host refused for an environment reference (shown in its editor).
  const envRefusedField = receipt.state.phase === 'failed' && receipt.state.status?.reason === 'environment-reference'
    ? (receipt.state.plan ? pendingOf(receipt.state.plan)?.change : undefined) : undefined
  const envRefused = envRefusedField?.kind === 'set' ? envRefusedField.field : null
  // Values are environment-expanded: only a global ops.env.write may plant `${…}` / `env://`.
  const canReferenceEnv = hasConsolePermission('ops.env.write', access)
  const valueCopy = { unset: i18n.t('未设置'), masked: i18n.t('已隐藏的敏感值') }
  // 「在会话 group:1 关闭 X」: the identity is set off by spaces; 全局 has none (「在全局关闭 X」).
  const identity = level === 'conversation' ? `${scope.kind}:${scope.id}` : level === 'endpoint' ? `${scope.adapter} / ${scope.endpoint}` : level === 'adapter' ? scope.adapter : ''
  const where = identity ? `${i18n.t(SCOPE_LEVEL_LABELS[level])} ${identity}${i18n.locale.startsWith("zh") ? " " : ""}` : i18n.t(SCOPE_LEVEL_LABELS[level])
  const prepare = (change: PendingChange, plan: { title: string; changes?: string[]; danger?: boolean; confirmLabel?: string; summary?: string }) => {
    receipt.prepare({ ...plan, payload: change })
  }
  const toggle = (enabled: boolean) => {
    if (!value || value.lockedBy) return
    prepare({ body: setEnabledRequest({ plugin: feature.plugin, level, key: levelKey, enabled, revision: value.revision }), change: { kind: 'enabled', enabled } }, {
      title: enabled ? i18n.t('在{0}启用 {1}', [where, row.displayName]) : i18n.t('在{0}关闭 {1}', [where, row.displayName]),
      changes: [i18n.t('启用状态：{0} → {1}', [value.enabled ? i18n.t('启用') : i18n.t('关闭'), enabled ? i18n.t('启用') : i18n.t('关闭')])],
      summary: enabled ? undefined : i18n.t('关闭后，这一层以下的范围都不能再打开它。'),
      // Turning a feature off for a whole adapter affects every account under it.
      danger: !enabled && level === 'adapter',
      confirmLabel: enabled ? i18n.t('启用') : i18n.t('关闭'),
    })
  }
  const saveField = (field: FeatureFieldRow, next: unknown) => {
    if (!value) return
    prepare({ body: setOverrideRequest({ plugin: feature.plugin, level, key: levelKey, field: field.name, value: next, revision: value.revision }), change: { kind: 'set', field: field.name, value: next } }, {
      title: i18n.t('修改 {0} · {1}', [row.displayName, field.name]),
      changes: [i18n.t('{0}：{1} → {2}', [field.name, featureValueText(field.overridden ? field.stored : field.effective, valueCopy), featureValueText(next, valueCopy)])],
      confirmLabel: i18n.t('保存修改'),
    })
  }
  const removeField = (field: FeatureFieldRow) => {
    if (!value) return
    prepare({ body: removeOverrideRequest({ plugin: feature.plugin, level, key: levelKey, field: field.name, revision: value.revision }), change: { kind: 'remove', field: field.name } }, {
      title: i18n.t('将 {0} · {1} 恢复默认', [row.displayName, field.name]),
      changes: [i18n.t('{0} 将恢复为默认值', [field.name])],
      danger: true,
      confirmLabel: i18n.t('恢复默认'),
    })
  }
  const clearAll = () => {
    if (!value) return
    prepare({ body: removeOverrideRequest({ plugin: feature.plugin, level, key: levelKey, revision: value.revision }), change: { kind: 'clear' } }, {
      title: i18n.t('将 {0} 恢复默认', [row.displayName]),
      changes: [
        ...(row.switchOverridden ? [i18n.t('开关将恢复为默认状态')] : []),
        ...row.fields.filter(field => field.overridden).map(field => i18n.t('{0} 将恢复为默认值', [field.name])),
      ],
      danger: true,
      confirmLabel: i18n.t('恢复默认'),
    })
  }
  // While a write is in flight the switch only reads as disabled (aria-disabled): a real `disabled`
  // would drop keyboard focus to the page start.
  const switchState = { checked: row.state === 'enabled', disabled: !value || row.state === 'locked' || !canToggle, busy }
  const expandable = Boolean(value)
  // Who changed this level and through what (chat self-service, Console, CLI), when the Host says (#1250).
  const provenance = value && row.overriddenHere ? overrideProvenance(value, i18n.locale) : null
  return (
    <div role="listitem" className={cn('console-feature-row', open && 'is-open')}>
      <div className="console-feature-row-head">
        <Button variant="ghost" size="icon" className="console-feature-expand" data-feature-expand aria-expanded={open} disabled={!expandable}
          aria-label={open ? i18n.t('收起 {0}', [row.displayName]) : i18n.t('展开 {0}', [row.displayName])} onClick={() => setOpen(previous => !previous)}>
          {open ? <ChevronDown /> : <ChevronRight />}
        </Button>
        <div className="console-feature-row-name">
          <Link to={featureGlobalHref(feature.plugin)} className="console-feature-row-title">{row.displayName}</Link>
          {row.displayName !== row.plugin ? <code className="console-feature-row-id" title={row.plugin}>{row.plugin}</code> : null}
        </div>
        <div className="console-feature-row-meta">
          {detail.status === 'loading' && !value ? <Skeleton className="h-5 w-24" /> : value ? <>
            <StateBadge row={row} />
            {row.lockedBy ? <LockLink row={row} scope={scope} /> : null}
            {row.overriddenHere ? <Badge variant="info" size="sm" title={provenance ?? undefined}>{i18n.t('已自定义')}</Badge> : null}
            {!row.configurable ? <Badge variant="outline" size="sm">{i18n.t('仅开关')}</Badge> : null}
          </> : null}
        </div>
        <div className="console-feature-row-switch">
          <SwitchHitArea>
            <Switch aria-label={i18n.t('{0} · 启用', [row.displayName])} checked={switchState.checked} disabled={switchState.disabled}
              aria-disabled={switchState.disabled || switchState.busy || undefined} className={switchState.busy ? 'cursor-wait opacity-60' : undefined}
              title={!canToggle ? i18n.t('当前身份不能启停功能') : undefined} onCheckedChange={checked => { if (!switchState.disabled && !switchState.busy) toggle(checked === true) }} />
          </SwitchHitArea>
        </div>
      </div>
      {detail.status === 'failed' ? <div className="console-feature-row-body"><StatusState compact error={detail.error} onRetry={reload} /></div> : null}
      <ActionReceipt controller={receipt} className="console-feature-row-receipt" lockHref={featureLockHref(receipt.state.status?.lockedBy ?? row.lockedBy ?? 'global', scope)} onRestarted={reload} />
      {open && value ? (
        <div className="console-feature-row-body">
          {provenance ? <p className="text-xs text-muted-foreground" role="note">{provenance}</p> : null}
          <ScopedFieldGroup
            scope={scope}
            feature={feature}
            level={level}
            fields={row.fields}
            configurable={row.configurable}
            canConfigure={canConfigure}
            busy={busy}
            onSave={saveField}
            onRemove={removeField}
            canReferenceEnv={canReferenceEnv}
            envRefused={envRefused}
          />
          {row.overriddenHere && canConfigure ? (
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" disabled={busy} onClick={clearAll}><RotateCcw />{i18n.t('恢复默认')}</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Shown above the rows when the identity may only read (at `scope`, scoped bindings included). */
export function FeatureReadOnlyNote({ scope }: { scope?: Scope }) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const target = scopePermissionTarget(scope)
  if (hasConsolePermission('feature.configure', access, target) && hasConsolePermission('feature.toggle', access, target)) return null
  return <Alert role="status"><AlertDescription>{i18n.t('当前身份只能查看部分功能设置，无法修改。')}</AlertDescription></Alert>
}
