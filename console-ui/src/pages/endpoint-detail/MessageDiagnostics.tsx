import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Code, Copy, RefreshCw, Sparkles, Stethoscope } from 'lucide-react'
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@zhin.js/ui'
import { apiFetch } from '../../utils/auth'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { getInboxCacheScope, isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { CONSOLE_REST } from '../../contracts/zhin-console'
import { RenderingDiagnostics } from './RenderingDiagnostics'
import { diagnosticHelpLinks } from './diagnostic-help.mjs'
import type { ChatRow, DiagnosticConversation, SidebarSelection } from './types'
import { createDiagnosticRequestGate, diagnosticTarget, conversationDiagnosticTarget, diagnosticConversationKey, diagnosticQuery,
  readMessageDiagnostics, diagnosticLabel, diagnosticAdvice, DIAGNOSTIC_RETENTION, type MessageDiagnostic } from './message-diagnostics.mjs'

const DiagnosticScope = createContext<string | undefined>(undefined)
const DiagnosticAiTraceOpener = createContext<(() => void) | undefined>(undefined)
/** One connection subscription per conversation view, rather than per message row. */
export function MessageDiagnosticsProvider({ children, onOpenAiTrace }: { children: ReactNode; onOpenAiTrace?: () => void }) {
  const scope = useInboxCacheScope()
  return (
    <DiagnosticScope.Provider value={scope}>
      <DiagnosticAiTraceOpener.Provider value={onOpenAiTrace}>{children}</DiagnosticAiTraceOpener.Provider>
    </DiagnosticScope.Provider>
  )
}

function ConversationLabel({ conversation }: { conversation: DiagnosticConversation }) {
  const i18n = useI18n()
  return <span className="break-all">{conversation.kind === 'private' ? i18n.t("私聊") : conversation.kind === 'group' ? i18n.t("群聊") : i18n.t("频道")} · {conversation.id}
    {conversation.parent && i18n.t(" · 父容器 {0}", [conversation.parent.id])}{conversation.threadId && i18n.t(" · 话题 {0}", [conversation.threadId])}</span>
}

/** A user-initiated, read-only query. No message body or replay enters this request. */
export function MessageDiagnosticsAction({ message, endpoint, selection, open: controlledOpen, onOpenChange, onOpenAiTrace }: {
  message?: ChatRow; endpoint?: { id: string; adapter: string }; selection?: SidebarSelection | null
  /** Controlled: the dialog is opened from a menu, and no trigger button is drawn. */
  open?: boolean; onOpenChange?: (open: boolean) => void; onOpenAiTrace?: () => void
}) {
  const i18n = useI18n()
  const scope = useContext(DiagnosticScope)
  const contextOpenAiTrace = useContext(DiagnosticAiTraceOpener)
  const openAiTrace = onOpenAiTrace ?? contextOpenAiTrace
  const target = message ? diagnosticTarget(message, i18n.locale) : conversationDiagnosticTarget(endpoint, selection, i18n.locale)
  const reason = 'reason' in target ? target.reason : undefined
  const identity = JSON.stringify([scope, 'conversation' in target ? diagnosticConversationKey(target.conversation) : null, 'messageId' in target ? target.messageId : null, message?.id])
  const identityRef = useRef(identity); identityRef.current = identity
  const gate = useRef(createDiagnosticRequestGate(getInboxCacheScope))
  const controlled = controlledOpen !== undefined
  const [innerOpen, setInnerOpen] = useState(false)
  const open = controlled ? controlledOpen : innerOpen
  const setOpen = (value: boolean) => { if (controlled) onOpenChange?.(value); else setInnerOpen(value) }
  const [records, setRecords] = useState<MessageDiagnostic[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [owner, setOwner] = useState(identity)
  const denied = !hasConsolePermission('status.view')
  const title = message ? i18n.t("消息处理诊断") : i18n.t("本会话最近诊断")
  const lastIdentity = useRef(identity)
  useEffect(() => {
    if (lastIdentity.current === identity) return
    lastIdentity.current = identity
    gate.current.cancel(); setOpen(false); setRecords([]); setError(null); setLoading(false)
  }, [identity])
  useEffect(() => () => gate.current.cancel(), [])

  const close = () => { gate.current.cancel(); setOpen(false); setLoading(false); setRecords([]); setError(null) }
  const load = async () => {
    if ('reason' in target || denied ||!isInboxCacheScopeActive(scope)) return
    const requestedIdentity = identity
    const request = gate.current.begin()
    const current = () => request.current() && identityRef.current === requestedIdentity && isInboxCacheScopeActive(scope)
    setOwner(identity); setLoading(true); setError(null); setRecords([])
    try {
      const response = await apiFetch(`${CONSOLE_REST.MESSAGE_DIAGNOSTICS}?${diagnosticQuery(target, i18n.locale)}`, { signal: request.signal, cache: 'no-store' })
      if (!current()) return
      if (!response.ok) {
        const messages: Record<number, string> = { 404: i18n.t("当前 Host 尚不支持消息诊断，请更新 Host 后重试；这不表示消息没有问题。"),
          403: i18n.t("当前身份无权读取消息诊断，需要 status.view 权限。"), 401: i18n.t("登录已失效，请重新连接 Host。"),
          503: i18n.t("Host 的 IM 消息诊断尚未就绪，请确认运行时已启动后刷新。") }
        throw new Error(messages[response.status] ?? i18n.t("诊断读取失败（HTTP {0}），请检查 Host 状态后刷新。", [response.status]))
      }
      const result = readMessageDiagnostics(await response.json(), target, i18n.locale)
      if (current()) setRecords(result)
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : i18n.t("诊断读取失败，请检查连接后刷新。"))
    } finally { if (current()) setLoading(false) }
  }
  const visible = owner === identity && isInboxCacheScopeActive(scope)
  // Opened from a menu: read at once, as the trigger button does on click.
  useEffect(() => {
    if (controlled && controlledOpen && !reason) void load()
  }, [controlled, controlledOpen])
  return <>
    {controlled ? null : <button type="button" className={message ? undefined : 'im-header-icon-button h-8 px-2 text-xs inline-flex items-center gap-1 rounded-md hover:bg-accent'}
      disabled={denied || !isInboxCacheScopeActive(scope)} title={denied ? i18n.t("当前身份无权查看消息诊断") : !isInboxCacheScopeActive(scope) ? i18n.t("请先连接 Host") : reason ?? title}
      aria-label={message ? i18n.t("诊断这条入站消息") : title} onClick={() => { setOpen(true); if (!reason) void load() }}>
      <Stethoscope className="h-3.5 w-3.5" />{!message && <span className="im-header-label">{i18n.t("最近诊断")}</span>}
    </button>}
    <Dialog open={open} onOpenChange={value => { if (!value) close() }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{i18n.t("只读查看实际处理阶段，不发送或重放消息。")}{i18n.t(DIAGNOSTIC_RETENTION)}</DialogDescription></DialogHeader>
        {reason ? <p role="status" className="text-sm text-muted-foreground">{reason}{message ? i18n.t(" 可从会话的「更多」里查看“最近诊断”。") : null}</p>
          // Opened from a menu, the dialog says why nothing can be read instead of staying blank.
          : denied ? <p role="status" className="text-sm text-muted-foreground">{i18n.t("当前身份无权查看消息诊断")}</p>
          : !isInboxCacheScopeActive(scope) ? <p role="status" className="text-sm text-muted-foreground">{i18n.t("请先连接 Host")}</p>
          : <>
          <div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{message ? i18n.t("按原始完整会话与平台消息 ID 查询") : i18n.t("按当前完整会话查询最近 50 条记录")}</span>
            <Button variant="secondary" size="sm" disabled={loading || denied} onClick={() => void load()}><RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />{i18n.t("刷新")}</Button></div>
          {visible && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {visible && loading && <StatusState kind="loading" compact title={i18n.t("正在读取处理记录…")} />}
          {visible && !loading && !error && !records.length && <p role="status" className="text-sm text-muted-foreground">{i18n.t("没有找到该范围的近期记录。")}{i18n.t(DIAGNOSTIC_RETENTION)}</p>}
          {visible && records.map(record => <article key={record.id} className="rounded-lg border p-3 space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2 font-medium"><span>{record.status === 'completed' ? i18n.t("入站处理已结束") : diagnosticLabel(record.status, i18n.locale)}</span>
              {record.route && <span className="text-muted-foreground">· {diagnosticLabel(record.route, i18n.locale)}</span>}{record.dispatchStatus && <span className="text-muted-foreground">· {diagnosticLabel(record.dispatchStatus, i18n.locale)}</span>}</div>
            {record.command && <div className="break-all">{i18n.t("命中指令：")}{record.command}</div>}
            <p className="text-xs text-muted-foreground">{new Date(record.startedAt).toLocaleString(i18n.locale)} {i18n.t(" · 入站处理结束不等于业务、Agent 或平台投递已完成。")}</p>
            {record.truncated && <p className="text-xs text-warning">{i18n.t("步骤或投递超过保留上限，记录不完整，请结合日志排查。")}</p>}
            <ol className="space-y-1" aria-label={i18n.t("实际处理步骤")}>{record.steps.map((step, index) => <li key={index} className="flex flex-wrap gap-x-2"><span className="text-muted-foreground">{index + 1}.</span><span>{diagnosticLabel(step.stage, i18n.locale)}</span><span>{diagnosticLabel(step.status, i18n.locale)}</span><span className="text-xs text-muted-foreground">+{Math.max(0, step.at - record.startedAt)} ms</span></li>)}</ol>
            <div className="space-y-2" aria-label={i18n.t("实际投递记录")}>{record.deliveries.map((delivery, index) => <div key={index} className="rounded-md bg-muted/50 p-2 text-xs space-y-1">
              <div className="font-medium">{i18n.t("投递 ")}{index + 1}：{delivery.deliveryUnknown ? i18n.t("结果不确定") : diagnosticLabel(delivery.status, i18n.locale)}</div>
              <div>{i18n.t("实际目标：")}<ConversationLabel conversation={delivery.conversation} /></div>
              {delivery.status === 'sent' && <p>{i18n.t("仅表示平台已受理，不保证客户端显示或接收者已读。")}</p>}
              <RenderingDiagnostics rendering={delivery.rendering} projection />
              {delivery.failureCode && <details><summary className="cursor-pointer text-muted-foreground">{i18n.t("错误代码")}</summary><code className="break-all">{delivery.failureCode}</code></details>}
              <details><summary className="cursor-pointer text-muted-foreground">{i18n.t("实际目标身份")}</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(delivery.conversation, null, 2)}</pre></details>
            </div>)}</div>
            {diagnosticAdvice(record, i18n.locale).map(advice => <p key={advice} className="text-xs leading-relaxed text-muted-foreground">{advice}</p>)}
            {record.route === 'agent' && openAiTrace ? (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    close()
                    openAiTrace()
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                  {i18n.t("查看 AI 执行记录与判定")}
                </Button>
              </div>
            ) : null}
            <nav aria-label={i18n.t("对应问题的处理方法")} className="space-y-1 border-t pt-2 text-xs">
              <p className="font-medium">{i18n.t("查看处理方法")}</p>
              {diagnosticHelpLinks(record, i18n.locale).map(link => <a key={link.id} href={link.href} target="_blank" rel="noopener noreferrer" className="block underline underline-offset-2">{link.label}</a>)}
            </nav>
            <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{i18n.t("记录身份与版本")}</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify({ id: record.id, generation: record.generation, messageId: record.messageId, conversation: record.conversation }, null, 2)}</pre></details>
          </article>)}
        </>}
      </DialogContent>
    </Dialog>
  </>
}

/** Developer-mode inspector for raw message segments and canonical message identifiers. */
export function RawMessageDataAction({ message, open: controlledOpen, onOpenChange }: { message: ChatRow; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const i18n = useI18n()
  const controlled = controlledOpen !== undefined
  const [innerOpen, setInnerOpen] = useState(false)
  const open = controlled ? controlledOpen : innerOpen
  const setOpen = (value: boolean) => { if (controlled) onOpenChange?.(value); else setInnerOpen(value) }
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current != null && typeof window !== 'undefined') window.clearTimeout(timerRef.current)
    }
  }, [])

  const rawPayload = {
    id: message.id,
    ...(message.messageId ? { messageId: message.messageId } : {}),
    ...(message.platformMessageId ? { platformMessageId: message.platformMessageId } : {}),
    direction: message.directionUnknown ? 'unknown' : message.outgoing ? 'outbound' : 'inbound',
    timestamp: message.timestamp,
    ...(message.conversation ? { conversation: message.conversation } : {}),
    ...(message.rendering ? { rendering: message.rendering } : {}),
    ...(message.renderingError ? { renderingError: message.renderingError } : {}),
    content: message.content,
  }
  const formattedJson = JSON.stringify(rawPayload, null, 2)

  const copyJson = async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
      await navigator.clipboard.writeText(formattedJson)
      setCopied(true)
      if (typeof window !== 'undefined') {
        if (timerRef.current != null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(false), 1500)
      }
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  }

  return <>
    {controlled ? null : <button
      type="button"
      title={i18n.t("原始数据")}
      aria-label={i18n.t("原始数据")}
      onClick={() => setOpen(true)}
    >
      <Code className="size-4" aria-hidden />
    </button>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{i18n.t("原始数据")}</DialogTitle>
          <DialogDescription>{i18n.t("查看该消息的标识符与原始 Segment JSON。")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          <div className="rounded-[var(--console-radius-3,12px)] bg-muted/45 p-3 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-muted-foreground">{i18n.t("消息 ID：")}</span>
              <code className="font-mono break-all text-foreground">{message.messageId || message.platformMessageId || '—'}</code>
            </div>
            {message.platformMessageId && message.platformMessageId !== message.messageId ? (
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-muted-foreground">{i18n.t("平台消息 ID：")}</span>
                <code className="font-mono break-all text-foreground">{message.platformMessageId}</code>
              </div>
            ) : null}
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-muted-foreground">{i18n.t("记录 ID：")}</span>
              <code className="font-mono break-all text-foreground">{message.id}</code>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{i18n.t("原始 Segment JSON")}</span>
            <Button variant="secondary" size="sm" onClick={() => void copyJson()}>
              {copied ? <Check className="h-3.5 w-3.5 mr-1" aria-hidden /> : <Copy className="h-3.5 w-3.5 mr-1" aria-hidden />}
              {copied ? i18n.t("已复制") : i18n.t("复制 JSON")}
            </Button>
          </div>
          <pre className="rounded-[var(--console-radius-3,12px)] bg-muted/50 p-3 font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap break-all">
            {formattedJson}
          </pre>
        </div>
      </DialogContent>
    </Dialog>
  </>
}
