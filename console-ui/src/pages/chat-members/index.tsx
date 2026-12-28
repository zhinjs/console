import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, GitMerge, Pencil, RefreshCw, Scissors, Search, ShieldAlert, UserRound } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Alert, AlertDescription, Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, PageHeader, PageShell, Skeleton } from '@zhin.js/ui'
import { StatusState } from '../../components/StatusState'
import { statusFromError } from '../../components/status-state-model.mjs'
import { requestConsole } from '../../utils/console-rpc'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission, scopedAdapters } from '../../utils/console-access.mjs'
import { ObjectSection } from '../../scope/ObjectPageLayout'
import { IdentityChip, MyChatIdentitySection } from '../../scope/ChatIdentityPanels'
import { CHAT_ROLE_COPY, CHAT_ROLE_LABELS } from '../../scope/chat-roles-model.mjs'
import {
  filterPrincipals, isMissingIdentityRpc, isSimulatedOnly, lastSeen, mergeRequest, principalActions, principalName, principalsListPlan, readPrincipals, settlePrincipalLists,
  renameRequest, splitRequest, type ChatIdentityView, type ChatPrincipalView,
} from '../../scope/chat-identity-model.mjs'
import { blocksListRequests, blocksOfIdentity, type ChatBlockView } from '../../scope/chat-blocks-model.mjs'
import { blockWriteCheck, chatWriteUnknown, memberWriteCheck, type BlockWritePlan, type MemberWritePlan } from '../../scope/chat-write-outcome.mjs'
import { useChatWriteHold } from '../../scope/use-chat-write-hold'
import { BlockDialog, ChatBlocksSection, useBlockScopeLabel, useChatBlocks } from './ChatBlocks'
import '../admin-pages.css'
import '../../scope/chat-roles.css'

type ListState =
  | { status: 'loading' }
  | { status: 'ready'; principals: ChatPrincipalView[]; failedAdapters: string[] }
  | { status: 'unsupported' }
  | { status: 'failed'; error: unknown }

type Editing =
  | { kind: 'rename'; principal: ChatPrincipalView }
  | { kind: 'merge'; principal: ChatPrincipalView }
  | { kind: 'split'; principal: ChatPrincipalView; identity: ChatIdentityView }

/**
 * 聊天成员 (ADR 0060 §7): the people behind chat identities — their platform identities, chat
 * roles, last message and the Console user linked to them; rename / merge / split for operators
 * with iam.manage (a person holding a global role needs a global binding). 「我的聊天身份」 is on top
 * for every signed-in user. On a Host without `chat-principals.*` the page says so.
 */
export default function ChatMembersPage() {
  const i18n = useI18n()
  const [params] = useSearchParams()
  const access = useConsoleAccess()
  const globalManage = hasConsolePermission('iam.manage', access)
  const [state, setState] = useState<ListState>({ status: 'loading' })
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [blocking, setBlocking] = useState<{ principal?: ChatPrincipalView } | null>(null)
  const ticket = useRef(0)
  // Without global iam.manage the Host answers only per adapter: ask for each managed adapter.
  const adapters = scopedAdapters('iam.manage', access).join('\u0000')
  const { state: blocks, refresh: refreshBlocks } = useChatBlocks(adapters)
  const load = useCallback(() => {
    const current = ++ticket.current
    // One adapter failing (or an alias that is not a scope key) leaves the others listed.
    const plan = principalsListPlan(adapters ? adapters.split('\u0000') : [])
    void Promise.allSettled(plan.requests.map(({ request }) => requestConsole<unknown>(request))).then(results => {
      if (current !== ticket.current) return
      const settled = settlePrincipalLists(plan, results)
      if ('error' in settled) setState(isMissingIdentityRpc(settled.error) ? { status: 'unsupported' } : { status: 'failed', error: settled.error })
      else setState({ status: 'ready', principals: readPrincipals(settled.payload), failedAdapters: settled.failedAdapters })
    })
  }, [adapters])
  useEffect(() => { load(); return () => { ticket.current += 1 } }, [load])
  const principals = state.status === 'ready' ? state.principals : []
  const shown = useMemo(() => filterPrincipals(principals, query), [principals, query])
  // A list reply means the caller manages at least the scopes it shows (the Host filtered it).
  const manage = state.status === 'ready'
  const refresh = () => { load(); refreshBlocks() }
  const managed = adapters ? adapters.split('\u0000') : []
  const memberWrite = useChatWriteHold<MemberWritePlan>('chat-members', {
    check: async plan => {
      const listPlan = principalsListPlan(managed)
      return memberWriteCheck(listPlan, await Promise.allSettled(listPlan.requests.map(({ request }) => requestConsole<unknown>(request))), plan, i18n.locale)
    },
    onSettled: load,
  })
  const blockWrite = useChatWriteHold<BlockWritePlan>('chat-blocks', {
    check: async plan => {
      const requests = blocksListRequests(managed)
      return blockWriteCheck(requests, await Promise.allSettled(requests.map(request => requestConsole<unknown>(request))), managed, plan, i18n.locale)
    },
    onSettled: refreshBlocks,
  })
  // The write may have been applied: lock its kind, close its dialog and show the current list.
  const blockUnknown = (plan: BlockWritePlan, error: unknown) => { setBlocking(null); blockWrite.hold(plan, error); refreshBlocks() }
  return (
    <PageShell>
      <PageHeader title={i18n.t('聊天成员')}
        description={i18n.t('核对、归并或拆分同一人在多平台的聊天身份。')}
        actions={<Button variant="secondary" size="sm" onClick={refresh} disabled={state.status === 'loading'}><RefreshCw className={state.status === 'loading' ? 'animate-spin' : ''} />{i18n.t('刷新')}</Button>} />
      <MyChatIdentitySection highlight={params.get('me') === '1'} />
      <ChatBlocksSection state={blocks} principals={principals} scoped={!!adapters} onRefresh={refreshBlocks} onAdd={() => setBlocking({})}
        held={blockWrite.held} notice={blockWrite.notice} onUnknown={blockUnknown} />
      <ObjectSection title={i18n.t('全部成员')} description={i18n.t('有全局 iam.manage 时列出全部成员；只在部分适配器上有 iam.manage 时，只列出这些适配器上的身份，同一个人在其他适配器上的身份只显示数量。')}>
        {memberWrite.notice}
        {state.status === 'unsupported' ? <StatusState kind="unsupported" description={i18n.t('当前 Host 不支持聊天成员管理，升级后可用。')} />
          : state.status === 'failed' ? <StatusState error={state.error} onRetry={load} permissions={['iam.manage']} />
          : state.status === 'loading' ? <StatusState kind="loading" placeholder={<div className="space-y-2">{[0, 1, 2].map(index => <Skeleton key={index} className="h-16" />)}</div>} />
          : (
            <>
              {state.failedAdapters.length ? (
                <Alert variant="warning" role="status">
                  <AlertDescription className="flex flex-wrap items-center gap-2">
                    <span>{i18n.t('无法读取这些适配器上的成员：{0}。其他适配器的成员照常列出。', [state.failedAdapters.join(i18n.t('、'))])}</span>
                    <Button variant="secondary" size="sm" onClick={load}><RefreshCw />{i18n.t('重试')}</Button>
                  </AlertDescription>
                </Alert>
              ) : null}
              <label className="console-chat-picker-search console-chat-members-search">
                <Search aria-hidden="true" />
                <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={i18n.t('按名字、平台用户 ID 或 Console 用户搜索')} aria-label={i18n.t('搜索成员')} />
              </label>
              {!principals.length ? <StatusState kind="empty" title={i18n.t('还没有「人」')} description={i18n.t('授予角色、绑定或归并后，这里会列出对应的人。')} />
                : !shown.length ? <StatusState kind="empty" title={i18n.t('没有匹配的成员')} />
                : <div className="console-chat-members" role="list" aria-label={i18n.t('全部成员')}>
                  {shown.map(principal => <MemberCard key={principal.id} principal={principal} manage={manage} globalManage={globalManage} onEdit={setEditing} editLocked={memberWrite.held} blockLocked={blockWrite.held}
                    blocks={blocks.status === 'ready' ? blocks.blocks : null} onBlock={() => setBlocking({ principal })} />)}
                </div>}
            </>
          )}
      </ObjectSection>
      {editing ? <EditDialog editing={editing} principals={principals} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load() }}
        onUnknown={(plan, error) => { setEditing(null); memberWrite.hold(plan, error); load() }} onFailed={load} /> : null}
      {blocking ? <BlockDialog adapters={managed}
        {...(blocking.principal ? { identities: blocking.principal.identities, name: principalName(blocking.principal) } : {})}
        onClose={() => setBlocking(null)} onDone={() => { setBlocking(null); refreshBlocks() }} onUnknown={blockUnknown} /> : null}
    </PageShell>
  )
}

function MemberCard({ principal, manage, globalManage, onEdit, editLocked, blocks, onBlock, blockLocked }: {
  principal: ChatPrincipalView
  manage: boolean
  globalManage: boolean
  onEdit: (editing: Editing) => void
  /** A rename / split / merge (a block / unblock) with an unknown outcome is waiting for 「核对」. */
  editLocked: boolean
  blockLocked: boolean
  /** null while the blocklist is unknown (loading, failed or an older Host). */
  blocks: readonly ChatBlockView[] | null
  onBlock: () => void
}) {
  const i18n = useI18n()
  const scopeLabel = useBlockScopeLabel()
  // An owner cannot be blocked; a simulated sender never speaks.
  const canBlock = manage && !!blocks && !isSimulatedOnly(principal) && !principal.roles.some(role => role.role === 'owner')
  const actions = principalActions(principal, { manage, globalManage })
  const seen = lastSeen(principal)
  return (
    <Card className="console-chat-member" role="listitem">
      <div className="console-chat-member-head">
        <UserRound aria-hidden="true" />
        <strong>{principalName(principal)}</strong>
        <code className="console-chat-person-id" title={i18n.t('在聊天中可用 #{0} 引用这个人', [principal.id.slice(0, 9)])}>{principal.stored ? principal.id : i18n.t('单身份')}</code>
        {principal.unverified ? <Badge variant="warning" size="sm" title={i18n.t('有身份是运营者归并的，未经本人证明')}>{i18n.t('未验证')}</Badge> : null}
        <span className="console-chat-member-seen">{seen ? i18n.t('最近发言 {0}', [new Date(seen).toLocaleString(i18n.locale)])
          : isSimulatedOnly(principal) ? i18n.t(CHAT_ROLE_COPY.simulatedSender) : i18n.t('90 天内没有发言')}</span>
      </div>
      <div className="console-chat-member-body">
        <div>
          <span className="console-chat-member-label">{i18n.t('平台身份')}</span>
          <div className="console-chat-identity-list">
            {principal.identities.map(identity => (
              <span key={`${identity.adapter}/${identity.userId}`} className="console-chat-member-identity">
                <IdentityChip identity={identity} />
                {blocks?.length ? <BlockedBadge scopes={blocksOfIdentity(blocks, identity, principal).map(scopeLabel)} /> : null}
                {actions.split ? <Button variant="ghost" size="sm" disabled={editLocked} onClick={() => onEdit({ kind: 'split', principal, identity })} aria-label={i18n.t('拆分 {0}', [`${identity.adapter} / ${identity.userId}`])}><Scissors /></Button> : null}
              </span>
            ))}
            {principal.hiddenIdentities ? <span className="console-admin-note">{i18n.t('另有 {0} 个身份在你不管理的适配器上', [principal.hiddenIdentities])}</span> : null}
          </div>
        </div>
        <div>
          <span className="console-chat-member-label">{i18n.t('聊天角色')}</span>
          <div className="console-chat-role-list">
            {principal.roles.length ? principal.roles.map((role, index) => (
              <Badge key={index} variant={role.role === 'owner' ? 'default' : role.role === 'admin' ? 'secondary' : 'outline'} size="sm"
                title={role.grantedByName ?? role.grantedBy ? i18n.t('由 {0} 授予', [role.grantedByName ?? role.grantedBy!]) : undefined}>
                {i18n.t(CHAT_ROLE_LABELS[role.role])} · {role.redacted ? i18n.t('上级授予') : role.key || i18n.t('全局')}
              </Badge>
            )) : <span className="console-admin-note">{i18n.t('没有角色')}</span>}
          </div>
        </div>
        <div>
          <span className="console-chat-member-label">{i18n.t('Console 用户')}</span>
          <span>{principal.consoleLink ? <>{principal.consoleLink.consoleDisplayName ?? principal.consoleLink.consoleUserId} <code className="console-access-id">{principal.consoleLink.consoleUserId}</code></> : <span className="console-admin-note">{globalManage ? i18n.t('未链接') : i18n.t('需要全局 iam.manage 才能查看')}</span>}</span>
        </div>
      </div>
      {actions.rename || actions.merge || actions.needsGlobal || canBlock ? (
        <div className="console-chat-member-actions">
          {actions.rename ? <Button variant="secondary" size="sm" disabled={editLocked} onClick={() => onEdit({ kind: 'rename', principal })}><Pencil />{i18n.t('改名')}</Button> : null}
          {actions.merge ? <Button variant="secondary" size="sm" disabled={editLocked} onClick={() => onEdit({ kind: 'merge', principal })}><GitMerge />{i18n.t('归并另一个人…')}</Button> : null}
          {canBlock ? <Button variant="secondary" size="sm" disabled={blockLocked} onClick={onBlock} aria-label={i18n.t('拉黑 {0}', [principalName(principal)])}><Ban />{i18n.t('拉黑…')}</Button> : null}
          {actions.needsGlobal ? <span className="console-admin-note"><ShieldAlert aria-hidden="true" />{i18n.t('持有全局角色：改名、归并或拆分需要全局 iam.manage')}</span> : null}
        </div>
      ) : null}
    </Card>
  )
}

function BlockedBadge({ scopes }: { scopes: readonly string[] }) {
  const i18n = useI18n()
  if (!scopes.length) return null
  return <Badge variant="warning" size="sm" className="console-chat-blocked-badge" title={scopes.join(i18n.t('、'))}>{i18n.t('已拉黑')}</Badge>
}

function EditDialog({ editing, principals, onClose, onDone, onUnknown, onFailed }: {
  editing: Editing
  principals: readonly ChatPrincipalView[]
  onClose: () => void
  onDone: () => void
  /** The write may have been applied: it must not be sent again before 「核对」. */
  onUnknown: (plan: MemberWritePlan, error: unknown) => void
  /** Refused: the list may be out of date (e.g. 「没有这个人」). */
  onFailed: () => void
}) {
  const i18n = useI18n()
  const [name, setName] = useState(editing.kind === 'rename' ? editing.principal.displayName ?? '' : '')
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState<ChatPrincipalView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const others = filterPrincipals(principals.filter(person => person.id !== editing.principal.id), query).slice(0, 20)
  const submit = async () => {
    setBusy(true); setError(null)
    try {
      await requestConsole<unknown>(editing.kind === 'rename' ? renameRequest(editing.principal.id, name)
        : editing.kind === 'split' ? splitRequest(editing.identity)
        : mergeRequest(editing.principal.id, from!.id))
      onDone()
    } catch (failure) {
      if (chatWriteUnknown(failure)) {
        const { principal } = editing
        const since = Date.now()
        onUnknown(editing.kind === 'rename' ? { kind: 'rename', principal, name, since }
          : editing.kind === 'split' ? { kind: 'split', principal, identity: editing.identity, since }
          : { kind: 'merge', principal, from: from!, since }, failure)
        return
      }
      onFailed()
      setError(statusFromError(failure).message || i18n.t('操作失败'))
    } finally { setBusy(false) }
  }
  const target = principalName(editing.principal)
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing.kind === 'rename' ? i18n.t('给 {0} 改名', [target])
            : editing.kind === 'split' ? i18n.t('从 {0} 拆分身份', [target]) : i18n.t('把另一个人归并到 {0}', [target])}</DialogTitle>
          <DialogDescription>{editing.kind === 'rename' ? i18n.t('名字只用于显示，不影响任何权限。')
            : editing.kind === 'split' ? i18n.t('{0} 将成为一个新的人。全局角色留在原来的人身上；只在这个适配器上生效的角色，若原来的人在该适配器上没有其他身份，会随身份一起移走。', [`${editing.identity.adapter} / ${editing.identity.userId}`])
            : i18n.t('被归并的人的全部身份与角色并入这里（同一范围保留较高的角色）。运营者归并未经本人证明，会标注「未验证」并写入审计。')}</DialogDescription>
        </DialogHeader>
        {editing.kind === 'rename' ? (
          <Input value={name} maxLength={256} onChange={event => setName(event.target.value)} aria-label={i18n.t('显示名')} placeholder={i18n.t('留空表示清除名字')} />
        ) : editing.kind === 'merge' ? (
          <div className="console-chat-picker">
            <label className="console-chat-picker-search">
              <Search aria-hidden="true" />
              <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={i18n.t('搜索要并入的人')} aria-label={i18n.t('搜索要并入的人')} />
            </label>
            <div role="listbox" aria-label={i18n.t('要并入的人')} className="console-chat-picker-list">
              {others.length ? others.map(person => (
                <button key={person.id} type="button" role="option" aria-selected={from?.id === person.id}
                  className={from?.id === person.id ? 'console-chat-picker-option is-selected' : 'console-chat-picker-option'} onClick={() => setFrom(person)}>
                  <span className="console-chat-picker-name">{principalName(person)}</span>
                  <code>{person.identities.map(identity => `${identity.adapter}/${identity.userId}`).join('、')}</code>
                </button>
              )) : <p className="console-admin-note">{i18n.t('没有匹配的人。')}</p>}
            </div>
          </div>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{i18n.t('取消')}</Button>
          <Button onClick={() => { void submit() }} disabled={busy || (editing.kind === 'merge' && !from)}>
            {editing.kind === 'rename' ? i18n.t('保存') : editing.kind === 'split' ? i18n.t('拆分') : i18n.t('归并')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
