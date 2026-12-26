import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@zhin.js/ui'
import { useI18n } from '../../i18n'
import { StatusState } from '../../components/StatusState'
import { endpointHref } from '../../console-routes.mjs'
import { RefreshOnAccountChange } from './adapter-account-cards'
import { ManagedAccountsProvider, ManagedAccountsStatus, useManagedAccounts } from './adapter-accounts'
import { accountStartStep } from './scope-overview-model.mjs'

export type StartDecision = 'start' | 'enabled' | 'unavailable'

interface StartAccountProps {
  adapter: string
  endpoint: string
  /** Re-reads the page's account list. */
  refresh: () => void
  onBusyChange: (busy: boolean) => void
  /**
   * What this request came to; null until the account directory answers. The page keeps it: a remount
   * (connection change, an account list that is empty for a moment) must not start the account again.
   */
  decision: StartDecision | null
  onDecide: (decision: StartDecision) => void
}

/**
 * Starts one account from a page that lists accounts of every adapter (/scope). The adapter's
 * account directory is read only now, so the start uses its current revision and the page does not
 * poll one directory per adapter. Shows the result, a migration consent, or where to go instead.
 * Mount it with a new `key` for every click.
 */
export function StartAccount(props: StartAccountProps) {
  return (
    <ManagedAccountsProvider adapter={props.adapter} refreshKey={0} enabled>
      <RefreshOnAccountChange refresh={props.refresh} />
      <StartAccountStatus {...props} />
    </ManagedAccountsProvider>
  )
}

function StartAccountStatus({ adapter, endpoint, refresh, onBusyChange, decision, onDecide }: StartAccountProps) {
  const i18n = useI18n()
  const container = useRef<HTMLDivElement>(null)
  const managed = useManagedAccounts()
  const row = managed?.rows.find(item => item.endpointId === endpoint)
  const step = accountStartStep(managed, endpoint)
  const busy = !decision || Boolean(row?.busy.toggle) || Boolean(managed?.migration?.busy)

  useEffect(() => {
    if (decision || step === 'wait') return
    onDecide(step)
    if (step === 'start') void row?.start()
    else refresh()
  }, [decision, step])
  useEffect(() => { onBusyChange(busy) }, [busy])
  // The card that was clicked may be far below: the result and a migration consent must be seen.
  useEffect(() => { container.current?.scrollIntoView({ block: 'nearest' }) }, [])

  return (
    <div ref={container} className="space-y-2">
      {busy ? <p role="status" className="px-1 text-sm text-muted-foreground">{i18n.t('正在启动账号「{0}」…', [endpoint])}</p> : null}
      {managed?.state === 'ready' ? <ManagedAccountsStatus accounts={managed} /> : null}
      {decision === 'enabled' ? <p role="status" className="px-1 text-sm text-muted-foreground">{i18n.t('账号「{0}」已经是启用状态，列表已刷新。', [endpoint])}</p> : null}
      {decision === 'unavailable' ? (
        <StatusState kind="error" compact title={i18n.t('没能在这里启动账号「{0}」', [endpoint])}
          description={i18n.t('账号没有启动。请到它的「接入」页签查看状态，或在连接管理里启动。')}
          actions={<Button asChild size="sm" variant="secondary"><Link to={endpointHref(adapter, endpoint, 'access')}>{i18n.t('打开「接入」')}</Link></Button>} />
      ) : null}
    </div>
  )
}
