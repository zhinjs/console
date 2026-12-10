import { LanguageSelect } from '../components/LanguageSelect'
import { useI18n } from '../i18n'
import { useState, useCallback, useEffect, useMemo } from 'react'
import { Trash2, ShieldCheck, Eye, EyeOff, ArrowLeft, UserPlus } from 'lucide-react'
import { Input } from '../components/ui/input'
import { Button } from '../components/ui/button'
import { Checkbox } from '../components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select'
import {
  clearRuntimeToken, getSavedLogin, getStoredApiBase, listSavedLogins, normalizeApiBase,
  removeSavedLogin, setApiBase, setToken, stripApiBaseUrlFromQuery, touchSavedLogin,
  upsertSavedLogin, verifyAndStoreCredentials,
} from '../utils/auth'
import './login.css'

interface LoginPageProps {
  onSuccess: () => void
  /** Only the Host address may be prefilled from a URL. */
  initialApiBase?: string | null
}

function stripBearerPrefix(raw: string): string {
  return raw.trim().replace(/^Bearer\s+/i, '')
}

async function probeSetupRequired(
  base: string,
  bootstrapToken: string,
): Promise<{ setupRequired: boolean; error?: string }> {
  try {
    const res = await fetch(`${base}/api/system/status`, {
      headers: { Authorization: `Bearer ${bootstrapToken}` },
      signal: AbortSignal.timeout(8_000),
    })
    if (res.status !== 403) return { setupRequired: false }
    const payload = (await res.json().catch(() => null)) as
      | { code?: unknown; error?: unknown }
      | null
    const errorText = typeof payload?.error === 'string' ? payload.error.trim() : ''
    const isSetupRequired =
      payload?.code === 'setup_required' || errorText.includes('初始化令牌')
    return {
      setupRequired: isSetupRequired,
      error: errorText || undefined,
    }
  } catch {
    return { setupRequired: false }
  }
}

export default function LoginPage({ onSuccess, initialApiBase }: LoginPageProps) {
  const i18n = useI18n()
  const [savedLogins, setSavedLogins] = useState(() => listSavedLogins())
  const [apiBase, setApiBaseValue] = useState(() => initialApiBase || getStoredApiBase() || 'http://localhost:8086')
  const [token, setTokenValue] = useState('')
  const [remember, setRemember] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [setupMode, setSetupMode] = useState(false)
  const [setupUsername, setSetupUsername] = useState('admin')
  const [setupPassword, setSetupPassword] = useState('')
  const [showSetupPassword, setShowSetupPassword] = useState(false)

  const selectedSavedBase = useMemo(() => {
    const normalized = normalizeApiBase(apiBase)
    return savedLogins.some(saved => normalizeApiBase(saved.apiBase) === normalized) ? normalized : ''
  }, [apiBase, savedLogins])

  const applySavedLogin = useCallback((base: string) => {
    const saved = getSavedLogin(base)
    if (!saved) return
    setApiBaseValue(saved.apiBase)
    setTokenValue(saved.token)
    setShowToken(false)
    setSetupMode(false)
    setError('')
  }, [])

  const handleLogin = useCallback(async () => {
    if (loading) return
    setLoading(true)
    setError('')
    const result = await verifyAndStoreCredentials(apiBase, token, i18n.locale, remember)
    if (result.ok) {
      if (remember) upsertSavedLogin(apiBase, token)
      else touchSavedLogin(apiBase)
      setSavedLogins(listSavedLogins())
      setShowToken(false)
      onSuccess()
      setLoading(false)
      return
    }
    if (result.status === 403) {
      const base = normalizeApiBase(apiBase)
      const trimmedToken = stripBearerPrefix(token)
      const probe = await probeSetupRequired(base, trimmedToken)
      if (probe.setupRequired) {
        setSetupMode(true)
        setSetupPassword('')
        setShowSetupPassword(false)
        setError('')
        setLoading(false)
        return
      }
      setError(probe.error || result.message)
    } else {
      setError(result.message)
    }
    setLoading(false)
  }, [token, apiBase, remember, onSuccess, i18n, loading])

  const handleSetupOwner = useCallback(async () => {
    if (loading) return
    const trimmedUsername = setupUsername.trim()
    if (!trimmedUsername) {
      setError(i18n.t('请输入用户名'))
      return
    }
    if (setupPassword.length < 8) {
      setError(i18n.t('密码至少需要 8 位字符'))
      return
    }
    const base = normalizeApiBase(apiBase)
    const bootstrapToken = stripBearerPrefix(token)
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${base}/api/auth/setup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bootstrapToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username: trimmedUsername, password: setupPassword }),
        signal: AbortSignal.timeout(10_000),
      })
      const payload = (await res.json().catch(() => null)) as
        | { data?: { token?: unknown }; token?: unknown; error?: unknown }
        | null
      if (res.status === 201 || res.status === 200) {
        const ownerToken =
          typeof payload?.data?.token === 'string'
            ? payload.data.token.trim()
            : typeof payload?.token === 'string'
              ? payload.token.trim()
              : ''
        if (!ownerToken) {
          setError(i18n.t('所有者账号已创建，但未返回登录凭证，请使用新令牌登录。'))
          return
        }
        clearRuntimeToken()
        setApiBase(base)
        setToken(ownerToken, remember)
        stripApiBaseUrlFromQuery()
        if (remember) upsertSavedLogin(base, ownerToken)
        else touchSavedLogin(base)
        setSavedLogins(listSavedLogins())
        setShowToken(false)
        setShowSetupPassword(false)
        setSetupPassword('')
        setSetupMode(false)
        onSuccess()
        return
      }
      const serverError = typeof payload?.error === 'string' ? payload.error.trim() : ''
      setError(serverError || i18n.t('创建所有者失败 (HTTP {0})', [res.status]))
    } catch {
      setError(i18n.t('无法连接到 API，请检查 Base URL 与网络'))
    } finally {
      setLoading(false)
    }
  }, [loading, setupUsername, setupPassword, apiBase, token, remember, onSuccess, i18n])

  const handleExitSetup = useCallback(() => {
    setSetupMode(false)
    setSetupPassword('')
    setShowSetupPassword(false)
    setError('')
  }, [])

  const handleRemoveSaved = useCallback(() => {
    if (!selectedSavedBase) return
    removeSavedLogin(selectedSavedBase)
    setSavedLogins(listSavedLogins())
    setTokenValue('')
    setShowToken(false)
  }, [selectedSavedBase])

  useEffect(() => { if (initialApiBase) setApiBaseValue(initialApiBase) }, [initialApiBase])
  useEffect(() => {
    const saved = getSavedLogin(initialApiBase || getStoredApiBase() || apiBase)
    if (saved) setTokenValue(saved.token)
  }, [initialApiBase])

  return <div className="console-login">
    <div className="console-login-layout">
      <section className="console-login-intro">
        <div className="console-login-brand"><span className="console-login-mark" aria-hidden="true">Z</span><span>Zhin Console</span></div>
        <h1>{i18n.t('连接你的机器人')}</h1>
        <p>{i18n.t('连接运行 Zhin 的设备，管理会话、账号和任务。')}</p>
        <div className="console-login-notes"><ShieldCheck aria-hidden="true" /><span>{i18n.t('令牌用于验证你的访问权限。')}</span></div>
      </section>
      <section className="console-login-panel" aria-label={setupMode ? i18n.t('初始化首个所有者账号') : i18n.t('连接设置')}>
        <div className="console-login-panel-head"><LanguageSelect /></div>
        {setupMode ? (
          <form className="console-login-form" onSubmit={event => { event.preventDefault(); void handleSetupOwner() }}>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <UserPlus className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{i18n.t('初始化首个所有者账号')}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {i18n.t('检测到初始化令牌，请创建首个所有者账号以完成配置并自动登录。')}
              </p>
              <p className="truncate font-mono text-[11px] text-muted-foreground/90" title={normalizeApiBase(apiBase)}>
                {normalizeApiBase(apiBase)}
              </p>
            </div>
            <label className="console-login-field" htmlFor="console-setup-username">
              <span>{i18n.t('所有者用户名')}</span>
              <Input
                id="console-setup-username"
                type="text"
                required
                disabled={loading}
                autoComplete="username"
                spellCheck={false}
                aria-label={i18n.t('所有者用户名')}
                value={setupUsername}
                placeholder="admin"
                onChange={event => { setSetupUsername(event.target.value); setError('') }}
              />
            </label>
            <div className="console-login-field">
              <label htmlFor="console-setup-password">{i18n.t('登录密码')}</label>
              <div className="console-login-token">
                <Input
                  id="console-setup-password"
                  type={showSetupPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  disabled={loading}
                  autoComplete="new-password"
                  spellCheck={false}
                  aria-label={i18n.t('登录密码')}
                  value={setupPassword}
                  placeholder={i18n.t('至少 8 位字符')}
                  autoFocus
                  onChange={event => { setSetupPassword(event.target.value); setError('') }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={loading}
                  aria-pressed={showSetupPassword}
                  aria-label={i18n.t(showSetupPassword ? '隐藏密码' : '显示密码')}
                  onClick={() => setShowSetupPassword(visible => !visible)}
                >
                  {showSetupPassword ? <EyeOff /> : <Eye />}
                </Button>
              </div>
              <small>{i18n.t('密码长度至少 8 位，创建后将自动登录控制台。')}</small>
            </div>
            {error && <p className="console-login-error" role="alert">{error}</p>}
            <label className="console-login-remember">
              <Checkbox checked={remember} disabled={loading} onCheckedChange={value => setRemember(value === true)} />
              <span>{i18n.t('记住此连接')}</span>
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={loading} onClick={handleExitSetup}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {i18n.t('返回')}
              </Button>
              <Button type="submit" className="flex-1" disabled={loading}>
                {loading ? i18n.t('创建中...') : i18n.t('创建所有者并登录')}
              </Button>
            </div>
          </form>
        ) : (
          <form className="console-login-form" onSubmit={event => { event.preventDefault(); void handleLogin() }}>
            {savedLogins.length > 0 && <div className="console-login-field">
              <span>{i18n.t('已保存的连接')}</span>
              <div className="console-login-saved">
                <Select value={selectedSavedBase || undefined} onValueChange={applySavedLogin} disabled={loading}>
                  <SelectTrigger aria-label={i18n.t('已保存的连接')}><SelectValue placeholder={i18n.t('选择 Host 快速填入…')} /></SelectTrigger>
                  <SelectContent>{savedLogins.map(saved => <SelectItem key={saved.apiBase} value={normalizeApiBase(saved.apiBase)}>{saved.apiBase}</SelectItem>)}</SelectContent>
                </Select>
                <Button type="button" variant="outline" size="icon" disabled={loading || !selectedSavedBase} onClick={handleRemoveSaved} title={i18n.t('删除此保存')} aria-label={i18n.t('删除此保存')}><Trash2 /></Button>
              </div>
            </div>}
            <label className="console-login-field" htmlFor="console-login-address">
              <span>{i18n.t('Host 地址')}</span>
              <Input id="console-login-address" type="url" required disabled={loading} autoComplete="url" spellCheck={false}
                aria-label="API Base URL" placeholder="http://localhost:8086" value={apiBase}
                onChange={event => { setApiBaseValue(event.target.value); setError('') }} />
              <small>{i18n.t('填写机器人启动日志中的地址。')}</small>
            </label>
            <div className="console-login-field">
              <label htmlFor="console-login-token">{i18n.t('访问令牌')}</label>
              <div className="console-login-token">
                <Input id="console-login-token" type={showToken ? 'text' : 'password'} required disabled={loading} autoComplete="off" spellCheck={false}
                  aria-label="API Token" value={token} placeholder={i18n.t('请输入 Token')}
                  onChange={event => { setTokenValue(event.target.value); setError('') }} autoFocus={savedLogins.length === 0} />
                <Button type="button" variant="ghost" size="icon" disabled={loading} aria-pressed={showToken}
                  aria-label={i18n.t(showToken ? '隐藏令牌' : '显示令牌')} onClick={() => setShowToken(visible => !visible)}>{showToken ? <EyeOff /> : <Eye />}</Button>
              </div>
            </div>
            {error && <p className="console-login-error" role="alert">{error}</p>}
            <label className="console-login-remember"><Checkbox checked={remember} disabled={loading} onCheckedChange={value => setRemember(value === true)} /><span>{i18n.t('记住此连接')}</span></label>
            {!remember && <p className="console-login-session-note">{i18n.t('访问令牌仅保留在本次浏览器会话。')}</p>}
            <Button type="submit" disabled={loading}>{loading ? i18n.t('验证中...') : selectedSavedBase && token ? i18n.t('快速连接') : i18n.t('连接')}</Button>
            <details className="console-login-help"><summary>{i18n.t('无法连接？')}</summary><p>{i18n.t('填写 Bot 启动日志中的 Host 地址。使用本地地址时，请确保 Host 的 corsOrigins 允许当前 Console 来源。')}</p></details>
          </form>
        )}
      </section>
    </div>
  </div>
}
