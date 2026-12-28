import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Ban, ChevronDown, RefreshCw, Search } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, SelectField } from '@zhin.js/ui'
import { StatusState } from '../../components/StatusState'
import { statusFromError } from '../../components/status-state-model.mjs'
import { requestConsole } from '../../utils/console-rpc'
import { ObjectSection } from '../../scope/ObjectPageLayout'
import { GrantIdentityPicker } from '../../scope/ChatIdentityPanels'
import { isMissingIdentityRpc, type ChatIdentityView, type ChatPrincipalView } from '../../scope/chat-identity-model.mjs'
import { SCOPE_LEVEL_LABELS, scopeIdentity } from '../../scope/scope-tree.mjs'
import {
  blockKey, blockRefusal, blockRequest, blockScope, blocksListRequests, exemptFromBlock, filterBlocks, settleBlockLists, unblockRequest,
  type ChatBlockIdentity, type ChatBlockView,
} from '../../scope/chat-blocks-model.mjs'
import { chatWriteUnknown, type BlockWritePlan } from '../../scope/chat-write-outcome.mjs'

export type ChatBlocksState =
  | { status: 'loading' }
  | { status: 'ready'; blocks: ChatBlockView[]; failedAdapters: string[] }
  | { status: 'unsupported' }
  | { status: 'failed'; error: unknown }

const SEARCH_FROM = 8

/** `chat-blocks.list` over the managed scopes; `unsupported` on a Host without it. `adapters` is NUL-joined ('' = everywhere). */
export function useChatBlocks(adapters: string) {
  const [state, setState] = useState<ChatBlocksState>({ status: 'loading' })
  const ticket = useRef(0)
  const load = useCallback(() => {
    const current = ++ticket.current
    const list = adapters ? adapters.split('\u0000') : []
    const requests = blocksListRequests(list)
    void Promise.allSettled(requests.map(request => requestConsole<unknown>(request))).then(results => {
      if (current !== ticket.current) return
      const settled = settleBlockLists(requests, results, list)
      if ('error' in settled) setState(isMissingIdentityRpc(settled.error) ? { status: 'unsupported' } : { status: 'failed', error: settled.error })
      else setState({ status: 'ready', ...settled })
    })
  }, [adapters])
  useEffect(() => { load(); return () => { ticket.current += 1 } }, [load])
  return { state, refresh: load }
}

/** Where a block applies, as shown in the list and on a member's badge. */
export function useBlockScopeLabel() {
  const i18n = useI18n()
  return (block: ChatBlockView) => {
    if (block.level === 'global') return i18n.t('全局')
    const scope = blockScope(block)
    return `${i18n.t(SCOPE_LEVEL_LABELS[block.level])} ${scope ? scopeIdentity(scope) : block.key}`
  }
}

/** 「黑名单」: whom the bot ignores and where, with 解除. Hidden on a Host without `chat-blocks.*`. */
export function ChatBlocksSection({ state, principals, scoped, onRefresh, onAdd, held, notice: heldNotice, onUnknown }: {
  state: ChatBlocksState
  principals: readonly ChatPrincipalView[]
  /** The caller manages only some adapters: global blocks are not in the list. */
  scoped: boolean
  onRefresh: () => void
  onAdd: () => void
  /** A block / unblock with an unknown outcome is waiting for 「核对」 (`notice`): no further ones until then. */
  held: boolean
  notice: ReactNode
  onUnknown: (plan: BlockWritePlan, error: unknown) => void
}) {
  const i18n = useI18n()
  const scopeLabel = useBlockScopeLabel()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const noticeRef = useRef<HTMLParagraphElement>(null)
  if (state.status === 'unsupported') return null
  const exempt = (block: ChatBlockView) => exemptFromBlock(block, principals.find(person => person.identities.some(identity => identity.adapter === block.adapter && identity.userId === block.userId)))
  const blocks = state.status === 'ready' ? state.blocks : []
  const shown = filterBlocks(blocks, query)
  const unblock = async (block: ChatBlockView) => {
    setBusy(blockKey(block)); setError(null); setNotice('')
    try {
      await requestConsole<unknown>(unblockRequest(block))
      setNotice(i18n.t('已解除拉黑 {0}（{1}）', [block.displayName ?? block.userId, scopeLabel(block)]))
      // The pressed button leaves with its row: keep the keyboard position in this section.
      noticeRef.current?.focus()
      onRefresh()
    } catch (failure) {
      if (chatWriteUnknown(failure)) { onUnknown({ kind: 'unblock', block, label: `${block.displayName ?? block.userId}（${scopeLabel(block)}）`, since: Date.now() }, failure); return }
      setError(statusFromError(failure).message || i18n.t('操作失败'))
    } finally { setBusy(null) }
  }
  return (
    <ObjectSection title={i18n.t('黑名单')} description={`${i18n.t('机器人不处理这些人的消息：命令、插件和 AI 都不响应。消息仍会记录。')}${scoped ? ` ${i18n.t('你只管理部分适配器，全局拉黑的人不在这里列出。')}` : ''}`}
      actions={<Button variant="secondary" size="sm" onClick={onAdd} disabled={held || state.status !== 'ready'}><Ban />{i18n.t('拉黑…')}</Button>}>
      {heldNotice}
      {state.status === 'failed' ? <StatusState error={state.error} onRetry={onRefresh} permissions={['iam.manage']} />
        : state.status === 'loading' ? <StatusState kind="loading" />
        : !blocks.length ? <StatusState kind="empty" title={i18n.t('没有拉黑任何人')} />
        : (
          <>
            {blocks.length >= SEARCH_FROM ? (
              <label className="console-chat-picker-search console-chat-members-search">
                <Search aria-hidden="true" />
                <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={i18n.t('按名字、平台用户 ID 或范围搜索')} aria-label={i18n.t('搜索黑名单')} />
              </label>
            ) : null}
            {shown.length ? (
              <Card className="console-chat-blocks" role="list" aria-label={i18n.t('黑名单')}>
                {shown.map(block => (
                  <div key={blockKey(block)} role="listitem" className="console-chat-block">
                    <div className="console-chat-block-who">
                      <strong>{block.displayName ?? block.userId}</strong>
                      <code>{block.adapter} / {block.userId}</code>
                      {exempt(block) ? <span className="console-chat-role-sub">{i18n.t('现在是所有者，拉黑不生效')}</span> : null}
                    </div>
                    <Badge variant="outline" size="sm" className="console-chat-block-scope" title={scopeLabel(block)}>{scopeLabel(block)}</Badge>
                    <span className="console-chat-block-time" title={block.blockedBy ? i18n.t('由 {0} 拉黑', [block.blockedBy]) : undefined}>
                      {block.blockedAt ? new Date(block.blockedAt).toLocaleString(i18n.locale) : ''}</span>
                    <Button variant="secondary" size="sm" disabled={held || busy !== null} onClick={() => { void unblock(block) }}
                      aria-label={i18n.t('解除拉黑 {0}（{1}）', [block.displayName ?? block.userId, scopeLabel(block)])}>
                      {busy === blockKey(block) ? <RefreshCw className="animate-spin" /> : null}{i18n.t('解除')}</Button>
                  </div>
                ))}
              </Card>
            ) : <StatusState kind="empty" title={i18n.t('没有匹配的人。')} />}
          </>
        )}
      {state.status === 'ready' && state.failedAdapters.length ? (
        <p role="status" className="console-admin-note">{i18n.t('无法读取这些适配器的黑名单：{0}。', [state.failedAdapters.join(i18n.t('、'))])}</p>
      ) : null}
      <p ref={noticeRef} tabIndex={-1} role="status" className="console-chat-me-notice">{notice}</p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </ObjectSection>
  )
}

/** 「拉黑」: one of a member's identities, or anyone picked from recent speakers or typed by id. `adapters` empty = everywhere. */
export function BlockDialog({ identities, name, adapters, onClose, onDone, onUnknown }: {
  identities?: readonly ChatIdentityView[]
  name?: string
  adapters: readonly string[]
  onClose: () => void
  onDone: () => void
  onUnknown: (plan: BlockWritePlan, error: unknown) => void
}) {
  const i18n = useI18n()
  const everywhere = adapters.length === 0
  // The dialog has no trigger element of its own: give the focus back to the button that opened it.
  const [opener] = useState(() => document.activeElement)
  useEffect(() => () => { setTimeout(() => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }) }, [opener])
  const [adapter, setAdapter] = useState(identities?.[0]?.adapter ?? adapters[0] ?? '')
  const [picked, setPicked] = useState<(ChatBlockIdentity & { label: string }) | null>(() => {
    const first = identities?.[0]
    return first ? { adapter: first.adapter, userId: first.userId, label: name ?? first.userId } : null
  })
  const [manual, setManual] = useState(false)
  const [pickerSupported, setPickerSupported] = useState(true)
  const [userId, setUserId] = useState('')
  const [level, setLevel] = useState<'global' | 'adapter'>(everywhere ? 'global' : 'adapter')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pickerMissing = useCallback(() => { setPickerSupported(false); setManual(true) }, [])
  const typed = { adapter: adapter.trim(), userId: userId.trim() }
  const target = manual ? typed.adapter && typed.userId ? typed : null : picked
  const submit = async () => {
    if (!target) return
    setBusy(true); setError(null)
    try {
      await requestConsole<unknown>(blockRequest(target, level))
      onDone()
    } catch (failure) {
      if (chatWriteUnknown(failure)) {
        const block = { key: level === 'global' ? '' : target.adapter, adapter: target.adapter, userId: target.userId }
        onUnknown({ kind: 'block', block, label: `${target.adapter} / ${target.userId}`, since: Date.now() }, failure)
        return
      }
      const known = blockRefusal(failure)
      setError(known ? i18n.t(known) : statusFromError(failure).message || i18n.t('操作失败'))
    } finally { setBusy(false) }
  }
  const scopeOptions = [
    ...(everywhere ? [{ value: 'global', label: i18n.t('全局：此人在所有平台的身份') }] : []),
    { value: 'adapter', label: target ? i18n.t('仅适配器 {0} 上的这个身份', [target.adapter]) : i18n.t('仅所选身份所在的适配器') },
  ]
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{name ? i18n.t('拉黑 {0}', [name]) : i18n.t('拉黑')}</DialogTitle>
          <DialogDescription>{i18n.t('机器人不再处理对方的消息，随时可以解除。只想在某个群里拉黑时，在群里向机器人发送「拉黑 @对方 会话」。')}</DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-3">
          {identities ? (
            identities.length > 1 ? (
              <div className="grid gap-1 text-sm">
                <span className="text-muted-foreground">{i18n.t('平台身份')}</span>
                <SelectField aria-label={i18n.t('平台身份')} value={picked ? `${picked.adapter} / ${picked.userId}` : ''}
                  onValueChange={value => {
                    const next = identities.find(identity => `${identity.adapter} / ${identity.userId}` === value)
                    if (next) setPicked({ adapter: next.adapter, userId: next.userId, label: name ?? next.userId })
                  }}
                  options={identities.map(identity => ({ value: `${identity.adapter} / ${identity.userId}`, label: `${identity.adapter} / ${identity.userId}` }))} />
              </div>
            ) : <span className="console-chat-picked"><code>{identities[0]!.adapter} / {identities[0]!.userId}</code></span>
          ) : (
            <>
              {adapters.length > 1 ? (
                <div className="grid gap-1 text-sm">
                  <span className="text-muted-foreground">{i18n.t('适配器')}</span>
                  <SelectField aria-label={i18n.t('适配器')} value={adapter} onValueChange={value => { setAdapter(value); setPicked(null) }}
                    options={adapters.map(value => ({ value, label: value }))} />
                </div>
              ) : null}
              {manual ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {adapters.length > 1 ? null : (
                    <label className="grid gap-1 text-sm">
                      <span className="text-muted-foreground">{i18n.t('适配器')}</span>
                      <Input value={adapter} disabled={!everywhere} onChange={event => setAdapter(event.target.value)} placeholder="qq" />
                    </label>
                  )}
                  <label className="grid gap-1 text-sm">
                    <span className="text-muted-foreground">{i18n.t('平台用户 ID')}</span>
                    <Input value={userId} onChange={event => setUserId(event.target.value)} placeholder="10001" />
                  </label>
                </div>
              ) : (
                <GrantIdentityPicker purpose="block" scope={everywhere ? {} : { adapter }} alias={everywhere ? null : adapter} value={picked} onUnsupported={pickerMissing}
                  onPick={candidate => { setPicked({ adapter: candidate.adapter, userId: candidate.userId, label: candidate.label }); setError(null) }} />
              )}
              {pickerSupported ? (
                <button type="button" className="console-chat-advanced" aria-expanded={manual} onClick={() => { setManual(value => !value); setError(null) }}>
                  <ChevronDown aria-hidden="true" />{manual ? i18n.t('从最近发言人中选择') : i18n.t('高级：手动填写平台用户 ID')}
                </button>
              ) : null}
            </>
          )}
          {!identities && !manual ? (
            <div className="grid gap-1 text-sm">
              <span className="text-muted-foreground">{i18n.t('选中的人')}</span>
              <span className="console-chat-picked" aria-live="polite">{picked ? <>{picked.label} <code>{picked.adapter} / {picked.userId}</code></> : <span className="text-muted-foreground">{i18n.t('在上方列表中选择')}</span>}</span>
            </div>
          ) : null}
          <div className="grid gap-1 text-sm">
            <span className="text-muted-foreground">{i18n.t('范围')}</span>
            <SelectField aria-label={i18n.t('范围')} value={level} onValueChange={value => setLevel(value as 'global' | 'adapter')} options={scopeOptions} />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{i18n.t('取消')}</Button>
          <Button variant="destructive" onClick={() => { void submit() }} disabled={busy || !target}><Ban />{i18n.t('拉黑')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
