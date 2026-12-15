import { useI18n } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLogPanel } from '../components/log-panel/LogPanel'
import { Alert, AlertDescription, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, PageHeader, PageShell, SelectField } from '@zhin.js/console-ui'
import { ConversationTargetEditor, ConversationTargetSummary } from '../components/PluginConfigForm/ConversationTargetEditor'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { getInboxCacheScope, isInboxCacheScopeActive } from '../utils/inbox-cache'
import { apiFetch } from '../utils/auth'
import { hasConsolePermission } from '../utils/console-access.mjs'
import { CONSOLE_REST } from '../contracts/zhin-console'
import { createDiagnosticRequestGate } from './endpoint-detail/message-diagnostics.mjs'
import { readWelcomeUseCase, readWelcomeInstances, welcomeConfigUrl, welcomeDetailUrl, welcomeEvidenceKey, welcomeApplied, welcomeReady, welcomeReturnUrl, welcomeTargetKey, type WelcomeInstance } from './welcome-use-case-model.mjs'
import type { TaskUseCase } from './task-center-model.mjs'
import { useWelcomeInspection } from './useWelcomeInspection'

export default function WelcomeUseCasePage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!scope || !isInboxCacheScopeActive(scope) || !hasConsolePermission('feature.configure')) return <Alert><AlertDescription>{i18n.t("需要管理权限才能配置群欢迎。")}</AlertDescription></Alert>
  return <WelcomeUseCaseSession key={scope} scope={scope} />
}

export function WelcomeUseCaseSession({ scope }: { scope: string }) {
  const i18n = useI18n()
  // The manual confirmation lives only in this page's memory, so logs open in the bottom panel instead of navigating away.
  const logPanel = useLogPanel()
  const [params, setParams] = useSearchParams(), instanceKey = params.get('instance') ?? ''
  const [catalog, setCatalog] = useState<{ useCase: TaskUseCase; instances: WelcomeInstance[] } | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null), [loading, setLoading] = useState(false)
  const reads = useRef(createDiagnosticRequestGate(getInboxCacheScope))
  const [target, setTarget] = useState<unknown>({ kind: 'group' }), [observed, setObserved] = useState(false), [confirmError, setConfirmError] = useState<string | null>(null)
  const selected = catalog?.instances.find(item => item.instanceKey === instanceKey)
  const inspection = useWelcomeInspection(selected?.instanceKey ?? '', catalog?.useCase.packageName ?? '', target)
  const load = async () => {
    const read = reads.current.begin()
    if (!read.current() || !isInboxCacheScopeActive(scope)) return
    setLoading(true); setCatalog(null); setCatalogError(null)
    try {
      const [useCasesResponse, instancesResponse] = await Promise.all([apiFetch(CONSOLE_REST.TASK_USE_CASES, { signal: read.signal, cache: 'no-store' }), apiFetch('/api/plugins', { signal: read.signal, cache: 'no-store' })])
      if (!useCasesResponse.ok || !instancesResponse.ok) throw Error(i18n.t("无法读取插件目录，请检查连接和管理权限后重试。"))
      const useCase = readWelcomeUseCase(await useCasesResponse.json(), i18n.locale)
      const instances = readWelcomeInstances(await instancesResponse.json(), useCase.packageName, i18n.locale)
      if (read.current() && isInboxCacheScopeActive(scope)) setCatalog({ useCase, instances })
    } catch (cause) { if (read.current() && isInboxCacheScopeActive(scope)) setCatalogError(cause instanceof Error ? cause.message : i18n.t("目录读取失败")) }
    finally { if (read.current() && isInboxCacheScopeActive(scope)) setLoading(false) }
  }
  useEffect(() => { void load(); return () => reads.current.cancel() }, [scope])
  const binding = JSON.stringify([instanceKey, welcomeEvidenceKey(inspection.evidence), welcomeTargetKey(target)])
  useEffect(() => { setObserved(false); setConfirmError(null) }, [binding])
  const active = isInboxCacheScopeActive(scope), applied = welcomeApplied(inspection.evidence)
  const ready = active && selected && welcomeReady(inspection.evidence, target)
  return <PageShell className="mx-auto max-w-3xl">
    <PageHeader title={i18n.t("配置新成员欢迎")} description={i18n.t("选择欢迎插件、设置欢迎文案与生效群，再在测试群确认效果。")}
      actions={<Button asChild variant="secondary" size="sm"><Link to="/ops/schedules">{i18n.t("返回任务中心")}</Link></Button>} />
    {catalogError && <Alert variant="destructive"><AlertDescription>{catalogError}</AlertDescription></Alert>}
    <Card><CardHeader><CardTitle>{i18n.t("1 · 选择欢迎插件")}</CardTitle></CardHeader><CardContent className="space-y-3">
      <Button variant="secondary" disabled={loading || !active} onClick={() => void load()}>{loading ? i18n.t("读取中…") : i18n.t("刷新列表")}</Button>
      {catalog && <><p className="break-all text-sm">{i18n.t("对应插件包：")}<code>{catalog.useCase.packageName}</code></p>
        <label className="block text-sm">{i18n.t("群欢迎实例")}<SelectField aria-label={i18n.t("群欢迎实例")} className="mt-2 w-full min-w-0" value={selected ? instanceKey : ''} onValueChange={value => { setObserved(false); setTarget({ kind: 'group' }); setParams(value ? { instance: value } : {}) }} options={[{ value: '', label: i18n.t("请选择要配置的插件") }, ...catalog.instances.map(item => ({ value: item.instanceKey, label: <>{item.instanceKey} · {item.status === 'active' ? i18n.t("已启用") : i18n.t("未启用")}</> }))]} /></label>
        {!catalog.instances.length && <p className="text-sm">{i18n.t("还没有安装该欢迎插件，请先前往插件市场安装。")}</p>}
        {instanceKey && !selected && <p role="alert" className="text-sm text-destructive">{i18n.t("当前选择的插件不在列表中，请刷新后重新选择。")}</p>}
        <Button asChild variant="secondary"><Link to="/marketplace?useCase=group-welcome">{i18n.t("去插件市场安装或查看")}</Link></Button></>}
    </CardContent></Card>
    {selected && <><Card><CardHeader><CardTitle>{i18n.t("2 · 填写欢迎文案与生效群")}</CardTitle></CardHeader><CardContent className="space-y-3 text-sm"><p>{i18n.t("当前插件：")}<strong className="break-all">{selected.instanceKey}</strong>{i18n.t("。前往配置表单填写欢迎文案，并指定要生效的群聊。")}</p><p className="text-muted-foreground">{i18n.t("未限制群聊时对所有群生效；留空列表则暂停欢迎。")}</p><Button asChild><Link to={welcomeConfigUrl(selected.instanceKey)}>{i18n.t("打开配置表单")}</Link></Button></CardContent></Card>
      <Card><CardHeader><CardTitle>{i18n.t("3 · 确认配置已生效")}</CardTitle></CardHeader><CardContent className="space-y-3 text-sm"><p>{i18n.t("保存配置后，在插件详情页确认变更已生效，再回来刷新检查。")}</p><div className="flex flex-wrap gap-2"><Button asChild variant="secondary"><Link to={welcomeDetailUrl(selected.instanceKey)}>{i18n.t("查看插件详情")}</Link></Button><Button variant="secondary" disabled={inspection.loading || !active} onClick={() => void inspection.refresh()}>{i18n.t("重新检查状态")}</Button></div>
        {inspection.error && <Alert variant="destructive"><AlertDescription>{i18n.t("状态读取失败：")}{inspection.error}</AlertDescription></Alert>}
        {inspection.loading ? <p role="status">{i18n.t("正在检查生效状态…")}</p> : inspection.evidence ? <><p>{applied ? i18n.t("配置已生效，等待在群内实测。") : i18n.t("配置尚未生效，请前往插件详情页处理后重新检查。")}</p><p>{i18n.t("欢迎文案：")}{inspection.evidence.welcome.messagePresent === null ? i18n.t("使用环境变量，暂无法预览内容") : inspection.evidence.welcome.messagePresent ? i18n.t("已填写") : i18n.t("未填写（欢迎已关闭）")}{i18n.t(" · 生效范围：")}{inspection.evidence.welcome.mode === 'unknown' ? i18n.t("使用环境变量，暂无法展开群列表") : inspection.evidence.welcome.mode === 'all' ? i18n.t("全部群聊") : inspection.evidence.welcome.mode === 'none' ? i18n.t("空列表（暂不生效）") : i18n.t("仅 {0} 个指定群聊", [inspection.evidence.welcome.targets.length])}。</p>{inspection.evidence.welcome.targets.length > 0 && <details><summary className="cursor-pointer">{i18n.t("查看已配置的群聊范围")}</summary><div className="mt-2 space-y-2">{inspection.evidence.welcome.targets.map((item, index) => <ConversationTargetSummary key={index} value={item} />)}</div></details>}</> : null}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>{i18n.t("4 · 在测试群验证效果")}</CardTitle></CardHeader><CardContent className="space-y-4 text-sm"><p>{i18n.t("选一个测试群，让成员实际加入并确认收到欢迎消息。")}</p>
        <ConversationTargetEditor value={target} onChange={next => { setObserved(false); setConfirmError(null); setTarget(next) }} allowedKinds={['group']} disabled={!active} idPrefix="welcome-test" />
        {!ready && inspection.evidence && <p className="text-muted-foreground">{i18n.t("请先确保配置已生效、欢迎文案非空，且所选测试群在生效范围内。")}</p>}
        <label className="flex items-start gap-2"><Checkbox className="mt-1" checked={observed} onCheckedChange={checked => setObserved(checked === true)} disabled={!ready || !welcomeTargetKey(target)} /><span>{i18n.t("我已在测试群中确认新成员加入时收到欢迎消息。")}</span></label>
        <Button disabled={!active || !ready || !observed || !welcomeTargetKey(target) || inspection.loading} onClick={async () => { if (!observed || !isInboxCacheScopeActive(scope)) return; const confirmed = await inspection.confirmObserved(); if (isInboxCacheScopeActive(scope)) { setObserved(false); setConfirmError(confirmed ? null : i18n.t("配置或测试群已变化，请重新核对后再确认。")) } }}>{i18n.t("记录验证结果")}</Button>
        {confirmError && <p role="alert" className="text-destructive">{confirmError}</p>}
        {inspection.manualRecord && <Alert><AlertDescription>{i18n.t("已于 {0} 记录人工验证结果。配置或测试群变更后需重新验证。", [new Date(inspection.manualRecord.at).toLocaleString(i18n.locale)])}</AlertDescription></Alert>}
        <p className="text-xs text-muted-foreground">{i18n.t("验证记录仅保留在当前页面，刷新后会清空。")}</p>
        <div className="flex flex-wrap gap-3"><Link className="underline" to="/scope">{i18n.t("前往渠道管理")}</Link>{logPanel.available ? <button type="button" className="underline" onClick={() => logPanel.open({ q: selected.instanceKey })}>{i18n.t("查看相关日志")}</button> : <Link className="underline" to={`/logs?q=${encodeURIComponent(selected.instanceKey)}`}>{i18n.t("查看相关日志")}</Link>}<Link className="underline" to={welcomeReturnUrl()}>{i18n.t("重新选择")}</Link></div>
      </CardContent></Card></>}
  </PageShell>
}
