import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, Copy, History, MoreHorizontal, Radio, Sparkles, SquareArrowOutUpRight, Stethoscope, UserMinus, Users } from 'lucide-react'
import {
  Button, cn, Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger,
} from '@zhin.js/ui'
import { useI18n } from '../../i18n'
import { StatusState } from '../../components/StatusState'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { agentSessionsPath, buildSessionKey } from '../../utils/agent-session'
import { scopeHref, scopeTabAllowed, SCOPE_TAB_PERMISSIONS, type Scope, type ScopeRef } from '../../scope/scope-tree.mjs'
import { ambientSettingsHref } from '../insights/scope-filter.mjs'
import { copyText } from '../clipboard-copy.mjs'
import { ChatAvatar } from './ChatAvatar'
import { MessageDiagnosticsAction } from './MessageDiagnostics'
import type { SidebarSelection } from './types'

// The settings panels belong to the scope pages, which embed this workspace: loaded on first open.
const ScopeFeaturesPanel = lazy(() => import('../scope/scope-panels').then(module => ({ default: module.ScopeFeaturesPanel })))
const ChatRolesPanel = lazy(() => import('../../scope/ChatRolesPanel').then(module => ({ default: module.ChatRolesPanel })))

type ChannelSelection = Extract<SidebarSelection, { type: 'channel' }>
type SettingsTab = 'features' | 'roles'

function SettingsRow({ icon: Icon, label, hint, onClick, to, danger, disabled, title }: {
  icon: typeof Users; label: string; hint?: ReactNode; onClick?: () => void; to?: string; danger?: boolean; disabled?: boolean; title?: string
}) {
  const body = <>
    <Icon className="im-settings-row-icon" aria-hidden />
    <span className="im-settings-row-label">{label}</span>
    {hint !== undefined && hint !== null ? <span className="im-settings-row-hint">{hint}</span> : null}
    <ChevronRight className="im-settings-row-chevron" aria-hidden />
  </>
  const className = cn('im-settings-row', danger && 'is-danger')
  if (to && !disabled) return <Link to={to} className={className} title={title}>{body}</Link>
  return <button type="button" className={className} onClick={onClick} disabled={disabled} title={title}>{body}</button>
}

/**
 * QQ's 「聊天设置 / 群聊设置」: the header's 「更多」 opens one side panel with everything about this
 * conversation — its profile, members, the per-conversation features and chat roles, the records
 * and diagnostics, and the dangerous actions — instead of a row of header buttons and a separate page.
 */
export function ConversationSettingsSheet({
  adapter, endpointId, endpoint, selection, name, avatarSrc, memberCount, mode, side = 'right',
  onOpenMembers, onOpenAiTrace, onDeleteFriend, open: openProp, onOpenChange,
}: {
  adapter: string
  endpointId: string
  endpoint?: { id: string; adapter: string }
  selection: ChannelSelection
  name: string
  avatarSrc?: string | null
  memberCount?: number
  /** `conversation`: already on the conversation page, so no link back to it. */
  mode: 'account' | 'conversation'
  side?: 'right' | 'bottom'
  onOpenMembers?: () => void
  onOpenAiTrace: () => void
  onDeleteFriend?: () => void
  /** Controlled open state (the conversation list's 「会话设置」 opens it); uncontrolled when left out. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => { if (openProp === undefined) setOpenState(next); onOpenChange?.(next) }
  const [tab, setTab] = useState<SettingsTab>('features')
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const group = selection.channelType === 'group'
  const title = group ? i18n.t('群聊设置') : selection.channelType === 'private' ? i18n.t('聊天设置') : i18n.t('频道设置')
  const kindLabel = group ? i18n.t('群聊') : selection.channelType === 'private' ? i18n.t('私聊') : i18n.t('频道')
  const scope: ScopeRef = { adapter, endpoint: endpointId, kind: selection.channelType, id: selection.id }
  const scopeWithLevel: Scope = { ...scope, level: 'conversation' }
  const ambient = ambientSettingsHref(scope)
  const diagnosticsDenied = !hasConsolePermission('status.view', access)
  const close = (then?: () => void) => () => { setOpen(false); then?.() }
  const copyId = () => {
    void copyText(selection.id, navigator.clipboard, document).then(ok => {
      setCopied(ok)
      if (ok) window.setTimeout(() => setCopied(false), 1500)
    })
  }
  const panel = (id: SettingsTab, node: ReactNode) => scopeTabAllowed(id, scopeWithLevel, access)
    ? <Suspense fallback={<Skeleton className="h-32" aria-label={i18n.t('正在加载…')} />}>{node}</Suspense>
    : <StatusState kind="forbidden" compact permissions={SCOPE_TAB_PERMISSIONS[id]} />

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="im-header-icon-button h-8 w-8" title={title} aria-label={title} aria-haspopup="dialog" aria-expanded={open}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </Button>
        </SheetTrigger>
        <SheetContent side={side} className={cn('im-settings-sheet', side === 'bottom' && 'im-settings-sheet--bottom')}>
          <div className="im-settings-scroll">
            <header className="im-settings-profile">
              <ChatAvatar name={name} src={avatarSrc} className="im-settings-avatar" />
              <div className="im-settings-profile-text">
                <SheetTitle className="im-settings-name" title={name}>{name}</SheetTitle>
                <SheetDescription className="im-settings-meta">
                  <span>{kindLabel}</span>
                  <button type="button" className="im-settings-id" onClick={copyId} title={i18n.t('复制会话 ID')} aria-label={i18n.t('复制会话 ID')}>
                    <code>{selection.id}</code>
                    {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                  </button>
                </SheetDescription>
              </div>
            </header>

            <div className="im-settings-group">
              {group && onOpenMembers ? (
                <SettingsRow icon={Users} label={i18n.t('群成员')} hint={memberCount ? memberCount : undefined} onClick={close(onOpenMembers)} />
              ) : null}
              {ambient ? <SettingsRow icon={Radio} label={i18n.t('群聊插话设置')} to={ambient} /> : null}
            </div>

            <section className="im-settings-section" aria-label={i18n.t('会话功能与聊天角色')}>
              <Tabs value={tab} onValueChange={value => setTab(value as SettingsTab)}>
                <TabsList aria-label={i18n.t('会话设置')}>
                  <TabsTrigger value="features">{i18n.t('功能')}</TabsTrigger>
                  <TabsTrigger value="roles">{i18n.t('聊天角色')}</TabsTrigger>
                </TabsList>
                {/* Only the open tab is mounted, so a panel reads its data when it is looked at. */}
                {open && tab === 'features' ? <TabsContent value="features" className="im-settings-panel">{panel('features', <ScopeFeaturesPanel scope={scopeWithLevel} />)}</TabsContent> : null}
                {open && tab === 'roles' ? <TabsContent value="roles" className="im-settings-panel">{panel('roles', <ChatRolesPanel scope={scopeWithLevel} />)}</TabsContent> : null}
              </Tabs>
            </section>

            <div className="im-settings-group">
              <SettingsRow icon={Sparkles} label={i18n.t('AI 执行记录')} onClick={close(onOpenAiTrace)} />
              <SettingsRow icon={History} label={i18n.t('查看聊天记录')} to={agentSessionsPath(buildSessionKey(adapter, endpointId, selection.channelType, selection.id))} />
              <SettingsRow
                icon={Stethoscope}
                label={i18n.t('最近诊断')}
                disabled={diagnosticsDenied}
                title={diagnosticsDenied ? i18n.t('当前身份无权查看消息诊断') : undefined}
                onClick={() => setDiagnosticsOpen(true)}
              />
              {mode === 'account' ? <SettingsRow icon={SquareArrowOutUpRight} label={i18n.t('打开会话页')} to={scopeHref(scope)} /> : null}
            </div>

            {onDeleteFriend ? (
              <div className="im-settings-group">
                <SettingsRow icon={UserMinus} label={i18n.t('删除好友')} danger onClick={close(onDeleteFriend)} />
              </div>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
      {diagnosticsOpen ? (
        <MessageDiagnosticsAction
          endpoint={endpoint}
          selection={selection}
          open
          onOpenChange={value => { if (!value) setDiagnosticsOpen(false) }}
          onOpenAiTrace={() => {
            setDiagnosticsOpen(false)
            setOpen(false)
            onOpenAiTrace()
          }}
        />
      ) : null}
    </>
  )
}
