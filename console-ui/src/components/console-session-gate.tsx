import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useI18n } from '../i18n'
import { useConsoleSession } from '../hooks/use-console-session'
import { loadConsoleSession } from '../utils/console-auth-api'
import { sessionView } from '../utils/console-auth-model.mjs'
import { getConsoleSession, requestSetup, resetConsoleSession, type ConsoleSessionState } from '../utils/console-session.mjs'
import { notifyAuthRequired } from '../utils/auth'
import { beginOnboarding, hydrateLocalOnboarding } from '../utils/onboarding-store'
import { CONSOLE_PATHS } from '../console-routes.mjs'
import { lazyPage } from '../lazy-page'
import { PageErrorBoundary } from './page-error-boundary'
import type { SetupWizardProps } from '../pages/setup/setup-wizard'

// Only a Host without an owner needs it.
const SetupWizard = lazyPage<SetupWizardProps>(() => import('../pages/setup/setup-wizard'))

const viewOf = (session: ConsoleSessionState) => session.legacy || !session.me ? 'shell' : sessionView(session.me)
const shellShows = (session: ConsoleSessionState) => viewOf(session) === 'shell' && !session.setupRequested

/**
 * Reads `/auth/me` before the shell mounts (ADR 0049 §5): permissions feed navigation, a
 * bootstrap token opens the setup wizard, a rejected credential returns to sign-in.
 * Hosts without `/auth/*` and unreachable Hosts render the shell unrestricted, as before.
 */
export function ConsoleSessionGate({ children, prepare, onSession, onReady }: {
  children: ReactNode
  /**
   * Downloads the code `children` render; must not reject. Waited for here because React holds a loading
   * state shown by Suspense for 300 ms, even when the code arrives right after.
   */
  prepare?: () => Promise<unknown>
  /** Called once the permissions are known and `children` will render, maybe before their code is here. */
  onSession?: () => void
  /** Called when the code is here too; `children` render for the first time once it is done. */
  onReady?: () => void | Promise<void>
}) {
  const i18n = useI18n()
  const navigate = useNavigate()
  const session = useConsoleSession()
  const [loading, setLoading] = useState(true)
  const [prepared, setPrepared] = useState(!prepare)

  useEffect(() => {
    let active = true
    resetConsoleSession()
    hydrateLocalOnboarding()
    const loaded = loadConsoleSession().then(() => {
      if (!active) return
      setLoading(false)
      if (shellShows(getConsoleSession())) onSession?.()
    })
    void Promise.all([loaded, prepare?.()]).then(async () => {
      if (active && shellShows(getConsoleSession())) await onReady?.()
    }).catch((error: unknown) => {
      console.error('[console] start-up step failed:', error)
    }).then(() => { if (active) setPrepared(true) })
    return () => { active = false }
  }, [])

  const view = viewOf(session)

  useEffect(() => {
    if (!loading && view === 'signed-out') notifyAuthRequired()
  }, [loading, view])

  if (loading) {
    return <div className="flex items-center justify-center h-screen bg-background" role="status">
      <p className="text-sm text-muted-foreground">{i18n.t('正在确认登录身份…')}</p>
    </div>
  }
  if (view === 'signed-out') return null
  if (view === 'setup' || session.setupRequested) {
    return <PageErrorBoundary>
      <SetupWizard
        onCancel={session.setupRequested && view !== 'setup' ? () => requestSetup(false) : undefined}
        onComplete={() => {
          beginOnboarding()
          requestSetup(false)
          navigate(CONSOLE_PATHS.onboarding)
        }} />
    </PageErrorBoundary>
  }
  if (!prepared) {
    return <div className="flex items-center justify-center h-screen bg-background" role="status">
      <p className="text-sm text-muted-foreground">{i18n.t('加载中…')}</p>
    </div>
  }
  return <>{children}</>
}
