import { useCallback, useEffect, useRef, useState } from 'react'
import { createAheadRead, takeConsoleAhead } from '../../bootstrap/ahead'
import { useInstanceRecovery } from '../../hooks/use-instance-recovery'
import { ExternalLink, FileText, KeyRound, QrCode } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, Input } from '@zhin.js/ui'
import { ActionReceipt, useActionReceipt } from '../../components/ActionReceipt'
import { receiptBlocksActions } from '../../components/action-receipt-model.mjs'
import { ENDPOINT_RPC } from '../../contracts/zhin-console'
import { startVisiblePolling } from '../../hooks/visible-polling.mjs'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { requestConsole } from '../../utils/console-rpc'
import { readEndpointList } from '../endpoint-list-model.mjs'
import { useLogPanel } from '../../components/log-panel/LogPanel'
import { LOGIN_RPC, loginStepBadge } from './login-flow-model.mjs'

export interface ScopeEndpoint {
  name: string
  adapter: string
  connected: boolean
  status: 'online' | 'offline'
  nickname?: string
  avatarUrl?: string
  connectedAt?: number
  pendingLogin?: boolean
  transportState?: string
  /** Readable `transportState` (#1250); absent from older Hosts. */
  transportLabel?: string
  pendingRequestCount?: number
  pendingNoticeCount?: number
  messageStats?: { sent: number; received: number }
  contacts?: { friends?: number; groups?: number; channels?: number; members?: number }
  /** ADR 0058: step of the unfinished login flow (1-based), on newer Hosts. */
  loginStep?: { index: number; total: number; title: string }
  /** ADR 0058: the Adapter's login declaration (absent = no Console login actions). */
  login?: { mode: 'interactive' | 'credential' | 'external'; challenges?: string[]; relogin?: boolean; refreshQr?: boolean }
  /** ADR 0058 P5: the platform refused the configured token (newer Hosts). */
  loginFailure?: { code: 'credential_invalid'; next: 'relogin' }
  /** Classified reason of the last failed start (#1250). */
  lastError?: { category: string; message: string; at: number }
  /** Last failed start (code + timestamp) while offline. */
  startFailure?: { code: string; at: number }
  /** Stable capability ids advertised by `endpoint.list` / `endpoint.info`. */
  managementCapabilities?: readonly string[]
}

export interface LoginTask {
  id: string
  adapter: string
  endpointKey: string
  endpointIdentity?: { incarnationId: string; canonicalId: string; instanceId: string; epoch: number }
  type: string
  payload?: { image?: string; url?: string; message?: string; phone?: string; [key: string]: unknown }
  message?: string
  createdAt?: number
  expiresAt?: number
}

export interface EndpointsAndLogin {
  endpoints: ScopeEndpoint[]
  tasks: LoginTask[]
  loaded: boolean
  loading: boolean
  error: unknown
  refresh: () => void
}

type EndpointsRead = Omit<EndpointsAndLogin, 'refresh'>

async function readEndpointsAndLogin(canOperate: boolean, locale: 'zh-CN' | 'en'): Promise<EndpointsRead> {
  const [list, login] = await Promise.all([
    // A failure is asked again, so it is reported with its details.
    takeConsoleAhead<unknown>(ENDPOINT_RPC.LIST)?.catch(() => requestConsole<unknown>({ type: ENDPOINT_RPC.LIST }))
      ?? requestConsole<unknown>({ type: ENDPOINT_RPC.LIST }),
    canOperate ? (takeConsoleAhead<{ tasks?: LoginTask[] }>(LOGIN_RPC.LIST) ?? requestConsole<{ tasks?: LoginTask[] }>({ type: LOGIN_RPC.LIST })).catch(() => ({ tasks: [] as LoginTask[] })) : Promise.resolve({ tasks: [] as LoginTask[] }),
  ])
  return { endpoints: readEndpointList(list, locale) as ScopeEndpoint[], tasks: Array.isArray(login?.tasks) ? login.tasks : [], loaded: true, loading: false, error: null }
}

const endpointsAhead = createAheadRead<EndpointsRead>()
const endpointsKey = (canOperate: boolean, locale: string) => `${locale} ${canOperate ? 'operate' : 'view'}`

/** Starts the first read of `useEndpointsAndLogin` before the page using it is rendered. */
export function startEndpointsAndLogin(locale: 'zh-CN' | 'en'): Promise<unknown> {
  const canOperate = hasConsolePermission('endpoint.operate')
  return endpointsAhead.start(endpointsKey(canOperate, locale), () => readEndpointsAndLogin(canOperate, locale))
}

/**
 * `endpoint.list` plus LoginAssist's `login.list` (only for identities that may operate accounts),
 * re-read every 8 s while the page is visible.
 */
export function useEndpointsAndLogin(enabled = true): EndpointsAndLogin {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const canOperate = hasConsolePermission('endpoint.operate', access)
  const [firstRead] = useState(() => enabled ? endpointsAhead.take(endpointsKey(canOperate, i18n.locale)) : null)
  const firstReadRef = useRef(firstRead)
  const [state, setState] = useState<EndpointsRead>(firstRead?.value ?? { endpoints: [], tasks: [], loaded: false, loading: true, error: null })
  const sequence = useRef(0)
  const load = useCallback((started?: Promise<EndpointsRead>) => {
    const ticket = ++sequence.current
    setState(previous => ({ ...previous, loading: true }))
    ;(started ?? readEndpointsAndLogin(canOperate, i18n.locale)).then((read) => {
      if (ticket !== sequence.current) return
      setState(read)
    }, (error: unknown) => {
      if (ticket !== sequence.current) return
      setState(previous => ({ ...previous, loading: false, error }))
    })
  }, [canOperate, i18n.locale])
  useEffect(() => {
    if (!enabled) return
    const started = firstReadRef.current
    firstReadRef.current = null
    if (!started?.value) load(started?.result)
    const stop = startVisiblePolling(() => load(), 8000)
    return () => { stop(); sequence.current += 1 }
  }, [load, enabled])
  useInstanceRecovery(() => { if (enabled) load() })
  const refresh = useCallback(() => load(), [load])
  return { ...state, refresh }
}

/**
 * Smart extraction of a slider ticket or code: accepts the JSON response from the browser's Network
 * panel (`ticket` field) or a callback URL with `ticket=` / `cap_cd=`.
 */
export function extractVerificationValue(raw: string): { value: string; extractedFrom?: 'json' | 'url' } {
  const trimmed = raw.trim()
  if (!trimmed) return { value: '' }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      const data = parsed.data as Record<string, unknown> | undefined
      const ticket = typeof parsed.ticket === 'string' ? parsed.ticket : typeof data?.ticket === 'string' ? data.ticket : undefined
      if (ticket?.trim()) return { value: ticket.trim(), extractedFrom: 'json' }
    } catch {
      // not JSON: fall through
    }
  }
  if (/^https?:\/\//i.test(trimmed) || /[?&](?:ticket|cap_cd)=/i.test(trimmed)) {
    try {
      const url = trimmed.startsWith('http') ? new URL(trimmed) : new URL(trimmed, 'http://localhost')
      const ticket = url.searchParams.get('ticket') ?? url.searchParams.get('cap_cd')
      if (ticket?.trim()) return { value: ticket.trim(), extractedFrom: 'url' }
    } catch {
      const match = trimmed.match(/[?&](?:ticket|cap_cd)=([^&#\s]+)/i)
      if (match?.[1]) {
        try { return { value: decodeURIComponent(match[1]), extractedFrom: 'url' } } catch { return { value: match[1], extractedFrom: 'url' } }
      }
    }
  }
  return { value: trimmed }
}

const isImageSource = (value: string) => /^data:image\//i.test(value) || /^https?:\/\/[^\s]+\.(?:png|jpe?g|gif|webp|svg)(?:\?[^\s]*)?$/i.test(value)
const isSafeHttpUrl = (value: string) => /^https?:\/\//i.test(value.trim())
const needsInput = (type: string) => type === 'slider' || type === 'sms' || type === 'device' || type === 'other'

export function useLoginTaskTypeLabel() {
  const i18n = useI18n()
  return (type: string): string => {
    switch (type) {
      case 'qrcode': return i18n.t('二维码扫码')
      case 'slider': return i18n.t('滑块验证')
      case 'sms': return i18n.t('短信验证码')
      case 'device': return i18n.t('设备锁确认')
      case 'auth': return i18n.t('登录确认')
      default: return i18n.t('安全验证')
    }
  }
}

/**
 * One open login task of an account (二维码 / 滑块 / 短信 / 设备锁): its prompt, and submitting or
 * cancelling it through an ActionReceipt. An unknown outcome is checked by re-reading `login.list`.
 */
interface PendingLoginAction { readonly kind: 'submit' | 'cancel'; readonly value: string }

export function LoginTaskCard({ task, onSettled, readOnly }: { task: LoginTask; onSettled: () => void; readOnly: boolean }) {
  const i18n = useI18n()
  const typeLabel = useLoginTaskTypeLabel()
  // 登录卡片上的「查看日志」在底部日志面板里打开这个账号的日志，不离开正在扫码 / 输入验证码的页面。
  const logPanel = useLogPanel()
  const [input, setInput] = useState('')
  // What is sent rides on the plan; the receipt outlives the tab (action-receipt-store), so an
  // unknown submission stays 结果未知 after switching tabs and back.
  const receipt = useActionReceipt({
    persistKey: `login:${task.id}`,
    submit: async plan => {
      const { kind, value } = (plan.payload ?? {}) as Partial<PendingLoginAction>
      if (kind !== 'submit' && kind !== 'cancel') throw new Error('No action')
      const identity = task.endpointIdentity ? { endpointIdentity: task.endpointIdentity } : {}
      if (kind === 'cancel') await requestConsole({ type: LOGIN_RPC.CANCEL, taskId: task.id, reason: 'console_cancelled', ...identity })
      else await requestConsole({ type: LOGIN_RPC.SUBMIT, taskId: task.id, value, ...identity })
      return { status: 'saved', message: kind === 'cancel' ? i18n.t('已取消这次登录验证。') : i18n.t('已提交，请稍候查看连接状态。') }
    },
    // The task disappears from login.list once the Host accepted the answer (or the cancellation).
    verify: async () => {
      const reply = await requestConsole<{ tasks?: LoginTask[] }>({ type: LOGIN_RPC.LIST })
      return { applied: !(reply?.tasks ?? []).some(item => item.id === task.id) }
    },
    onSettled: () => { setInput(''); onSettled() },
  })
  const image = typeof task.payload?.image === 'string' ? task.payload.image : undefined
  const rawUrl = typeof task.payload?.url === 'string' ? task.payload.url.trim() : undefined
  const url = rawUrl && isSafeHttpUrl(rawUrl) ? rawUrl : undefined
  const prompt = typeof task.payload?.message === 'string' ? task.payload.message : typeof task.message === 'string' ? task.message : undefined
  const phone = typeof task.payload?.phone === 'string' ? task.payload.phone : undefined
  const asksInput = needsInput(task.type)
  const extracted = asksInput ? extractVerificationValue(input) : { value: 'ok' }
  // A settled submission keeps the card busy too: the task is answered (it leaves login.list).
  const busy = receiptBlocksActions(receipt.state) || receipt.state.phase === 'succeeded' || receipt.state.phase === 'partial'
  const prepare = (kind: 'submit' | 'cancel') => {
    const value = asksInput ? extracted.value : 'ok'
    const payload: PendingLoginAction = { kind, value }
    receipt.prepare(kind === 'cancel'
      ? { title: i18n.t('取消 {0} 的登录验证', [task.endpointKey]), danger: false, confirmLabel: i18n.t('取消验证'), payload }
      : { title: i18n.t('提交 {0} 的{1}', [task.endpointKey, typeLabel(task.type)]), ...(asksInput ? { changes: [i18n.t('验证值：{0}', [value.length > 28 ? `${value.slice(0, 28)}…` : value])] } : {}), confirmLabel: i18n.t('提交验证'), payload })
  }
  return (
    <div className="console-login-card">
      <div className="console-login-card-head">
        <QrCode aria-hidden="true" />
        <span className="font-medium">{typeLabel(task.type)}</span>
        {task.expiresAt ? <span className="text-xs text-muted-foreground">{i18n.t('{0} 前有效', [new Date(task.expiresAt).toLocaleTimeString(i18n.locale)])}</span> : null}
        {logPanel.available ? (
          <Button size="sm" variant="ghost" className="console-login-card-logs"
            aria-label={i18n.t('查看 {0} 的日志', [task.endpointKey])}
            onClick={() => logPanel.open({ adapter: task.adapter, endpoint: task.endpointKey })}>
            <FileText aria-hidden="true" />{i18n.t('查看日志')}
          </Button>
        ) : null}
      </div>
      <div className="console-login-card-body">
        {image && isImageSource(image) ? <img src={image} alt={`${typeLabel(task.type)} (${task.endpointKey})`} className="console-login-card-qr" /> : null}
        <div className="console-login-card-controls">
          {prompt ? <p className="text-sm">{prompt}</p> : null}
          {phone ? <p className="text-xs text-muted-foreground">{i18n.t('验证手机号：{0}', [phone])}</p> : null}
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="console-login-card-link">
              <ExternalLink aria-hidden="true" />{task.type === 'slider' ? i18n.t('打开滑块验证页面') : i18n.t('打开验证链接')}
            </a>
          ) : null}
          {asksInput && !readOnly ? (
            <div className="space-y-2">
              <Input value={input} disabled={busy} onChange={event => setInput(event.target.value)}
                placeholder={i18n.t('输入验证码，或直接粘贴含 ticket 的 JSON / 回调链接…')} aria-label={i18n.t('输入验证码，或直接粘贴含 ticket 的 JSON / 回调链接…')} />
              {extracted.extractedFrom ? (
                <p className="flex items-center gap-1 text-xs text-muted-foreground"><KeyRound className="h-3 w-3" aria-hidden="true" />
                  {i18n.t('已自动提取 Ticket：{0}', [extracted.value.length > 28 ? `${extracted.value.slice(0, 28)}…` : extracted.value])}</p>
              ) : null}
            </div>
          ) : null}
          {readOnly ? <p className="text-xs text-muted-foreground">{i18n.t('完成登录验证需要 endpoint.operate 权限。')}</p> : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || (asksInput && !extracted.value)} onClick={() => prepare('submit')}>
                {asksInput ? i18n.t('提交验证') : task.type === 'qrcode' ? i18n.t('已扫码，继续') : i18n.t('完成验证')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => prepare('cancel')}>{i18n.t('取消')}</Button>
            </div>
          )}
          <ActionReceipt controller={receipt} />
        </div>
      </div>
    </div>
  )
}

/**
 * Small badge for a waiting login (lists of accounts). With the account's `loginStep` (newer Hosts)
 * it reads 等待登录（第 x/y 步） and names the step in its tooltip.
 */
export function WaitingLoginBadge({ endpoint }: { endpoint?: { loginStep?: unknown } } = {}) {
  const i18n = useI18n()
  const step = loginStepBadge(endpoint)
  return (
    <Badge variant="warning" size="sm" className="whitespace-nowrap" title={step?.title ? i18n.t(step.title) : undefined}>
      <QrCode className="h-3 w-3" aria-hidden="true" />
      {step ? i18n.t('等待登录（第 {0}/{1} 步）', [String(step.index), String(step.total)]) : i18n.t('等待登录')}
    </Badge>
  )
}
