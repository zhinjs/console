import { useEffect, useId, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { Copy, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CONSOLE_PATHS } from '../../console-routes.mjs'
import { useI18n } from '../../i18n'
import { Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, PageHeader, PageShell, SelectField, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@zhin.js/ui'
import { StatusState } from '../../components/StatusState'
import { ActionReceipt, useActionReceipt } from '../../components/ActionReceipt'
import { useSaveOutcome } from '../../components/ApplyFeedback'
import { outcomeFromAccessWrite, recordReadBack, runReadBack } from '../../components/apply-outcome-model.mjs'
import { receiptBlocksActions } from '../../components/action-receipt-model.mjs'
import { useToast } from '../../components/toast'
import { TOKEN_EXPIRY_DAYS, tokenExpiresAt, tokenNameProblem } from '../../utils/console-auth-model.mjs'
import { copyText } from '../clipboard-copy.mjs'
import { IAM_RPC, readTokens, tokenExpired, type IamToken, type IamUser } from './access-model.mjs'
import { useAccessReceiptKey, useHeldWrite } from './use-held-write'
import { receiptWriteCheck, tokenCreateCheck, tokenCreateMissingSecret, tokenCreateUnknown, tokenListOf } from './token-create-outcome.mjs'
import { FormField, IamLoadError, ReadOnlyNotice } from './access-components'
import { iamRead, iamRequest, useCanManageIam, useIamRead, useIamUsers } from './use-iam'
import '../admin-pages.css'

const EMPTY_TOKENS: IamToken[] = []
const ALL = '*'

/** An issue with an unknown outcome, not yet 核对-ed: kept by the page so reopening the dialog stays locked. */
interface IssueHold {
  readonly name: string; readonly userId: string; readonly since: number; readonly error: unknown; readonly text?: string
  /** That user's token ids listed before the attempt, when the page had them (a namesake among them is not this one). */
  readonly knownIds: readonly string[] | null
}

export default function AccessTokensPage() {
  const i18n = useI18n()
  const canManage = useCanManageIam()
  const users = useIamUsers()
  const [userFilter, setUserFilter] = useState(ALL)
  const payload = useMemo(() => (userFilter === ALL ? {} : { userId: userFilter }), [userFilter])
  const tokens = useIamRead(IAM_RPC.TOKENS_LIST, readTokens, EMPTY_TOKENS, payload)
  const usersById = useMemo(() => new Map(users.data.map(user => [user.id, user])), [users.data])
  const [issuing, setIssuing] = useState(false)
  const [issued, setIssued] = useState<{ name: string; token: string; user: string } | null>(null)
  const [issueHold, setIssueHold] = useHeldWrite<IssueHold>('tokens')
  const now = Date.now()
  const when = (value: number | null) => (value ? i18n.date(value, { dateStyle: 'medium', timeStyle: 'short' }) : '—')

  const saved = useSaveOutcome()
  const receipt = useActionReceipt({
    persistKey: useAccessReceiptKey('tokens'),
    submit: async plan => {
      const revoked = plan.payload as IamToken | undefined
      if (!revoked) throw new Error('no target')
      try {
        await iamRequest(IAM_RPC.TOKENS_REVOKE, { id: revoked.id }, i18n.t)
      } catch (caught) {
        // A bare 502 / 504 counts too: the Host may have applied it, so 「核对」 decides.
        if (tokenCreateUnknown(caught)) return { status: 'unknown' }
        throw caught
      }
      // Applies to the next request (the gateway looks every token up); a fresh list must not show it.
      const { mismatch, unverified } = await runReadBack(async () => {
        const list = readTokens(await iamRead(IAM_RPC.TOKENS_LIST, { userId: revoked.userId }, i18n.t))
        return recordReadBack(list.find(token => token.id === revoked.id) ?? null, null)
      })
      return { status: 'saved', apply: outcomeFromAccessWrite(), ...(mismatch ? { mismatch } : {}), ...(unverified ? { message: i18n.t('保存后没能重新读取核对，请刷新确认保存的值。') } : {}) }
    },
    verify: async (plan, unknownSince) => {
      const current = plan.payload as IamToken | undefined
      if (!current) return undefined
      const list = readTokens(await iamRead(IAM_RPC.TOKENS_LIST, { userId: current.userId }, i18n.t))
      return receiptWriteCheck(!list.some(token => token.id === current.id), unknownSince, i18n.locale)
    },
    onSettled: () => tokens.refresh(),
  })
  const prepareRevoke = (token: IamToken) => {
    const owner = usersById.get(token.userId)?.username ?? token.userId
    receipt.prepare({
      payload: token,
      title: i18n.t('吊销令牌 {0}', [token.name]),
      changes: [
        i18n.t('所属用户：{0}', [owner]),
        i18n.t('使用这个令牌的脚本和集成会立即收到 401'),
        i18n.t('吊销不可恢复；需要时重新签发一个新令牌'),
      ],
      danger: true,
      confirmLabel: i18n.t('吊销'),
    })
  }
  const busy = receiptBlocksActions(receipt.state)

  return (
    <PageShell>
      <PageHeader
        title={i18n.t("API 令牌")}
        description={i18n.t("管理全站 API 令牌，权限继承所属用户，吊销立即生效。")}
        actions={<>
          <SelectField className="h-8 w-full sm:w-48" aria-label={i18n.t("按用户筛选")} value={userFilter} onValueChange={setUserFilter}
            options={[{ value: ALL, label: i18n.t("全部用户") }, ...users.data.map(user => ({ value: user.id, label: user.username }))]} />
          <Button variant="secondary" size="sm" onClick={() => { tokens.refresh(); users.refresh() }} disabled={tokens.loading}><RefreshCw className={tokens.loading ? 'animate-spin' : ''} />{i18n.t("刷新")}</Button>
          {canManage ? <Button variant="primary" size="sm" onClick={() => setIssuing(true)} disabled={!users.loaded}><Plus />{i18n.t("为用户签发")}</Button> : null}
        </>}
      />
      {!canManage ? <ReadOnlyNotice errorKind={tokens.errorKind} /> : null}
      <ActionReceipt controller={receipt} />
      {saved.element}
      {tokens.error && !tokens.loaded ? <IamLoadError error={tokens.error} kind={tokens.errorKind} failure={tokens.failure} onRetry={tokens.refresh} /> : (
        <Card className="overflow-hidden p-0">
          {tokens.error ? <IamLoadError error={tokens.error} kind={tokens.errorKind} failure={tokens.failure} onRetry={tokens.refresh} /> : null}
          {tokens.loading && !tokens.loaded ? (
            <StatusState kind="loading" className="m-4" onRetry={tokens.refresh} placeholder={<div className="space-y-2 p-4">{[0, 1, 2].map(index => <Skeleton key={index} className="h-9" />)}</div>} />
          ) : !tokens.data.length ? (
            <StatusState kind="empty" title={i18n.t("没有 API 令牌")}
              description={i18n.t("用于脚本访问 Console（ZHIN_CONSOLE_TOKEN），可在个人设置签发。")}
              actions={<>
                <Button asChild size="sm" variant="secondary"><Link to={CONSOLE_PATHS.account}>{i18n.t("去个人设置签发")}</Link></Button>
                {canManage ? <Button variant="secondary" size="sm" onClick={() => setIssuing(true)} disabled={!users.loaded}><Plus />{i18n.t("为用户签发")}</Button> : null}
              </>} />
          ) : (
            <Table aria-label={i18n.t("API 令牌")}>
              <TableHeader>
                <TableRow>
                  <TableHead>{i18n.t("名称")}</TableHead>
                  <TableHead className="hidden md:table-cell">{i18n.t("所属用户")}</TableHead>
                  <TableHead className="hidden lg:table-cell">{i18n.t("权限")}</TableHead>
                  <TableHead className="hidden lg:table-cell">{i18n.t("最近使用")}</TableHead>
                  <TableHead>{i18n.t("过期")}</TableHead>
                  {canManage ? <TableHead><span className="sr-only">{i18n.t("操作")}</span></TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.data.map(token => (
                  <TableRow key={token.id}>
                    <TableCell className="min-w-0">
                      <div className="font-medium break-words">{token.name}</div>
                      <code className="console-access-id" title={token.id}>{token.id}</code>
                      <div className="text-xs text-muted-foreground md:hidden">{usersById.get(token.userId)?.username ?? token.userId}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{usersById.get(token.userId)?.username ?? token.userId}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {token.permissions === null
                        ? <span className="text-muted-foreground">{i18n.t("与用户相同")}</span>
                        : <span title={token.permissions.join(', ')}>{i18n.t("收窄为 {0} 项", [token.permissions.length])}</span>}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">{token.lastUsedAt ? when(token.lastUsedAt) : i18n.t("从未使用")}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {tokenExpired(token, now)
                        ? <Badge variant="outline">{i18n.t("已过期")}</Badge>
                        : token.expiresAt ? when(token.expiresAt) : <span className="text-muted-foreground">{i18n.t("永不过期")}</span>}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="text-right">
                        <Button variant="destructive" size="sm" disabled={busy} onClick={() => prepareRevoke(token)}
                          aria-label={i18n.t("吊销 {0}", [token.name])}><Trash2 />{i18n.t("吊销")}</Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      )}
      {issuing ? (
        <IssueTokenDialog users={users.data} initialUser={userFilter === ALL ? '' : userFilter} held={issueHold} onHeld={setIssueHold}
          knownIds={owner => tokens.loaded && (userFilter === ALL || userFilter === owner) ? tokens.data.filter(token => token.userId === owner).map(token => token.id) : null}
          onClose={() => { setIssuing(false); if (issueHold) tokens.refresh() }}
          onIssued={value => {
            setIssuing(false); setIssued(value); tokens.refresh()
            // The secret is shown once in the dialog; the read-back only checks the token is listed.
            void saved.report(i18n.t('已为 {0} 签发令牌 {1}', [value.user, value.name]), outcomeFromAccessWrite({ secret: true }), async () => {
              const list = readTokens(await iamRead(IAM_RPC.TOKENS_LIST, { userId: value.userId }, i18n.t))
              const found = list.find(token => value.id ? token.id === value.id : token.name === value.name)
              return recordReadBack(found ? { name: found.name, userId: found.userId } : null, { name: value.name, userId: value.userId })
            })
          }} />
      ) : null}
      <IssuedTokenDialog issued={issued} onClose={() => setIssued(null)} />
    </PageShell>
  )
}

/** `iam.tokens.create { userId, name, expiresAt? }`: a token carrying all of that user's permissions. */
function IssueTokenDialog({ users, initialUser, held, onHeld, knownIds, onClose, onIssued }: {
  users: readonly IamUser[]
  initialUser: string
  /** A token may have been issued (no trustworthy answer): 「签发」 stays locked until 「核对」 finds none. */
  held: IssueHold | null
  onHeld: Dispatch<SetStateAction<IssueHold | null>>
  /** Ids of the user's tokens the page has listed, or `null` when its list does not cover that user. */
  knownIds: (userId: string) => readonly string[] | null
  onClose: () => void
  onIssued: (value: { name: string; token: string; user: string; userId: string; id?: string }) => void
}) {
  const i18n = useI18n()
  const toast = useToast()
  const id = useId()
  const enabled = users.filter(user => !user.disabled)
  const [userId, setUserId] = useState(() => enabled.some(user => user.id === initialUser) ? initialUser : enabled[0]?.id ?? '')
  const [name, setName] = useState('')
  const [days, setDays] = useState(String(TOKEN_EXPIRY_DAYS[1]))
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [checking, setChecking] = useState(false)
  const problem = tokenNameProblem(name)
  const nameError = problem === 'empty' ? i18n.t('请输入令牌名称。') : problem === 'long' ? i18n.t('名称最多 128 个字符。') : null
  const submit = async () => {
    setTouched(true)
    if (nameError || !userId || held) return
    setSaving(true)
    setError(null)
    // Read right before the create: a namesake missed here would keep 「核对」 from ever unlocking.
    const before = await iamRead(IAM_RPC.TOKENS_LIST, { userId }, i18n.t).then(reply => readTokens(reply).map(token => token.id), () => knownIds(userId))
    const since = Date.now()
    try {
      const expiresAt = tokenExpiresAt(Number(days))
      const reply = await iamRequest<{ token?: unknown; record?: { name?: unknown; id?: unknown } }>(IAM_RPC.TOKENS_CREATE, { userId, name: name.trim(), ...(expiresAt ? { expiresAt } : {}) }, i18n.t)
      // A success without a token (lost or unreadable body): it may have been issued.
      if (typeof reply?.token !== 'string' || !reply.token) throw tokenCreateMissingSecret(i18n.t('Host 没有返回令牌。请在列表里确认后重新签发。'))
      onIssued({ name: typeof reply.record?.name === 'string' ? reply.record.name : name.trim(), token: reply.token, user: users.find(user => user.id === userId)?.username ?? userId,
        userId, ...(typeof reply.record?.id === 'string' ? { id: reply.record.id } : {}) })
    } catch (caught) {
      if (tokenCreateUnknown(caught)) onHeld({ name: name.trim(), userId, since, error: caught, knownIds: before })
      else setError(caught)
    } finally {
      setSaving(false)
    }
  }
  // Read-only: lists the user's tokens; never issues again.
  const check = async () => {
    if (!held || checking) return
    setChecking(true)
    try {
      const result = tokenCreateCheck(tokenListOf(await iamRead(IAM_RPC.TOKENS_LIST, { userId: held.userId }, i18n.t)), held, i18n.locale)
      // Applies only to the hold this check started from (a newer one is left alone).
      if (result.issued || !result.settled) onHeld(current => current === held ? { ...held, text: result.text } : current)
      else {
        onHeld(current => current === held ? null : current)
        toast.info(result.text)
      }
    } catch {
      onHeld(current => current === held ? { ...held, text: i18n.t('核对失败：没有读到令牌列表，请稍后再核对。') } : current)
    } finally {
      setChecking(false)
    }
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{i18n.t("为用户签发 API 令牌")}</DialogTitle>
          <DialogDescription>{i18n.t("令牌拥有该用户的全部权限，用户被禁用或删除时一并失效。令牌只显示一次，请通过可信渠道交给对方。")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" noValidate onSubmit={event => { event.preventDefault(); void submit() }}>
          <FormField htmlFor={`${id}-user`} label={i18n.t("所属用户")} hint={enabled.length ? undefined : i18n.t("没有启用的用户")}>
            <SelectField id={`${id}-user`} value={userId} onValueChange={setUserId} disabled={saving || !enabled.length}
              options={enabled.map(user => ({ value: user.id, label: user.displayName === user.username ? user.username : `${user.username} · ${user.displayName}` }))} />
          </FormField>
          <FormField htmlFor={`${id}-name`} label={i18n.t("名称")} error={touched ? nameError : null}>
            <Input id={`${id}-name`} value={name} maxLength={128} disabled={saving} placeholder={i18n.t('例如：部署脚本')} onChange={event => setName(event.target.value)} />
          </FormField>
          <FormField htmlFor={`${id}-expiry`} label={i18n.t("有效期")}>
            <SelectField id={`${id}-expiry`} value={days} disabled={saving} onValueChange={setDays}
              options={TOKEN_EXPIRY_DAYS.map(value => ({ value: String(value), label: value > 0 ? i18n.t('{0} 天', [value]) : i18n.t('永不过期') }))} />
          </FormField>
          {held ? (
            <StatusState compact kind="unknown" error={held.error} onVerify={() => void check()}
              description={held.text ?? i18n.t('签发请求已发出，但没有收到可信的答复，令牌可能已经签发。令牌只显示一次，请先核对，不要直接重新签发。')} />
          ) : error ? <StatusState compact error={error} /> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>{held ? i18n.t("关闭") : i18n.t("取消")}</Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving || !userId || held !== null}>{saving ? i18n.t("处理中...") : i18n.t("签发")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** One-time display of a new token. */
export function IssuedTokenDialog({ issued, onClose }: { issued: { name: string; token: string; user?: string } | null; onClose: () => void }) {
  const i18n = useI18n()
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  useEffect(() => { setCopied(false) }, [issued])
  return (
    <Dialog open={issued !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{i18n.t('令牌「{0}」已创建', [issued?.name ?? ''])}</DialogTitle>
          <DialogDescription>{issued?.user
            ? i18n.t('这是唯一一次显示 {0} 的这个令牌。请现在复制并通过可信渠道交给对方；关闭后无法再次查看。', [issued.user])
            : i18n.t('这是唯一一次显示它。请现在复制并妥善保存；关闭后无法再次查看。')}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={issued?.token ?? ''} aria-label={i18n.t('新令牌')} spellCheck={false} className="font-mono" onFocus={event => event.target.select()} />
          <Button variant="secondary" size="icon" aria-label={i18n.t('复制令牌')} onClick={async () => {
            const ok = await copyText(issued?.token ?? '', navigator.clipboard, document)
            setCopied(ok)
            if (!ok) toast.warning(i18n.t('无法自动复制，请手动选中复制。'))
          }}><Copy /></Button>
        </div>
        {copied ? <p className="console-admin-note" role="status">{i18n.t('已复制')}</p> : null}
        <p className="console-admin-note"><KeyRound className="mr-1 inline h-4 w-4" aria-hidden="true" />{i18n.t('脚本里设置 ZHIN_CONSOLE_TOKEN=<令牌> 使用。')}</p>
        <DialogFooter><Button onClick={onClose}>{i18n.t('我已保存')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
