import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { FileDown, ShieldOff } from 'lucide-react'
import { resolvePluginId } from '@zhin.js/client'
import { useI18n } from '../../i18n'
import { Alert, AlertDescription, AlertTitle, Badge, Button, useConfirm } from '@zhin.js/console-ui'
import { statusFromError } from '../../components/status-state-model.mjs'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { pluginRpc } from '../../utils/plugin-rpc'
import {
  ADAPTER_CONFIG_RPC, adapterConfigPermission, driftEntryActions, driftKindLabel, driftRows, importRequest, readConfigDrift,
  type ConfigActionPermission, type ConfigDrift, type ConfigDriftEntry,
} from './config-drift-model.mjs'

interface DriftContext {
  readonly adapter: string
  readonly pluginId: string | null
  readonly drift: ConfigDrift | null
  readonly busy: string | null
  readonly run: (entry: ConfigDriftEntry) => Promise<void>
}

const ConfigDriftContext = createContext<DriftContext | undefined>(undefined)

/**
 * Reads `endpoint-drift` for one adapter (zhinjs/zhin#1250) and offers 「导入到账号管理」 / 「写回配置文件」
 * to the account table and the drift list below it. A Host without the RPC, or a viewer who may not
 * read it, gets nothing: the table reads as before.
 */
export function ConfigDriftProvider({ adapter, onChanged, children }: { adapter: string; onChanged?: () => void; children?: ReactNode }) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const [pluginId, setPluginId] = useState<string | null>(null)
  const [drift, setDrift] = useState<ConfigDrift | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const { confirm, ConfirmDialog } = useConfirm()
  const ticket = useRef(0)
  const readable = pluginId ? adapterConfigPermission(pluginId, ADAPTER_CONFIG_RPC.DRIFT, undefined, access).allowed : false

  useEffect(() => {
    let active = true
    setPluginId(null)
    setDrift(null)
    void resolvePluginId({ adapter }).then(id => { if (active) setPluginId(id ?? null) }, () => { if (active) setPluginId(null) })
    return () => { active = false }
  }, [adapter])

  const load = useCallback(async () => {
    const current = ++ticket.current
    if (!pluginId || !readable) { setDrift(null); return }
    try {
      const value = readConfigDrift(await pluginRpc<unknown>(pluginId, ADAPTER_CONFIG_RPC.DRIFT))
      if (current === ticket.current) setDrift(value)
    } catch {
      // Older Hosts have no `endpoint-drift`; any failure leaves the table as it was.
      if (current === ticket.current) setDrift(null)
    }
  }, [pluginId, readable])
  useEffect(() => { void load(); return () => { ticket.current += 1 } }, [load])

  const run = useCallback(async (entry: ConfigDriftEntry) => {
    if (!pluginId || !drift || busy) return
    const ok = await confirm({
      title: i18n.t('从配置文件导入账号 {0}', [entry.id]),
      description: entry.kind === 'config_only'
        ? i18n.t('把 zhin.config.yml 里的账号 {0} 导入数据库，导入后会自动清理 zhin.config.yml 中的对应条目；不会自动启动。', [entry.id])
        : i18n.t('用 zhin.config.yml 里的配置覆盖数据库中的账号 {0}，导入后会自动清理 zhin.config.yml 中的对应条目。', [entry.id]),
      confirmLabel: i18n.t('导入'),
    })
    if (!ok) return
    setBusy(`import\u0000${entry.id}`)
    setNotice(null)
    try {
      await pluginRpc<unknown>(pluginId, ADAPTER_CONFIG_RPC.IMPORT, importRequest(drift, entry.id))
      setNotice({ kind: 'success', text: i18n.t('已从配置文件导入账号 {0}，尚未启动。', [entry.id]) })
    } catch (error) {
      setNotice({ kind: 'error', text: statusFromError(error).message || i18n.t('操作没有完成，请刷新后重试。') })
    } finally {
      setBusy(null)
      await load()
      onChanged?.()
    }
  }, [pluginId, drift, busy, confirm, i18n, load, onChanged])

  return (
    <ConfigDriftContext.Provider value={{ adapter, pluginId, drift, busy, run }}>
      {notice ? (
        <Alert variant={notice.kind === 'error' ? 'destructive' : 'success'} role={notice.kind === 'error' ? 'alert' : 'status'} className="console-account-notice">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1">{notice.text}</span>
            <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>{i18n.t('关闭')}</Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {children}
      {ConfirmDialog}
    </ConfigDriftContext.Provider>
  )
}

/** Import action button, or the no-permission state naming what is missing. */
function ImportActionButton({ entry, permission }: { entry: ConfigDriftEntry; permission: ConfigActionPermission }) {
  const i18n = useI18n()
  const context = useContext(ConfigDriftContext)
  const label = i18n.t('导入到账号管理')
  if (!permission.allowed) {
    return (
      <Badge variant="outline" size="sm" className="whitespace-nowrap" title={i18n.t('需要权限：{0}', [permission.missing.join(', ')])}>
        <ShieldOff aria-hidden="true" />{i18n.t('无权导入')}
      </Badge>
    )
  }
  const pending = context?.busy === `import\u0000${entry.id}`
  return (
    <Button variant="secondary" size="sm" disabled={Boolean(context?.busy)} aria-busy={pending || undefined}
      aria-label={`${label} · ${entry.id}`} onClick={() => { void context?.run(entry) }}>
      <FileDown />{label}
    </Button>
  )
}

/**
 * Action slot of an account that exists only in configuration (not running) in the adapter's
 * 聊天账号 table: 「导入到账号管理」 when the Host reports it as only in the file and can import it.
 * Empty on Hosts without `endpoint-drift`.
 */
export function ConfiguredAccountActions({ endpoint }: { adapter: string; endpoint: string }): ReactNode {
  const access = useConsoleAccess()
  const context = useContext(ConfigDriftContext)
  const entry = context?.drift?.entries.find(item => item.id === endpoint && item.kind === 'config_only')
  if (!context || !entry) return null
  const actions = driftEntryActions(context.drift, entry, context.pluginId, access)
  return actions.import ? <ImportActionButton entry={entry} permission={actions.import} /> : null
}

/**
 * ADR 0069: only shows when `zhin.config.yml` still contains entries whose config differs from
 * the database (`changed`). Persisted database accounts (`snapshot_only`) and unverified `${VAR}`
 * placeholders alone are not divergence and render nothing.
 */
export function ConfigDriftSection() {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const context = useContext(ConfigDriftContext)
  const rows = driftRows(context?.drift)
  if (!context?.drift || !rows.length) return null
  return (
    <Alert variant="warning" className="console-account-notice">
      <AlertTitle>{i18n.t('检测到 zhin.config.yml 中有与数据库不同的账号配置')}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{i18n.t('账号配置统一保存在数据库中，环境变量保存在 .env；点击「导入到账号管理」后会自动从 zhin.config.yml 清理已导入的条目。')}</p>
        <ul className="space-y-2">
          {rows.map(entry => {
            const actions = driftEntryActions(context.drift, entry, context.pluginId, access)
            return (
              <li key={entry.id} className="flex flex-wrap items-center gap-2">
                <code className="break-all">{entry.id}</code>
                <Badge variant="warning" size="sm">{driftKindLabel(entry.kind, i18n.locale, entry.origin)}</Badge>
                {entry.fields.length ? <span className="min-w-0 break-all text-xs" title={entry.fields.map(field => field.path).join(', ')}>
                  {i18n.t('不同的字段：{0}', [entry.fields.map(field => field.sensitive ? i18n.t('{0}（密钥）', [field.path]) : field.path).join(i18n.t('、'))])}
                </span> : null}
                <span className="flex-1" />
                {actions.import ? <ImportActionButton entry={entry} permission={actions.import} /> : null}
              </li>
            )
          })}
        </ul>
      </AlertDescription>
    </Alert>
  )
}
