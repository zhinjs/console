import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RefreshCw, Trash2, UserCog } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, PageHeader, PageShell, SelectField, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@zhin.js/ui'
import { StatusState } from '../../components/StatusState'
import { ActionReceipt, useActionReceipt } from '../../components/ActionReceipt'
import { receiptBlocksActions } from '../../components/action-receipt-model.mjs'
import { useSaveOutcome } from '../../components/ApplyFeedback'
import { outcomeFromAccessWrite, recordReadBack } from '../../components/apply-outcome-model.mjs'
import { getApiBase, getToken } from '../../utils/auth'
import { ObjectSection } from '../../scope/ObjectPageLayout'
import { useConsoleSession } from '../../hooks/use-console-session'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { requestSetup } from '../../utils/console-session.mjs'
import { changeOwnPassword, createOwnToken, fetchMe, listOwnTokens, readOwnTokenList, revokeOwnToken } from '../../utils/console-auth-api'
import {
  MIN_PASSWORD_LENGTH, TOKEN_EXPIRY_DAYS, authErrorMessage, invalidReplyResult, newPasswordProblem, principalLabel, tokenExpiresAt,
  tokenNameProblem, tokenState, type AuthFailure,
} from '../../utils/console-auth-model.mjs'
import { CONSOLE_PATHS as P } from '../../console-routes.mjs'
import { builtinRoleLabel, scopeLabel } from '../access/access-model.mjs'
import { IssuedTokenDialog } from '../access/tokens'
import { useAccessReceiptKey, useHeldWrite } from '../access/use-held-write'
import { authFailureAsError, receiptWriteCheck, tokenCreateCheck, tokenCreateMissingSecret, tokenCreateUnknown, tokenListOf } from '../access/token-create-outcome.mjs'
import { useToast } from '../../components/toast'
import type { ConsoleApiTokenView, ConsoleMe } from '../../contracts/console-auth'
import { MyChatIdentitySection } from '../../scope/ChatIdentityPanels'
import '../admin-pages.css'

/** Personal settings (ADR 0049 §5): who I am, change my password, my API tokens (`/auth/tokens`). */
export default function AccountPage() {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const { me, legacy } = useConsoleSession()
  const signedInUser = me?.kind === 'user' || me?.kind === 'api-token'

  return <PageShell>
    <PageHeader
      title={i18n.t('个人设置')}
      description={developerMode
        ? i18n.t('身份、密码与 API 令牌（由网关保存，实例离线可改）。')
        : i18n.t('管理你的账号信息、登录密码与 API 令牌。')}
    />
    {!signedInUser ? (
      legacy ? <StatusState kind="unsupported" description={i18n.t('此 Host 版本较旧，不支持账号：升级 Host 后用账号登录，这里会出现个人设置。')} />
        : me?.kind === 'bootstrap' ? (
          <StatusState kind="empty" title={i18n.t('还没有账号')}
            description={me.open
              ? i18n.t('本机以开放模式运行，没有账号可改。创建第一个所有者后，用账号登录即可修改密码和签发令牌。')
              : i18n.t('你正在使用初始化令牌。先完成初始化、创建所有者，再用账号登录。')}
            actions={<Button size="sm" onClick={() => requestSetup(true)}>{i18n.t('创建所有者')}</Button>} />
        ) : <StatusState kind="empty" title={i18n.t('没有用账号登录')} description={i18n.t('当前没有用账号登录，没有个人设置可改。退出后用账号重新登录。')} />
    ) : null}
    {me && signedInUser ? <>
      <IdentitySection me={me} />
      {me.kind === 'user' ? <PasswordSection /> : null}
      {/* ADR 0060: 「把聊天身份绑定到我」; hidden on a Host without chat-identities.* */}
      <MyChatIdentitySection />
      <TokensSection />
    </> : null}
  </PageShell>
}

function IdentitySection({ me }: { me: ConsoleMe }) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const access = useConsoleAccess()
  const canManageUsers = hasConsolePermission('iam.manage', access)
  const roles = me.bindings.filter(binding => binding.role)
  return <ObjectSection title={i18n.t('身份')} description={me.kind === 'api-token' ? i18n.t('当前通过 API 令牌访问，权限不超过令牌所属用户。') : i18n.t('当前通过账号登录访问。')}>
    <Card className="console-admin-card">
      <dl className="console-object-facts">
        <div><dt>{i18n.t('显示名')}</dt><dd>{principalLabel(me, i18n.t)}</dd></div>
        <div><dt>{i18n.t('用户名')}</dt><dd><code className="console-access-id" title={me.user?.username}>{me.user?.username ?? '—'}</code></dd></div>
        <div><dt>{i18n.t('登录方式')}</dt><dd>{me.kind === 'api-token' ? i18n.t('API 令牌') : i18n.t('账号密码')}</dd></div>
        <div><dt>{i18n.t('全局权限')}</dt><dd>{i18n.t('{0} 项', [me.permissions.length])}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2" aria-label={i18n.t('角色')}>
        {roles.length ? roles.map((binding, index) => (
          <Badge key={`${binding.role}-${index}`} variant={binding.role === 'owner' && binding.scope.kind === 'global' ? 'info' : 'secondary'}>
            {builtinRoleLabel(binding.role ?? '', i18n.t) ?? binding.role}
            {binding.scope.kind !== 'global' ? ` · ${scopeLabel(binding.scope, i18n.t)}` : ''}
          </Badge>
        )) : <span className="console-admin-note">{i18n.t('没有分配角色：请联系所有者在「访问控制 → 用户」里绑定角色。')}</span>}
      </div>
      <p className="console-admin-note">
        {canManageUsers
          ? <>{i18n.t('显示名和角色在「访问控制 → 用户」修改。')} <Link className="underline" to={P.accessUsers}>{i18n.t('打开用户列表')}</Link></>
          : developerMode
            ? i18n.t('显示名和角色由有 iam.manage 权限的管理员修改。')
            : i18n.t('显示名和角色请联系管理员修改。')}
      </p>
    </Card>
  </ObjectSection>
}

function PasswordSection() {
  const i18n = useI18n()
  const saved = useSaveOutcome()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const uncertain = useRef(false)

  const submit = async () => {
    if (!current) { setError(i18n.t('请输入当前密码。')); return }
    const problem = newPasswordProblem(next, confirm)
    if (problem === 'empty') { setError(i18n.t('请输入新密码。')); return }
    if (problem === 'short') { setError(i18n.t('密码至少 {0} 位。', [MIN_PASSWORD_LENGTH])); return }
    if (problem === 'mismatch') { setError(i18n.t('两次输入的密码不一致。')); return }
    setBusy(true)
    setError('')
    const result = await changeOwnPassword(current, next)
    setBusy(false)
    if (!result.ok) {
      // A timeout, a lost connection or a proxy's 502 / 504: the password may have changed. If it did,
      // the old session is gone and another try answers 401 too, so that no longer means just 「当前密码错误」.
      if (tokenCreateUnknown(authFailureAsError(result))) {
        uncertain.current = true
        setError(authErrorMessage(invalidReplyResult(result.status), i18n.t, 'password'))
      } else if (uncertain.current && result.code === 'unauthorized') setError(i18n.t('当前密码不正确，或者上一次修改已经生效。请重新登录确认：先试新密码，不行再用旧密码。'))
      else setError(authErrorMessage(result, i18n.t, 'password'))
      return
    }
    uncertain.current = false
    setCurrent(''); setNext(''); setConfirm('')
    // The password is never read back: the check is that the new session the Host issued signs in.
    void saved.report(i18n.t('密码已修改。其他设备上的登录已全部退出。'), outcomeFromAccessWrite({ secret: true }), async () => {
      const me = await fetchMe(getApiBase(), getToken())
      // Only a refused sign-in is a mismatch; a read that failed checked nothing.
      if (!me.ok && me.status !== 401) throw new Error(me.code)
      return recordReadBack({ newSessionSignsIn: me.ok && me.data?.kind === 'user' }, { newSessionSignsIn: true })
    })
  }

  const row = (id: string, label: string, value: string, set: (value: string) => void, autoComplete: string) => <div className="space-y-2">
    <label htmlFor={id} className="block text-sm font-medium">{label}</label>
    <Input id={id} type="password" autoComplete={autoComplete} value={value} disabled={busy}
      onChange={event => { set(event.target.value); setError('') }} />
  </div>

  return <ObjectSection title={i18n.t('修改密码')} description={i18n.t('修改后，你在其他设备上的登录会全部退出；这里会自动换成新的登录。')}>
    <Card className="console-admin-card">
      <form className="console-admin-form" noValidate onSubmit={event => { event.preventDefault(); void submit() }}>
        {row('account-current-password', i18n.t('当前密码'), current, setCurrent, 'current-password')}
        {row('account-new-password', i18n.t('新密码'), next, setNext, 'new-password')}
        {row('account-confirm-password', i18n.t('确认新密码'), confirm, setConfirm, 'new-password')}
        <p className="console-admin-note">{i18n.t('至少 {0} 位。', [MIN_PASSWORD_LENGTH])}</p>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div><Button type="submit" disabled={busy}>{busy ? i18n.t('保存中…') : i18n.t('修改密码')}</Button></div>
        {saved.element}
      </form>
    </Card>
  </ObjectSection>
}

function TokensSection() {
  const i18n = useI18n()
  const [tokens, setTokens] = useState<readonly ConsoleApiTokenView[] | null>(null)
  const [loadError, setLoadError] = useState<AuthFailure | null>(null)
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null)
  const savedToken = useSaveOutcome()

  const load = useCallback(async () => {
    setLoading(true)
    const result = await listOwnTokens()
    setLoading(false)
    if (result.ok) { setTokens(result.data); setLoadError(null) } else setLoadError(result)
  }, [])
  useEffect(() => { void load() }, [load])

  const receipt = useActionReceipt({
    persistKey: useAccessReceiptKey('account'),
    submit: async plan => {
      const target = plan.payload as ConsoleApiTokenView | undefined
      if (!target) throw new Error('no target')
      const result = await revokeOwnToken(target.id)
      if (!result.ok && tokenCreateUnknown(authFailureAsError(result))) {
        // It may be revoked: 「核对」 decides.
        return { status: 'unknown', message: i18n.t('请求已发出，但没有收到可信的答复。请先核对当前状态，不要直接重试。') }
      }
      if (!result.ok) return { status: 'failed', message: authErrorMessage(result, i18n.t, 'tokens') }
      // Applies to the next request; a fresh list must not show the token.
      const list = await listOwnTokens()
      const mismatch = list.ok ? recordReadBack(list.data.find(token => token.id === target.id) ?? null, null) : null
      return { status: 'saved', apply: outcomeFromAccessWrite(), ...(mismatch ? { mismatch } : {}), ...(list.ok ? {} : { message: i18n.t('保存后没能重新读取核对，请刷新确认保存的值。') }) }
    },
    verify: async (plan, unknownSince) => {
      const current = plan.payload as ConsoleApiTokenView | undefined
      const result = await listOwnTokens()
      if (!current) return undefined
      if (!result.ok) return { message: i18n.t('核对失败：没有读到令牌列表，请稍后再核对。') }
      setTokens(result.data)
      return receiptWriteCheck(!result.data.some(token => token.id === current.id), unknownSince, i18n.locale)
    },
    onSettled: () => { void load() },
  })
  const prepareRevoke = (token: ConsoleApiTokenView) => {
    receipt.prepare({
      payload: token,
      title: i18n.t('吊销令牌 {0}', [token.name]),
      changes: [i18n.t('使用这个令牌的脚本会立即无法访问'), i18n.t('吊销不可恢复；需要时重新签发一个新令牌')],
      danger: true,
      confirmLabel: i18n.t('吊销'),
    })
  }

  const when = (value: number | null) => value ? i18n.date(value, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

  return <ObjectSection title={i18n.t('我的 API 令牌')}
    description={i18n.t('给脚本和自动化使用（环境变量 ZHIN_CONSOLE_TOKEN）。令牌的权限不超过你自己的权限。')}
    actions={<>
      <Button size="sm" variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? 'animate-spin' : ''} />{i18n.t('刷新')}</Button>
      <Button size="sm" onClick={() => setCreating(true)}><Plus />{i18n.t('新建令牌')}</Button>
    </>}>
    <ActionReceipt controller={receipt} />
    {loadError ? <StatusState kind={loadError.code === 'database_busy' ? 'database-busy' : 'error'} description={authErrorMessage(loadError, i18n.t, 'tokens')} onRetry={() => void load()} /> : null}
    {!tokens && loading ? <StatusState kind="loading" placeholder={<Skeleton className="h-24" />} /> : null}
    {tokens && tokens.length === 0 ? <StatusState kind="empty" title={i18n.t('还没有 API 令牌')} description={i18n.t('新建一个令牌后，在脚本里用它代替你的密码。')} /> : null}
    {tokens && tokens.length > 0 ? <Card className="overflow-hidden p-0"><Table aria-label={i18n.t('我的 API 令牌')}>
      <TableHeader><TableRow>
        <TableHead>{i18n.t('名称')}</TableHead>
        <TableHead className="hidden md:table-cell">{i18n.t('权限')}</TableHead>
        <TableHead className="hidden lg:table-cell">{i18n.t('创建于')}</TableHead>
        <TableHead className="hidden md:table-cell">{i18n.t('最近使用')}</TableHead>
        <TableHead>{i18n.t('过期时间')}</TableHead>
        <TableHead><span className="sr-only">{i18n.t('操作')}</span></TableHead>
      </TableRow></TableHeader>
      <TableBody>{tokens.map(token => <TableRow key={token.id}>
        <TableCell className="min-w-0"><div className="font-medium break-words">{token.name}</div><code className="console-access-id" title={token.id}>{token.id}</code></TableCell>
        <TableCell className="hidden md:table-cell">{token.permissions === null ? i18n.t('与我相同') : i18n.t('{0} 项', [token.permissions.length])}</TableCell>
        <TableCell className="hidden lg:table-cell">{when(token.createdAt)}</TableCell>
        <TableCell className="hidden md:table-cell">{token.lastUsedAt ? when(token.lastUsedAt) : i18n.t('从未使用')}</TableCell>
        <TableCell>{token.expiresAt === null ? i18n.t('永不过期') : <>
          {when(token.expiresAt)}{tokenState(token) === 'expired' && <Badge variant="outline" className="ml-2">{i18n.t('已过期')}</Badge>}
        </>}</TableCell>
        <TableCell className="text-right">
          <Button size="sm" variant="destructive" aria-label={i18n.t('吊销 {0}', [token.name])} disabled={receiptBlocksActions(receipt.state)} onClick={() => prepareRevoke(token)}><Trash2 />{i18n.t('吊销')}</Button>
        </TableCell>
      </TableRow>)}</TableBody>
    </Table></Card> : null}

    {savedToken.element}
    <CreateTokenDialog open={creating} onOpenChange={setCreating} onUncertain={() => void load()} knownIds={tokens ? tokens.map(token => token.id) : null} onCreated={(name, token) => {
      setCreated({ name, token }); void load()
      // The token is shown once in the dialog; the read-back only checks that it is listed.
      void savedToken.report(i18n.t('已新建令牌 {0}', [name]), outcomeFromAccessWrite({ secret: true }), async () => {
        const list = await listOwnTokens()
        if (!list.ok) throw new Error('read failed')
        return recordReadBack(list.data.find(token => token.name === name) ? { name } : null, { name })
      })
    }} />
    <IssuedTokenDialog issued={created} onClose={() => setCreated(null)} />
  </ObjectSection>
}

function CreateTokenDialog({ open, onOpenChange, onCreated, onUncertain, knownIds }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (name: string, token: string) => void
  /** Closed after a creation with an unknown outcome: the list may hold a new token. */
  onUncertain: () => void
  /** Ids of the own tokens listed before (a namesake among them is not the new one); `null` when not loaded. */
  knownIds: readonly string[] | null
}) {
  const i18n = useI18n()
  const toast = useToast()
  // A token may have been created (no trustworthy answer): 「创建」 stays locked until 「核对」 finds none.
  // Kept while the dialog is closed (it stays mounted), so reopening it stays locked.
  const [held, setHeld] = useHeldWrite<{ name: string; since: number; error: unknown; action: 'create'; knownIds: readonly string[] | null; text?: string }>('account')
  const [checking, setChecking] = useState(false)
  const [name, setName] = useState('')
  const [days, setDays] = useState(String(TOKEN_EXPIRY_DAYS[1]))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (open) { setName(''); setError(''); setDays(String(TOKEN_EXPIRY_DAYS[1])) } }, [open])

  const submit = async () => {
    const problem = tokenNameProblem(name)
    if (problem) { setError(problem === 'empty' ? i18n.t('请输入令牌名称。') : i18n.t('名称最多 128 个字符。')); return }
    if (held) return
    setBusy(true)
    // Read right before the create: a namesake missed here would keep 「核对」 from ever unlocking.
    const listed = await listOwnTokens()
    const before = listed.ok ? listed.data.map(token => token.id) : knownIds
    const since = Date.now()
    const result = await createOwnToken({ name: name.trim(), expiresAt: tokenExpiresAt(Number(days)) })
    setBusy(false)
    if (!result.ok) {
      const failure = authFailureAsError(result)
      if (tokenCreateUnknown(failure)) { setError(''); setHeld({ name: name.trim(), since, error: failure, action: 'create', knownIds: before }); return }
      setError(authErrorMessage(result, i18n.t, 'tokens')); return
    }
    // A success without a token (lost or unreadable body): it may have been created.
    if (typeof result.data?.token !== 'string' || !result.data.token) {
      setError(''); setHeld({ name: name.trim(), since, error: tokenCreateMissingSecret(i18n.t('Host 没有返回令牌。请在列表里确认后重新签发。')), action: 'create', knownIds: before }); return
    }
    onOpenChange(false)
    onCreated(result.data.record?.name ?? name.trim(), result.data.token)
  }

  // Read-only: lists the own tokens; never creates again.
  const check = async () => {
    if (!held || checking) return
    setChecking(true)
    // The raw reply: a reply without a token list decides nothing.
    const list = await readOwnTokenList()
    setChecking(false)
    const tokens = list.ok ? tokenListOf(list.data) : null
    // Applies only to the hold this check started from (a newer one is left alone).
    if (!tokens) { setHeld(current => current === held ? { ...held, text: i18n.t('核对失败：没有读到令牌列表，请稍后再核对。') } : current); return }
    const result = tokenCreateCheck(tokens, held, i18n.locale)
    if (result.issued || !result.settled) setHeld(current => current === held ? { ...held, text: result.text } : current)
    else {
      setHeld(current => current === held ? null : current)
      toast.info(result.text)
    }
  }
  const changeOpen = (next: boolean) => {
    if (!next && busy) return
    if (!next && held) onUncertain()
    onOpenChange(next)
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogContent className="max-w-md">
      <form noValidate onSubmit={event => { event.preventDefault(); void submit() }} className="grid gap-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><UserCog className="h-4 w-4" aria-hidden="true" />{i18n.t('新建 API 令牌')}</DialogTitle>
          <DialogDescription>{i18n.t('令牌拥有与你相同的权限。用途写清楚，方便以后吊销。')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <label htmlFor="account-token-name" className="block text-sm font-medium">{i18n.t('名称')}</label>
          <Input id="account-token-name" value={name} maxLength={128} disabled={busy} placeholder={i18n.t('例如：部署脚本')}
            onChange={event => { setName(event.target.value); setError('') }} />
        </div>
        <div className="space-y-2">
          <label htmlFor="account-token-expiry" className="block text-sm font-medium">{i18n.t('有效期')}</label>
          <SelectField id="account-token-expiry" value={days} disabled={busy} onValueChange={setDays}
            options={TOKEN_EXPIRY_DAYS.map(value => ({ value: String(value), label: value > 0 ? i18n.t('{0} 天', [value]) : i18n.t('永不过期') }))} />
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {held ? <StatusState compact kind="unknown" error={held.error} onVerify={() => void check()}
          description={held.text ?? i18n.t('创建请求已发出，但没有收到可信的答复，令牌可能已经创建。令牌只显示一次，请先核对，不要直接重新创建。')} /> : null}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => changeOpen(false)}>{held ? i18n.t('关闭') : i18n.t('取消')}</Button>
          <Button type="submit" variant="primary" disabled={busy || held !== null}>{busy ? i18n.t('创建中…') : i18n.t('创建')}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
