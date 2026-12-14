import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bot, Cable, CheckCircle2, Circle, Flag, MinusCircle } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Button, Card, CardContent, CardHeader, CardTitle, PageHeader, PageShell } from '@zhin.js/console-ui'
import { StatusState } from '../../components/StatusState'
import { useConsoleSession } from '../../hooks/use-console-session'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { currentOnboarding } from '../../utils/console-session.mjs'
import { nextOnboardingStep, onboardingComplete, type OnboardingFlowStep } from '../../utils/console-auth-model.mjs'
import { markOnboarding } from '../../utils/onboarding-store'
import { CONSOLE_PATHS as P } from '../../console-routes.mjs'
import type { OnboardingStepStatus } from '../../contracts/console-auth'
import { AdapterInstallSection } from './adapter-install'
import './onboarding.css'
import '../admin-pages.css'

/**
 * Onboarding after the owner exists (zhinjs/zhin ADR 0053 §2 steps 3–5): adapters, optional AI, finish.
 * Each step links to the pages that do the work; any step can be skipped and revisited.
 */
export default function OnboardingPage() {
  const i18n = useI18n()
  const navigate = useNavigate()
  const session = useConsoleSession()
  const access = useConsoleAccess()
  const state = currentOnboarding(session)
  const [active, setActive] = useState<OnboardingFlowStep>(() => nextOnboardingStep(state))
  const [saving, setSaving] = useState(false)
  const [adapterReady, setAdapterReady] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [savedTo, setSavedTo] = useState<'host' | 'local' | null>(null)

  const canInstall = hasConsolePermission('plugin.manage', access)
  const statusOf = (step: OnboardingFlowStep): OnboardingStepStatus | 'complete' =>
    step === 'finish' ? (onboardingComplete(state) ? 'complete' : 'pending') : state?.steps?.[step] ?? 'pending'

  const mark = async (step: OnboardingFlowStep, status: OnboardingStepStatus) => {
    setSaving(true)
    setSaveError(null)
    const result = await markOnboarding(step, status)
    setSaving(false)
    if ('error' in result) {
      setSaveError(result.error)
      return false
    }
    setSavedTo(result.saved)
    if (step === 'finish') {
      navigate(P.dashboard)
      return true
    }
    setActive(step === 'adapters' ? 'ai' : 'finish')
    return true
  }

  const steps: Array<{ id: OnboardingFlowStep; label: string; optional?: boolean; icon: typeof Bot }> = [
    { id: 'adapters', label: i18n.t('聊天平台'), icon: Cable },
    { id: 'ai', label: i18n.t('AI 助手'), optional: true, icon: Bot },
    { id: 'finish', label: i18n.t('完成'), icon: Flag },
  ]
  const statusLabel = (status: ReturnType<typeof statusOf>) =>
    status === 'done' || status === 'complete' ? i18n.t('已完成') : status === 'skipped' ? i18n.t('已跳过') : i18n.t('待处理')
  const StatusIcon = ({ status }: { status: ReturnType<typeof statusOf> }) =>
    status === 'done' || status === 'complete' ? <CheckCircle2 aria-hidden="true" /> : status === 'skipped' ? <MinusCircle aria-hidden="true" /> : <Circle aria-hidden="true" />

  return <PageShell>
    <PageHeader title={i18n.t('开始使用')} description={i18n.t('接入聊天平台并按需配置 AI，均可跳过稍后设置。')}
      actions={<Button variant="ghost" onClick={() => navigate(P.dashboard)}>{i18n.t('以后再说')}</Button>} />

    {!state && <p className="console-admin-note" role="note">{i18n.t('此 Host 没有记录引导进度。下面的步骤仍然可以按需完成。')}</p>}
    {!canInstall && <StatusState kind="forbidden" compact permissions={['plugin.manage']}
      description={i18n.t('当前身份没有安装插件的权限，只能查看这些步骤。请让所有者完成安装，或给你绑定有 plugin.manage 的角色。')} />}
    {saveError ? <StatusState compact error={saveError} title={i18n.t('引导进度没有保存')}
      description={i18n.t('这一步没有记下来，下次打开还会停在这里。检查权限（需要 plugin.manage）与网关连接后重试。')}
      onRetry={() => setSaveError(null)} /> : null}
    {savedTo ? <p className="console-admin-note" role="status">{savedTo === 'host'
      ? i18n.t('进度已保存到 Host，换设备登录也会从这里继续。')
      : i18n.t('此 Host 不记录引导进度，进度只保存在这个浏览器。')}</p> : null}

    <ol className="console-onboarding-steps" aria-label={i18n.t('引导步骤')}>
      {steps.map((step, index) => {
        const status = statusOf(step.id)
        return <li key={step.id}>
          <button type="button" className="console-onboarding-step" aria-current={active === step.id ? 'step' : undefined}
            data-status={status} onClick={() => setActive(step.id)}>
            <StatusIcon status={status} />
            <span className="console-onboarding-step-title">
              <span>{i18n.t('第 {0} 步', [index + 1])} · {step.label}</span>
              {step.optional ? <span className="console-onboarding-optional">{i18n.t('可选')}</span> : null}
            </span>
            <small>{statusLabel(status)}</small>
          </button>
        </li>
      })}
    </ol>

    {active === 'adapters' && <Card>
      <CardHeader><CardTitle className="text-base">{i18n.t('接入聊天平台')}</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>{i18n.t('在插件市场安装平台适配器，再添加账号上线。')}</p>
        <p className="text-muted-foreground">{i18n.t('仅在 Console 试聊可跳过此步。')}</p>
        {canInstall && <AdapterInstallSection onAdapterReady={() => setAdapterReady(true)} />}
        {adapterReady && <p role="status" className="text-sm">{i18n.t('适配器已启用。可以到「查看聊天账号」确认账号上线，或继续安装其他平台。')}</p>}
        <div className="console-onboarding-links">
          <Button asChild variant="secondary"><Link to={P.marketplace}>{i18n.t('打开插件市场')}</Link></Button>
          <Button asChild variant="secondary"><Link to={P.scope}>{i18n.t('查看聊天账号')}</Link></Button>
        </div>
        <StepActions saving={saving} onDone={() => void mark('adapters', 'done')} onSkip={() => void mark('adapters', 'skipped')} />
      </CardContent>
    </Card>}

    {active === 'ai' && <Card>
      <CardHeader><CardTitle className="text-base">{i18n.t('接入 AI 助手（可选）')}</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>
          {i18n.t('如果要让机器人用大模型对话：先在插件市场安装 @zhin.js/agent（或运行 ')}
          <code className="whitespace-nowrap font-mono">npx zhin setup --ai</code>
          {i18n.t('），再到「AI 中心」通过快速接入 30 秒完成默认聊天模型配置。')}
        </p>
        <p className="text-muted-foreground">{i18n.t('仅用命令、插件与定时任务无需 AI，以后随时可开启。')}</p>
        <div className="console-onboarding-links">
          <Button asChild variant="secondary"><Link to={P.marketplace}>{i18n.t('打开插件市场')}</Link></Button>
          <Button asChild variant="secondary"><Link to={P.ai}>{i18n.t('前往 AI 快速接入')}</Link></Button>
        </div>
        <StepActions saving={saving} onDone={() => void mark('ai', 'done')} onSkip={() => void mark('ai', 'skipped')} skipLabel={i18n.t('不接入 AI，只用聊天功能')} />
      </CardContent>
    </Card>}

    {active === 'finish' && <Card>
      <CardHeader><CardTitle className="text-base">{i18n.t('完成引导')}</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <ul className="console-onboarding-summary">
          {steps.filter(step => step.id !== 'finish').map(step => <li key={step.id}>
            <StatusIcon status={statusOf(step.id)} /><span>{step.label}</span><small>{statusLabel(statusOf(step.id))}</small>
          </li>)}
        </ul>
        <p className="text-muted-foreground">{finishHint(state?.steps?.ai, state?.steps?.adapters, i18n.t)}</p>
        <div className="console-onboarding-actions">
          <Button variant="primary" disabled={saving} onClick={() => void mark('finish', 'done')}>{i18n.t('完成，进入首页')}</Button>
        </div>
      </CardContent>
    </Card>}
  </PageShell>
}

/** What to do next after finishing, by what was skipped (IM-only setups finish without AI). */
function finishHint(ai: OnboardingStepStatus | undefined, adapters: OnboardingStepStatus | undefined, t: (message: string) => string): string {
  if (adapters !== 'done' && ai !== 'done') return t('暂未接入平台与 AI，可先用沙盒试聊，稍后在插件市场安装适配器。')
  if (adapters !== 'done') return t('暂未接入聊天平台，稍后在插件市场安装适配器并添加账号。')
  if (ai !== 'done') return t('当前仅启用基础聊天能力，需要 AI 时前往「AI 与模型」配置。')
  return t('AI 和聊天平台都已接入。到「账号与会话」确认账号在线。')
}

function StepActions({ saving, onDone, onSkip, skipLabel }: { saving: boolean; onDone: () => void; onSkip: () => void; skipLabel?: string }) {
  const i18n = useI18n()
  return <div className="console-onboarding-actions">
    <Button variant="ghost" disabled={saving} onClick={onSkip}>{skipLabel ?? i18n.t('跳过')}</Button>
    <Button variant="primary" disabled={saving} onClick={onDone}>{i18n.t('已完成，下一步')}</Button>
  </div>
}
