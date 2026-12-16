import { useI18n } from '../../i18n'
import { Badge, Button } from '@zhin.js/console-ui'
import { configurationRuntimeStatus, configurationEffectLabel, configurationGroupLabel, configurationGroupTitle, configurationPath, configurationPathLabel } from './config-live-status.mjs'

export function ConfigurationLiveStatus({ result, revision, onRefresh, onApply, disabled, applying, actionError }: {
  result: unknown; revision?: string; onRefresh?: () => void; onApply?: () => void; disabled?: boolean; applying?: boolean; actionError?: string | null
}) {
  const i18n = useI18n()
  const state = configurationRuntimeStatus(result, revision, i18n.locale)
  const current = state.kind !== 'stale'
  const counts = [...new Set(state.groups.map(group => group.status))]
  const short = (value: string) => value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value
  const synced = state.kind === 'applied'
  return <section aria-label={i18n.t('运行生效状态')} className="console-live-status">
    <div className="console-live-status-bar">
      <div className="console-live-status-copy">
        <span className={`console-live-status-dot is-${state.kind}`} aria-hidden="true" />
        <p role="status" className={state.kind === 'failed' ? 'text-xs font-medium text-destructive' : synced ? 'text-xs font-medium text-foreground' : 'text-xs text-muted-foreground'}>
          {synced ? i18n.t('已生效') : state.summary}
        </p>
      </div>
      {(onRefresh || onApply) ? <div className="console-live-status-actions">
        {onRefresh ? <Button type="button" size="sm" variant="ghost" className="h-7 px-2.5 text-xs" onClick={onRefresh}>{i18n.t('刷新')}</Button> : null}
        {onApply ? <Button type="button" size="sm" variant={synced ? 'ghost' : 'secondary'} className={synced ? 'h-7 px-2.5 text-xs text-muted-foreground' : 'h-7 px-2.5 text-xs'} disabled={disabled} aria-busy={applying} onClick={onApply}>{i18n.t(applying ? '应用中…' : '应用配置')}</Button> : null}
      </div> : null}
    </div>
    {actionError ? <p role="alert" className="text-xs text-destructive">{actionError}</p> : null}
    {revision && state.application && !current ? <p className="text-xs text-muted-foreground">{i18n.t('结果来自较早保存的配置文件，不代表当前文件。')}</p> : null}
    {counts.length ? <div className="flex flex-wrap gap-1.5">{counts.map(status => <Badge key={status}
      variant={!current ? 'outline' : status === 'applied' ? 'outline' : status === 'failed' ? 'destructive' : 'warning'}>
      {current ? configurationGroupLabel(status, i18n.locale) : i18n.t('旧版本：{0}', [configurationGroupLabel(status, i18n.locale)])} · {state.groups.filter(group => group.status === status).length}
    </Badge>)}</div> : null}
    {state.groups.length ? <ul className="divide-y text-xs">{state.groups.map(group => <li key={group.id} className="py-1.5 first:pt-0 last:pb-0 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium break-all">{configurationGroupTitle(group.id, i18n.locale)}</span>
        <span className="text-xs text-muted-foreground">{configurationEffectLabel(group.effect, i18n.locale)} · {current ? configurationGroupLabel(group.status, i18n.locale) : i18n.t('旧版本：{0}', [configurationGroupLabel(group.status, i18n.locale)])}</span></div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{group.paths.map(path => <span className="break-all" key={configurationPath(path)} title={configurationPath(path)}>{configurationPathLabel(path, i18n.locale)}</span>)}</div>
      {group.dependsOn.length ? <p className="text-xs text-muted-foreground break-all">{i18n.t('依赖：{0}', [group.dependsOn.map(id => configurationGroupTitle(id, i18n.locale)).join(i18n.t('、'))])}</p> : null}
    </li>)}</ul> : null}
    {revision ? <details className="console-live-status-details text-xs text-muted-foreground">
      <summary className="cursor-pointer">{i18n.t('详情')}</summary>
      <div className="mt-1.5 space-y-1 break-all">
        <p title={revision}>{i18n.t('文件版本：{0}', [short(revision)])}</p>
        {state.application ? <>
          {!current ? <p title={state.application.sourceRevision}>{i18n.t('证据文件版本：{0}', [short(state.application.sourceRevision)])}</p> : null}
          <p>{i18n.t('运行代：{0}', [state.application.generation])} · {i18n.t('应用序号：{0}', [state.application.applicationRevision])}</p>
        </> : null}
        {state.groups.map(group => <p key={group.id}>
          <code>{group.id}</code>{' '}{group.paths.map(path => <code className="mr-2" key={configurationPath(path)}>{configurationPath(path)}</code>)}
          {group.reasonCode ? <span>{i18n.t('原因代码：{0}', [/^[a-z][a-z0-9:,_-]*$/.test(group.reasonCode) ? group.reasonCode : i18n.t('Host 未提供可显示的原因代码')])}</span> : null}
        </p>)}
      </div>
    </details> : null}
  </section>
}
