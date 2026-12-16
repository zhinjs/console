import { useI18n } from '../i18n'
import { Link } from 'react-router-dom'
import { KeyRound, RefreshCw, Settings } from 'lucide-react'
import { Badge, Button, Disclosure } from '@zhin.js/console-ui'
import { managementLabel, plainPluginStatus, type PluginManagementState } from './plugin-management-model.mjs'
import { CONSOLE_PATHS, featureGlobalHref } from '../console-routes.mjs'
import { useDeveloperMode } from '../hooks/useDeveloperMode'

export interface PluginManagementSummaryProps {
  readOnly?: boolean
  showNavigation?: boolean
  state?: PluginManagementState | null
  error?: string | null
  actionBusy?: boolean
  onApply?: () => void
  onDeclare?: () => void
}

export function PluginManagementSummary({
  state,
  error,
  readOnly = false,
  showNavigation = true,
  actionBusy = false,
  onApply,
  onDeclare,
}: PluginManagementSummaryProps) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()

  if (!state) {
    return (
      <p className="text-sm text-muted-foreground">
        {error ? i18n.t('状态未确认：{0}', [error]) : i18n.t('暂未获取到插件状态，请刷新重试。')}
      </p>
    )
  }

  const summary = plainPluginStatus(state, i18n.locale)
  const failures = [...state.issues, ...(state.validation?.errors.map(issue => `${issue.path} ${issue.message}`) ?? [])]
  const missingEnv = state.validation?.missingEnv ?? []
  const badgeVariant = summary.kind === 'healthy' ? 'outline' : summary.kind === 'attention' ? 'warning' : 'secondary'

  const renderFixAction = () => {
    if (summary.fix === 'env') {
      return (
        <Button variant="secondary" size="sm" asChild>
          <Link to={CONSOLE_PATHS.opsEnv}>
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            {i18n.t('前往配置环境变量')}
          </Link>
        </Button>
      )
    }
    if (summary.fix === 'declare' && onDeclare && !readOnly) {
      return (
        <Button variant="primary" size="sm" disabled={actionBusy} onClick={onDeclare}>
          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          {i18n.t('填写配置并启用')}
        </Button>
      )
    }
    if (summary.fix === 'apply' && onApply && !readOnly) {
      return (
        <Button variant="primary" size="sm" disabled={actionBusy} onClick={onApply}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {i18n.t('应用变更')}
        </Button>
      )
    }
    if (summary.fix === 'configure' && state.declared) {
      return (
        <Button variant="secondary" size="sm" asChild>
          <Link to={featureGlobalHref(state.instanceKey)}>
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            {readOnly ? i18n.t('查看配置') : i18n.t('前往配置')}
          </Link>
        </Button>
      )
    }
    return null
  }

  const fixAction = renderFixAction()

  return (
    <section aria-label={i18n.t('插件运行状态')} className="space-y-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-[var(--console-radius-3)] bg-[hsl(var(--console-sunken))] p-3.5">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={badgeVariant}>{summary.label}</Badge>
            {developerMode ? (
              <span className="text-xs text-muted-foreground">
                {managementLabel(state, i18n.locale)} · {i18n.t('当前代：')}{state.generation ?? i18n.t('未发布')}
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{summary.description}</p>
        </div>
        {fixAction ? <div className="shrink-0">{fixAction}</div> : null}
      </div>

      {missingEnv.length > 0 ? (
        <p className="text-xs text-warning">
          {i18n.t('缺少环境变量：')}{missingEnv.join('、')}
        </p>
      ) : null}

      {failures.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-xs text-destructive">
          {failures.map((issue, index) => <li key={index}>{issue}</li>)}
        </ul>
      ) : null}

      {state.declared && showNavigation ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" asChild>
            <Link to={`/plugins/${encodeURIComponent(state.instanceKey)}`}>{i18n.t('插件详情')}</Link>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to={featureGlobalHref(state.instanceKey)}>{readOnly ? i18n.t('查看配置') : i18n.t('配置此实例')}</Link>
          </Button>
        </div>
      ) : null}

      {developerMode ? (
        <Disclosure
          summary={i18n.t('开发者诊断')}
          description={i18n.t('运行代、就绪证据与校验详情')}
          defaultOpen
        >
          <div className="space-y-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={state.status === 'enabled' ? 'outline' : state.status === 'degraded' || state.status === 'missing-config' ? 'warning' : 'secondary'}>
                {managementLabel(state, i18n.locale)}
              </Badge>
              {state.disabled ? <Badge variant="secondary">{i18n.t('已设为停用')}</Badge> : null}
              <span>{i18n.t('当前代：')}{state.generation ?? i18n.t('未发布')}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <span>{i18n.t('依赖包：')}{state.installed ? i18n.t('已安装 {0}', [state.version ?? i18n.t('版本未知')]) : i18n.t('未安装')}</span>
              <span>{i18n.t('实例声明：')}{state.declared ? i18n.t('已保存') : i18n.t('未保存')}</span>
              <span>{i18n.t('当前代：')}{state.published ? i18n.t('包与配置一致') : i18n.t('尚未确认应用')}</span>
              <span>{i18n.t('依赖检查：')}{{ passed: i18n.t('通过'), failed: i18n.t('失败'), unchecked: i18n.t('尚未检查') }[state.dependencies]}</span>
              <span>{i18n.t('就绪证据：')}{{ ready: i18n.t('已就绪'), pending: i18n.t('等待就绪'), degraded: i18n.t('降级'), unknown: i18n.t('未知（未确认平台上线）') }[state.readiness]}</span>
              <span>{i18n.t('业务验证：')}{state.verification === 'available' ? i18n.t('可手动选择检查') : i18n.t('未提供检查')}</span>
            </div>
            {state.validation?.schemaAvailable === false ? (
              <p>{i18n.t('尚无可读取 schema，仅已检查环境引用；完整校验需 Runtime 预检。')}</p>
            ) : null}
            <p>{i18n.t('安装、应用与平台就绪不代表业务功能已经验证。')}</p>
          </div>
        </Disclosure>
      ) : null}
    </section>
  )
}
