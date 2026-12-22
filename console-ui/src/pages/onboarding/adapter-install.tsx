import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Button, ConfirmDialog, Input } from '@zhin.js/console-ui'
import { useToast } from '../../components/toast'
import type { GatewayPluginConfigurationNeed } from '../../contracts/gateway'
import { GATEWAY_RPC, gatewayErrorKind, parsePackageSpecs, transactionSummary } from '../ops/gateway-model.mjs'
import { GatewayLoadError, TransactionProgress } from '../ops/ops-components'
import { ConfigurationNeedsPanel } from '../ops/plugin-declare'
import { useGatewayTransaction } from '../ops/use-gateway'
import { SANDBOX_PACKAGE } from './onboarding-model.mjs'

/**
 * Installs channel adapter packages through the gateway and prompts for first-account
 * configuration (`gateway.plugins.declare`) when `needsConfiguration` is returned.
 */
export function AdapterInstallSection({
  selectedPackage,
  onAdapterReady,
}: {
  selectedPackage?: string
  /** The packages (or the plugin just configured) that are now enabled. */
  onAdapterReady?: (packages: readonly string[]) => void
}) {
  const i18n = useI18n()
  const toast = useToast()
  const transaction = useGatewayTransaction()
  const [specText, setSpecText] = useState(selectedPackage ?? '')
  const [touched, setTouched] = useState(false)
  const [confirming, setConfirming] = useState<readonly string[] | null>(null)
  const [needs, setNeeds] = useState<readonly GatewayPluginConfigurationNeed[]>([])
  const [declaring, setDeclaring] = useState(false)
  const [unsupported, setUnsupported] = useState<string | null>(null)
  const parsed = parsePackageSpecs(specText, i18n.t)
  const busy = transaction.running || declaring

  useEffect(() => {
    if (selectedPackage) {
      setSpecText(selectedPackage)
      setTouched(false)
    }
  }, [selectedPackage])

  const install = async (packages: readonly string[]) => {
    setNeeds([])
    const { result, error } = await transaction.run(GATEWAY_RPC.PACKAGES_INSTALL, { packages, enable: true })
    if (error && gatewayErrorKind(error) === 'unsupported') {
      setUnsupported(error instanceof Error ? error.message : String(error))
      transaction.reset()
      return
    }
    if (!result) return
    if (result.status === 'succeeded') { setSpecText(''); setTouched(false) }
    if (result.needsConfiguration?.length) setNeeds(result.needsConfiguration)
    else if (result.status === 'succeeded') {
      toast.success(transactionSummary(result, i18n.t).title)
      onAdapterReady?.(packages)
    }
  }

  if (unsupported) return <GatewayLoadError error={unsupported} kind="unsupported" onRetry={() => setUnsupported(null)} />

  return (
    <div className="space-y-3">
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault()
        setTouched(true)
        if (!parsed.problem) setConfirming(parsed.specs)
      }}>
        <label htmlFor="onboarding-adapter-specs" className="block text-sm font-medium">{i18n.t("安装渠道插件")}</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input id="onboarding-adapter-specs" value={specText} disabled={busy} autoComplete="off" spellCheck={false}
            placeholder="@zhin.js/adapter-qq" aria-invalid={touched && parsed.problem ? true : undefined}
            onChange={event => setSpecText(event.target.value)} />
          <Button type="submit" size="sm" disabled={busy}><Download aria-hidden="true" />{i18n.t("立即安装")}</Button>
        </div>
        {touched && parsed.problem ? <p className="text-xs text-destructive" role="alert">{parsed.problem}</p> : (
          <p className="text-xs text-muted-foreground">{i18n.t("点选上方常用渠道自动填入，也可手动输入包名；安装后按提示填账号即可。")}</p>
        )}
      </form>
      {transaction.running || transaction.progress.id || transaction.error
        ? <TransactionProgress progress={transaction.progress} running={transaction.running} error={transaction.error} /> : null}
      <ConfigurationNeedsPanel needs={needs} disabled={transaction.running} onBusyChange={setDeclaring}
        onDeclared={need => {
          setNeeds(previous => previous.filter(item => item.instanceKey !== need.instanceKey))
          onAdapterReady?.([need.name])
        }} />
      {confirming ? (
        <ConfirmDialog open onOpenChange={open => { if (!open) setConfirming(null) }}
          title={i18n.t("安装 {0}？", [confirming.join(', ')])}
          description={i18n.t("将自动备份配置、安装依赖并重启机器人，安装失败会自动恢复。")}
          confirmLabel={i18n.t("确认安装")}
          onConfirm={() => { const packages = confirming; setConfirming(null); void install(packages) }} />
      ) : null}
    </div>
  )
}

/** Installs the Sandbox adapter in one step, for projects whose try-it chat has no page to open. */
export function SandboxInstall({ onReady, onBusyChange }: { onReady: () => void; onBusyChange: (busy: boolean) => void }) {
  const i18n = useI18n()
  // A failed install restarts the old instance, which asks the page to reload: keep the reason on screen.
  const transaction = useGatewayTransaction({ keepPageUntilReset: true })
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const [confirming, setConfirming] = useState(false)

  const install = async () => {
    onBusyChange(true)
    const { result } = await transaction.run(GATEWAY_RPC.PACKAGES_INSTALL, { packages: [SANDBOX_PACKAGE], enable: true })
    let ready = result?.status === 'succeeded'
    if (ready) {
      // Installing only declares the plugin; one the project had disabled stays off without this.
      const enabled = await transaction.run(GATEWAY_RPC.PLUGINS_ENABLE, { plugin: SANDBOX_PACKAGE })
      ready = enabled.result?.status === 'succeeded' || gatewayErrorKind(enabled.error) === 'unsupported'
    }
    // The user may have moved to another page meanwhile: do not pull them away from it.
    if (!mounted.current) return
    if (ready) onReady()
    else onBusyChange(false)
  }

  return (
    <div className="mt-2 space-y-3">
      <Button type="button" variant="primary" size="sm" disabled={transaction.running} onClick={() => setConfirming(true)}>
        <Download aria-hidden="true" />{i18n.t("安装沙盒")}
      </Button>
      {transaction.running || transaction.progress.id || transaction.error
        ? <TransactionProgress progress={transaction.progress} running={transaction.running} error={transaction.error} /> : null}
      {confirming ? (
        <ConfirmDialog open onOpenChange={open => { if (!open) setConfirming(false) }}
          title={i18n.t("安装 {0}？", [SANDBOX_PACKAGE])}
          description={i18n.t("将自动备份配置、安装依赖并重启机器人，安装失败会自动恢复。")}
          confirmLabel={i18n.t("确认安装")}
          onConfirm={() => { setConfirming(false); void install() }} />
      ) : null}
    </div>
  )
}
