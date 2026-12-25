import { useI18n } from '../../i18n'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Plus, Pencil, KeyRound, LogIn, Unplug, Trash2, Activity, Eye, EyeOff } from 'lucide-react'
import { Button, Card, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, ErrorAlert, Input, SelectField, useConfirm } from '@zhin.js/ui'
import { SupportLabel, SupportNotice, supportLabel } from './SupportInfo'
import { accountFailureDetails, accountHasModels, driverLabel, effectiveAuthMethod, isEnvApiKeyReference, oauthCallbackProblem, serviceDriver } from './model.mjs'
import {
  driverKey,
  canReferenceEnvironment,
  connectionTestError,
  supportsConnectionTest,
  accountEnvironmentVariable,
  describeLastCall,
  describeProbe,
  type Account,
  type AccountStatus,
  type ObjectValue,
  type ProbeResult,
} from './model.mjs'
import { SchemaFields } from './SchemaFields'
import { useToast } from '../../components/toast'
import type { InferenceManagement, InferenceSource } from './useInferenceManagement'

type Translate = ReturnType<typeof useI18n>['t']
function accountStatusLabel(status: AccountStatus | undefined, t: Translate, hasModels = true): string {
  // An env:// Host account gets its credential record on first use (#1250 ai-account-status-stale).
  if (status?.environment === 'present') return t('环境变量就绪（待首次使用）')
  if (status?.environment === 'missing') return t('环境变量未设置')
  if (status?.status === 'ready' && status.retryAt !== undefined) return t('认证限流')
  if (status?.status === 'uncertain' && status.failure) {
    if (status.failure.kind === 'temporary-response') return t('认证服务暂时不可用')
    if (status.failure.kind === 'transport-unknown') return t('结果待确认')
    return t('认证响应异常')
  }
  switch (status?.status) {
    // Usable, but nothing to pick in 用途 until a model is added under it.
    case 'ready': return hasModels ? t('可用') : t('可用 · 还没有模型')
    case 'authenticated': return t('待完成准备')
    case 'not-authorized': return t('未授权')
    case 'disconnected': return t('已断开')
    case 'reauthorize': return t('需重新登录')
    case 'uncertain': return t('结果待确认')
    case 'exchange-pending': return t('授权处理中')
    default: return t('状态未知')
  }
}
/** DOM id of an account row, so a `?account=` link can bring it into view. */
function accountRowId(id: string): string {
  return `inference-account-${encodeURIComponent(id)}`
}
export function Accounts({ management: m, focusAccount, onAddModel }: { management: InferenceManagement; focusAccount?: string; onAddModel?: (accountId: string) => void }) {
  const i18n = useI18n()
  const focused = focusAccount && Object.hasOwn(m.view!.accounts, focusAccount) ? focusAccount : undefined
  useEffect(() => {
    if (focused) globalThis.document?.getElementById(accountRowId(focused))?.scrollIntoView?.({ block: 'center' })
  }, [focused])
  const view = m.view!,
    [editing, setEditing] = useState<{
      account?: Account
      replacement?: boolean
      source: InferenceSource
    } | null>(null),
    [credential, setCredential] = useState<{ account: Account; source: InferenceSource } | null>(null),
    [tests, setTests] = useState<Record<string, ProbeResult>>({})
  const [login, setLogin] = useState<{
    account: Account
    source: InferenceSource
    challenge: { loginId: string; authorizationUrl: string; redirectUri: string }
  } | null>(null)
  const [callback, setCallback] = useState(''),
    [callbackChecked, setCallbackChecked] = useState(false),
    [clientSecret, setClientSecret] = useState('')
  const { confirm, ConfirmDialog: dialog } = useConfirm()
  const toast = useToast()
  const callbackProblem = login && callbackChecked ? oauthCallbackProblem(callback, login.challenge.redirectUri) : null
  const callbackError = callbackProblem === 'empty' ? i18n.t("请粘贴授权后浏览器地址栏里的完整网址。")
    : callbackProblem === 'not-url' ? i18n.t("这不是一个完整的网址：请从浏览器地址栏复制，以 http:// 或 https:// 开头。")
      : callbackProblem === 'other-address' ? i18n.t("这不是本次登录的回调地址：网址应以 {0} 开头。", [login?.challenge.redirectUri ?? ''])
        : callbackProblem === 'no-code' ? i18n.t("网址里没有授权码（code=…）：请在授权完成、浏览器跳转之后再复制地址栏。")
          : null
  // Writes (including tests, logins and disconnects) need `agent.configure`; without it they stay visible but disabled.
  const disabled = !m.canConfigure || m.busy || !!m.pending
  async function disconnect(account: Account) {
    if (
      await confirm({
        title: i18n.t("断开 {0}？", [account.label ?? account.id]),
        description: i18n.t("在途模型请求将取消；账号和模型配置保留。"),
        variant: 'destructive',
      })
    )
      await m.action(
        '/disconnect',
        {
          accountId: account.id,
          expectedRevision: view.statuses[account.id].revision,
        },
        undefined,
        (message) => toast.error(message)
      )
  }
  async function remove(account: Account) {
    const profiles = Object.values(view.profiles).filter(
      (profile) => profile.accountId === account.id
    )
    if (profiles.length) {
      const message = i18n.t("请先在模型中删除或调整该账号关联的模型，再删除账号。")
      m.setError(message)
      toast.error(message)
      return
    }
    const source = m.source ?? undefined
    if (
      await confirm({
        title: i18n.t("删除 {0}？", [account.label ?? account.id]),
        description: i18n.t("删除后重新新增不会继承原账号身份。"),
        variant: 'destructive',
      })
      && await m.savePlan(
        { version: 1, remove: { accounts: [account.id] } },
        { source, onError: (message) => toast.error(message) }
      )
    )
      toast.success(i18n.t("已删除 {0}", [account.label ?? account.id]))
  }
  async function test(account: Account) {
    if (!Object.values(view.profiles).some((profile) => profile.accountId === account.id)) {
      const message = i18n.t("该账号还没有模型配置，无法测试连接。")
      m.setError(message)
      toast.error(message)
      return
    }
    const tested = await m.action<{ result: ProbeResult }>(
      '/account/test',
      { accountId: account.id },
      connectionTestError,
      (message) => toast.error(message)
    )
    if (tested) setTests((previous) => ({ ...previous, [account.id]: tested.result }))
  }
  /** Saves the key (or OAuth client secret); a key other than the stored one replaces it only after a confirmation. */
  async function saveCredential({ account, source }: { account: Account; source: InferenceSource }, secret: string) {
    let code: string | undefined
    const submit = (path: string, material: Record<string, unknown>) => {
      code = undefined
      return m.save(path, {
        accountId: account.id,
        expectedRevision: source.view.statuses[account.id].revision,
        ...material,
      }, { source, onError: (_message, failure) => { code = failure } })
    }
    if (account.authentication.method === 'oauth') return submit('/client/prepare', { clientSecret: secret })
    if (await submit('/key/prepare', { key: secret })) return true
    if (code !== 'identity-change') return false
    m.setError('')
    if (!await confirm({
      title: i18n.t("更换 {0} 的密钥？", [account.label ?? account.id]),
      description: i18n.t("这个密钥和账号原来的不同。更换后，用这个账号的模型会改用新密钥，原来的密钥不再保留。"),
      confirmLabel: i18n.t("更换密钥"),
    })) {
      m.setError(i18n.t("没有更换，仍使用原来的密钥。"))
      return false
    }
    if (await submit('/key/prepare', { key: secret, replace: true })) {
      toast.success(i18n.t("已更换 {0} 的密钥", [account.label ?? account.id]))
      return true
    }
    // A Host from before `replace` refuses the field, or the key again.
    if (code === 'identity-change' || code === 'invalid-input')
      m.setError(i18n.t("这个 Host 版本还不能更换密钥：请升级 Zhin，或用「新增替代账号」填写新密钥。"))
    return false
  }
  async function begin(account: Account) {
    const challenge = await m.action<{
      loginId: string
      authorizationUrl: string
      redirectUri: string
    }>('/login/begin', { accountId: account.id }, undefined, (message) => toast.error(message))
    if (challenge) {
      setLogin({ account, challenge, source: m.source! })
      setCallback('')
    }
  }
  return (
    <div className="space-y-4">
      {dialog}
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{i18n.t("账号", undefined, 'plural')}</h3>
        <Button onClick={() => setEditing({ source: m.source! })} disabled={disabled}>
          <Plus />
          {i18n.t("新增账号")}
        </Button>
      </div>
      {focusAccount && !focused ? (
        <p role="status" className="text-sm text-muted-foreground">
          {i18n.t("链接指向的账号不在这里：它可能已被删除，或属于另一个模型管理身份。")}
        </p>
      ) : null}
      {!Object.keys(view.accounts).length ? (
        <Card className="p-8 text-center text-muted-foreground">
          {i18n.t("添加一个模型账号，开始配置模型。")}
        </Card>
      ) : (
        <div className="console-card divide-y overflow-hidden">
          {Object.values(view.accounts).map((account) => {
            const service = view.services[account.serviceId],
              status = view.statuses[account.id],
              hasModels = accountHasModels(view, account.id),
              failureDetails = accountFailureDetails(status?.status === 'uncertain' ? status.failure : undefined, i18n.locale)
            return (
              <div
                key={account.id}
                id={accountRowId(account.id)}
                aria-current={account.id === focused ? 'true' : undefined}
                className={`flex flex-wrap items-center justify-between gap-4 p-4${account.id === focused ? ' bg-accent' : ''}`}
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    <SupportLabel
                      label={account.label ?? account.id}
                      support={serviceDriver(view, account.serviceId)?.support}
                    />
                  </p>
                  <p className="text-sm text-muted-foreground break-all">
                    {service.label ?? service.driver.id} ·{' '}
                    {accountStatusLabel(status, i18n.t, hasModels)}
                  </p>
                  {failureDetails ? (
                    <details className="text-sm text-muted-foreground">
                      <summary className="cursor-pointer py-3 sm:py-1">{i18n.t("查看详情")}</summary>
                      {failureDetails.map(line => <p key={line} className="break-all">{line}</p>)}
                    </details>
                  ) : null}
                  {tests[account.id] ? (
                    <p
                      className={`text-sm ${tests[account.id]!.status === 'ok' ? 'text-muted-foreground' : 'text-destructive'}`}
                      role="status"
                    >
                      {describeProbe(tests[account.id]!, i18n.locale)}
                    </p>
                  ) : status?.lastCall ? (
                    <p className="text-sm text-muted-foreground">{describeLastCall(status.lastCall, i18n.locale)}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!hasModels && onAddModel ? (
                    <Button variant="secondary" size="sm" onClick={() => onAddModel(account.id)} disabled={disabled}>
                      <Plus />
                      {i18n.t("添加模型")}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing({ account, source: m.source! })}
                    disabled={disabled}
                  >
                    <Pencil />
                    {i18n.t("编辑")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing({ account, replacement: true, source: m.source! })}
                    disabled={disabled}
                  >
                    {i18n.t("新增替代账号")}
                  </Button>
                  {supportsConnectionTest(view) && Object.values(view.profiles).some((profile) => profile.accountId === account.id) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void test(account)}
                      disabled={disabled}
                    >
                      <Activity />
                      {i18n.t("测试连接")}
                    </Button>
                  ) : null}
                  {account.authentication.method === 'api-key' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setCredential({ account, source: m.source! })}
                      disabled={disabled}
                    >
                      <KeyRound />
                      {i18n.t("设置密钥")}
                    </Button>
                  ) : null}
                  {account.authentication.method === 'oauth' && view.hostAdministrator ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={disabled}
                        onClick={() => void begin(account)}
                      >
                        <LogIn />
                        {i18n.t("登录")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => setCredential({ account, source: m.source! })}
                      >
                        {i18n.t("客户端凭据")}
                      </Button>
                      {status?.preparation === 'required' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={disabled}
                          onClick={() =>
                            void m.action(
                              '/login/prepare',
                              {
                                accountId: account.id,
                                expectedRevision: status.revision,
                              },
                              undefined,
                              (message) => toast.error(message)
                            )
                          }
                        >
                          {i18n.t("完成准备")}
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  {account.authentication.method !== 'none' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => void disconnect(account)}
                    >
                      <Unplug />
                      {i18n.t("断开")}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={i18n.t("删除 {0}", [account.label ?? account.id])}
                    disabled={disabled}
                    onClick={() => void remove(account)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing?.replacement ? i18n.t("新增替代账号") : editing?.account ? i18n.t("编辑账号") : i18n.t("新增账号")}
            </DialogTitle>
            <DialogDescription>
              {editing?.replacement
                ? i18n.t("创建独立账号；原账号保留，模型需明确重新配置。")
                : editing?.account
                ? i18n.t("连接身份变化时，请新增替代账号。")
                : i18n.t("保存配置后再登录或设置密钥。")}
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <AccountForm
              key={`${editing.account?.id ?? 'new'}:${editing.replacement ?? false}`}
              account={editing.account}
              replacement={editing.replacement}
              source={editing.source}
              showNotice={!credential && !login}
              management={m}
              onSaved={(name) => {
                setEditing(null)
                toast.success(i18n.t("已保存 {0}", [name]))
              }}
              onKeyFailed={() => {
                setEditing(null)
                toast.error(i18n.t("账号已创建，但密钥写入失败，请在账号卡片点「设置密钥」重试。"))
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!credential}
        onOpenChange={(open) => {
          if (!open) {
            setCredential(null)
            setClientSecret('')
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {credential?.account.authentication.method === 'oauth' ? i18n.t("客户端凭据") : i18n.t("设置 API Key")}
            </DialogTitle>
            <DialogDescription>{credential?.account.label ?? credential?.account.id}</DialogDescription>
          </DialogHeader>
          {m.error ? <ErrorAlert error={m.error} /> : null}
          {credential && !login ? (
            <SupportNotice support={serviceDriver(credential.source.view, credential.account.serviceId)?.support} />
          ) : null}
          {credential?.account.authentication.source ? (
            <div className="space-y-3 text-sm">
              <p>
                {i18n.t("此账号的密钥来自 Host 环境变量 {0}，不能在 Console 中改写。", [
                  accountEnvironmentVariable(credential.account) ?? credential.account.authentication.source,
                ])}
              </p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {supportsConnectionTest(credential.source.view) ? (
                  <li>{i18n.t("在 Host 上设置该变量后点「测试连接」，成功即完成激活。")}</li>
                ) : (
                  <li>{i18n.t("在 Host 上设置该变量后重启 Host；首次使用时生效。")}</li>
                )}
                <li>{i18n.t("要改用另一个变量，请 Host 管理员在本机运行 zhin ai account rename-env。")}</li>
                <li>{i18n.t("或新增替代账号，直接填写密钥。")}</li>
              </ul>
              <div className="flex flex-wrap gap-2">
                {supportsConnectionTest(credential.source.view) ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={disabled}
                    onClick={() => {
                      const account = credential.account
                      setCredential(null)
                      void test(account)
                    }}
                  >
                    {i18n.t("测试连接")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => {
                    const target = credential
                    setCredential(null)
                    setEditing({ account: target.account, replacement: true, source: target.source })
                  }}
                >
                  {i18n.t("新增替代账号")}
                </Button>
              </div>
            </div>
          ) : (
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!credential) return
              const secret = clientSecret
              setClientSecret('')
              if (await saveCredential(credential, secret)) setCredential(null)
            }}
          >
            <label className="block space-y-2 text-sm">
              <span>
                {credential?.account.authentication.method === 'oauth' ? 'Client Secret' : 'API Key'}
              </span>
              <Input
                type="password"
                autoComplete="off"
                placeholder={credential && canReferenceEnvironment(credential.source.view) && credential.account.authentication.method === 'api-key'
                  ? i18n.t("API Key 或 ${ENV_VAR:-默认值}") : undefined}
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                required
              />
            </label>
            <Button type="submit" variant="primary" disabled={disabled}>
              {i18n.t("保存")}
            </Button>
          </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!login}
        onOpenChange={(open) => {
          if (!open) {
            setLogin(null)
            setCallback('')
            setCallbackChecked(false)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{i18n.t("登录 {0}", [login?.account.label ?? ''])}</DialogTitle>
            <DialogDescription>{i18n.t("在浏览器中授权后，浏览器会跳到下面的回调地址，并显示「无法访问此网站」之类的错误页：这是正常的。复制那一页地址栏里的完整网址，粘贴到这里。")}</DialogDescription>
          </DialogHeader>
          {m.error ? <ErrorAlert error={m.error} /> : null}
          {login ? (
            <SupportNotice support={serviceDriver(login.source.view, login.account.serviceId)?.support} />
          ) : null}
          {login ? (
            <form
              className="space-y-4"
              onSubmit={async (event) => {
                event.preventDefault()
                // A malformed paste is caught here, before the one-time login is spent on it.
                if (oauthCallbackProblem(callback, login.challenge.redirectUri)) { setCallbackChecked(true); return }
                const callbackUrl = callback
                setCallback('')
                setCallbackChecked(false)
                if (
                  await m.action('/login/complete', {
                    accountId: login.account.id,
                    loginId: login.challenge.loginId,
                    callbackUrl,
                  })
                ) {
                  setLogin(null)
                }
              }}
            >
              <Button asChild variant="secondary">
                <a href={login.challenge.authorizationUrl} target="_blank" rel="noreferrer">
                  {i18n.t("打开授权页面")}
                </a>
              </Button>
              <p className="text-sm text-muted-foreground break-all">
                {i18n.t("回调地址：")}{login.challenge.redirectUri}
              </p>
              <label className="block space-y-2 text-sm">
                <span>{i18n.t("最终回调地址")}</span>
                <Input
                  value={callback}
                  type="url"
                  autoComplete="off"
                  placeholder={`${login.challenge.redirectUri}?code=…`}
                  aria-invalid={callbackError ? true : undefined}
                  onChange={(event) => { setCallback(event.target.value); setCallbackChecked(false) }}
                  onBlur={() => { if (callback.trim()) setCallbackChecked(true) }}
                  required
                />
                {callbackError ? <span role="alert" className="block text-xs text-destructive">{callbackError}</span>
                  : <span className="block text-xs text-muted-foreground">{i18n.t("网址里带着一次性的授权码：提交后可以关掉那个标签页。")}</span>}
              </label>
              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={disabled}>
                  {i18n.t("完成登录")}
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={disabled}
                  onClick={async () => {
                    await m.action('/login/cancel', {
                      accountId: login.account.id,
                      loginId: login.challenge.loginId,
                    })
                    setLogin(null)
                    setCallback('')
                  }}
                >
                  {i18n.t("取消授权")}
                </Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
export function AccountForm({
  management: m,
  source,
  showNotice,
  account,
  replacement = false,
  onSaved,
  onKeyFailed,
}: {
  management: InferenceManagement
  source: InferenceSource
  showNotice: boolean
  account?: Account
  replacement?: boolean
  /** Called after a confirmed save with the saved account's name. */
  onSaved: (name: string) => void
  /** Called when the account was created but chaining /key/prepare failed, so the dialog closes without duplicating. */
  onKeyFailed?: () => void
}) {
  const i18n = useI18n()
  const view = source.view
  const originalService = account && view.services[account.serviceId]
  const updating = !!account && !replacement
  const [serviceId, setServiceId] = useState(updating ? account.serviceId : '')
  const [driverId, setDriverId] = useState(originalService ? driverKey(originalService.driver) : '')
  const [label, setLabel] = useState(
    account ? `${account.label ?? account.id}${replacement ? i18n.t("（新）") : ''}` : ''
  )
  const [optionsValid, setOptionsValid] = useState(true)
  const [options, setOptions] = useState<ObjectValue>(originalService?.options ?? {})
  const [method, setMethod] = useState(account?.authentication.method ?? '')
  const [authSource, setAuthSource] = useState(!replacement ? account?.authentication.source ?? '' : '')
  const [showKey, setShowKey] = useState(false)
  const [pendingKeyAccount, setPendingKeyAccount] = useState<{
    accountId: string
    name: string
    committed: InferenceSource
  } | null>(null)
  const pendingKeyRef = useRef('')
  const keyStepStartedRef = useRef(false)
  const service = view.services[serviceId]
  const driver = view.drivers.find(
    (value) => driverKey(value) === (service ? driverKey(service.driver) : driverId)
  )
  const canEditService = !service || service.ownerId === view.ownerId
  const methods =
    driver?.authentication.filter((value) => view.hostAdministrator || value !== 'oauth') ?? []
  // A new account whose service type offers one method starts with it (an existing account keeps its own).
  const authMethod = updating ? method : effectiveAuthMethod(method, methods)
  const trimmedAuthSource = authSource.trim()
  const isEnvInput = isEnvApiKeyReference(trimmedAuthSource) || trimmedAuthSource.startsWith('env://')
  const disabled = !m.canConfigure || m.busy || !!m.pending || !!pendingKeyAccount

  // Run step 2 (/key/prepare) on the fresh render after step 1 commits,
  // so `m.active()` reflects the updated revision epoch and reads the new account's revision.
  useEffect(() => {
    if (!pendingKeyAccount || m.busy || !m.source || keyStepStartedRef.current) return
    keyStepStartedRef.current = true
    const keySource = pendingKeyAccount.committed
    const expectedRevision =
      keySource.view.statuses[pendingKeyAccount.accountId]?.revision
      ?? keySource.view.accounts[pendingKeyAccount.accountId]?.revision
      ?? 0
    const secret = pendingKeyRef.current
    pendingKeyRef.current = ''
    void (async () => {
      const saved = await m.save(
        '/key/prepare',
        {
          accountId: pendingKeyAccount.accountId,
          expectedRevision,
          key: secret,
        },
        { source: keySource },
      )
      setPendingKeyAccount(null)
      setAuthSource('')
      if (saved) {
        onSaved(pendingKeyAccount.name)
      } else {
        m.setError(i18n.t("账号已创建，但密钥写入失败，请在账号卡片点「设置密钥」重试。"))
        onKeyFailed?.()
      }
    })()
  }, [pendingKeyAccount, m.busy, m.source]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!driver) return
    const targetService = serviceId || `service-${crypto.randomUUID()}`
    const targetAccount = updating ? account!.id : `account-${crypto.randomUUID()}`
    const envSource = !updating && authMethod === 'api-key' && isEnvInput ? trimmedAuthSource : ''
    const directKey = !updating && authMethod === 'api-key' && trimmedAuthSource && !isEnvInput ? trimmedAuthSource : ''
    const authentication = updating
      ? account!.authentication
      : { method: authMethod, ...(authMethod === 'api-key' && envSource ? { source: envSource } : {}) }
    const updateService = !service || (updating && canEditService)
    let committedReceived = false
    // `/key/prepare` needs the id the Host stored the account under, not the one the plan proposed.
    let savedAccount = targetAccount
    const saved = await m.savePlan({
      version: 1,
      ...(updateService
        ? {
            services: {
              [targetService]: {
                driver: {
                  id: driver.id,
                  owner: driver.owner,
                  contractVersion: driver.contractVersion,
                },
                options,
                models: service?.models ?? {},
                label: service?.label ?? driver.label,
              },
            },
          }
        : {}),
      accounts: { [targetAccount]: { service: targetService, label, auth: authentication } },
    }, {
      source,
      ...(directKey
        ? {
            onBindings: (bindings) => { savedAccount = bindings.accounts?.[targetAccount] ?? savedAccount },
            onCommitted: (committed) => {
              committedReceived = true
              pendingKeyRef.current = directKey
              keyStepStartedRef.current = false
              setPendingKeyAccount({
                accountId: savedAccount,
                name: label || targetAccount,
                committed,
              })
            },
          }
        : {}),
    })
    if (!saved) return
    if (!directKey) {
      onSaved(label || targetAccount)
      return
    }
    if (!committedReceived) {
      setAuthSource('')
      m.setError(i18n.t("账号已创建，但密钥写入失败，请在账号卡片点「设置密钥」重试。"))
      onKeyFailed?.()
    }
  }
  function chooseService(id: string) {
    setServiceId(id)
    setMethod('')
    setOptions(view.services[id]?.options ?? {})
  }
  return (
    <form onSubmit={(event) => void submit(event)}>
      <fieldset disabled={disabled} className="space-y-4">
        {m.error ? <ErrorAlert error={m.error} /> : null}
        {driver && showNotice ? <SupportNotice support={driver.support} /> : null}
        <label className="block space-y-2 text-sm">
          <span>{i18n.t("账号名称")}</span>
          <Input value={label} onChange={(event) => setLabel(event.target.value)} required />
        </label>
        <label className="block space-y-2 text-sm">
          <span>{i18n.t("服务")}</span>
          <SelectField
            disabled={updating}
            value={serviceId}
            onValueChange={chooseService}
            options={[
              { value: '', label: i18n.t("新增服务") },
              ...Object.values(view.services).map((value) => ({
                value: value.id,
                label: supportLabel(value.label ?? value.driver.id, serviceDriver(view, value.id)?.support),
              })),
            ]}
          />
          {!updating && !serviceId ? (
            <span className="block text-xs text-muted-foreground">{i18n.t("在这里新增服务，和「服务」页签的「添加服务」是一样的：建好后其他账号也能选用。")}</span>
          ) : null}
        </label>
        {!service ? (
          <label className="block space-y-2 text-sm">
            <span>{i18n.t("服务类型")}</span>
            <SelectField
              value={driverId}
              onValueChange={(value) => {
                setDriverId(value)
                setOptions({})
                setMethod('')
              }}
              options={[
                { value: '', label: i18n.t("选择服务类型") },
                ...view.drivers
                  .filter(
                    (value) =>
                      view.hostAdministrator ||
                      value.authentication.some((method) => method !== 'oauth')
                  )
                  .map((value) => ({
                    value: driverKey(value),
                    label: supportLabel(driverLabel(value, view.drivers), value.support),
                  })),
              ]}
            />
          </label>
        ) : null}
        {driver && ((updating && canEditService) || !service) ? (
          <section className="space-y-3">
            <h4 className="text-sm font-medium">{i18n.t("服务设置")}</h4>
            {updating &&
            Object.values(view.accounts).filter((value) => value.serviceId === service.id).length >
              1 ? (
              <p className="text-sm text-muted-foreground">
                {i18n.t("此服务设置也会应用于使用它的其他账号。")}
              </p>
            ) : null}
            <SchemaFields
              key={driverKey(driver)}
              schema={driver.serviceSchema}
              value={options}
              onChange={setOptions}
              onValidityChange={setOptionsValid}
            />
          </section>
        ) : null}
        {driver ? (
          <label className="block space-y-2 text-sm">
            <span>{i18n.t("认证方式")}</span>
            <SelectField
              disabled={updating}
              value={authMethod}
              onValueChange={setMethod}
              options={[
                { value: '', label: i18n.t("选择认证方式") },
                ...methods.map((value) => ({
                  value,
                  label:
                    { none: i18n.t("无需认证"), 'api-key': 'API Key', oauth: i18n.t("订阅登录") }[value] ?? value,
                })),
              ]}
            />
          </label>
        ) : null}
        {authMethod === 'api-key' && !updating ? (
          <label className="block space-y-2 text-sm">
            <span>{i18n.t("API Key（可选）")}</span>
            <div className="relative flex items-center">
              <Input
                type={isEnvInput || showKey ? 'text' : 'password'}
                className={isEnvInput ? 'font-mono' : 'pr-10 font-mono'}
                value={authSource}
                onChange={(event) => setAuthSource(event.target.value)}
                placeholder={canReferenceEnvironment(view)
                  ? i18n.t("粘贴密钥，或填写 env://*_API_KEY")
                  : i18n.t("粘贴 API Key")}
                autoComplete="off"
              />
              {!isEnvInput ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 h-8 w-8"
                  aria-label={showKey ? i18n.t("隐藏 API Key") : i18n.t("显示 API Key")}
                  onClick={() => setShowKey((prev) => !prev)}
                >
                  {showKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </Button>
              ) : null}
            </div>
            {canReferenceEnvironment(view) ? (
              <span className="block text-xs text-muted-foreground">
                {i18n.t("直接粘贴密钥会在保存账号后加密写入 Host，也可留空稍后在「设置密钥」里填写。")}{' '}
                {i18n.t("只能引用以 _API_KEY 结尾的变量。env:// 引用保存后不能在 Console 修改（首次调用或测试连接成功时激活）；要随时重设，请在「设置密钥」里填写 ${VAR:-}。")}
              </span>
            ) : (
              <span className="block text-xs text-muted-foreground">
                {i18n.t("直接粘贴密钥会在保存账号后加密写入 Host，也可留空稍后在「设置密钥」里填写。")}
              </span>
            )}
          </label>
        ) : authMethod === 'api-key' && updating && authSource ? (
          <label className="block space-y-2 text-sm">
            <span>{i18n.t("环境变量引用（可选）")}</span>
            <Input
              disabled={updating}
              value={authSource}
              onChange={(event) => setAuthSource(event.target.value)}
              placeholder="env://MODEL_API_KEY"
              autoComplete="off"
            />
          </label>
        ) : null}
        <Button type="submit" variant="primary" disabled={!optionsValid || !authMethod || !driver}>
          {i18n.t("保存")}
        </Button>
      </fieldset>
    </form>
  )
}
