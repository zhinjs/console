import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, Pencil, Play, RotateCw, Square } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, StatusBadge } from '@zhin.js/ui'
import { adapterManageHref } from '../../console-routes.mjs'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { AccountChatPanel } from './chat-panels'
import { ObjectPageLayout, useScopeTab } from '../../scope/ObjectPageLayout'
import { ChatRolesPanel } from '../../scope/ChatRolesPanel'
import type { Scope } from '../../scope/scope-tree.mjs'
import { ManagedAccountsProvider, ManagedAccountsStatus, useManagedAccounts } from './adapter-accounts'
import { EndpointAccessPanel } from './endpoint-access'
import { useEndpointsAndLogin, WaitingLoginBadge } from './login-tasks'
import { EndpointOverview } from './overview-panels'
import { endpointAccessState, endpointInfoWanted, loginTasksFor, platformLabel } from './scope-overview-model.mjs'
import { ScopeFeaturesPanel, ScopeRecordsPanel, useEndpointInfo } from './scope-panels'

/**
 * `/scope/:adapter/:endpoint` — 账号: one object for what used to be 聊天账号 + 账号工作区 +
 * 「适配器 → 账号功能配置」. 概览 is its information card and a summary of its conversations, 聊天
 * the workspace (full conversation list), 接入 the connection, login and configuration links.
 */
export function EndpointObjectPage({ scope }: { scope: Scope & { level: 'endpoint' } }) {
  const access = useConsoleAccess()
  const canManage = hasConsolePermission('endpoint.manage', access)
  // The account controller re-reads itself after every change. A new `refreshKey` would also drop its
  // pending migration consent and the result notice, so start / stop must not change it.
  return (
    <ManagedAccountsProvider adapter={scope.adapter!} refreshKey={0} enabled={canManage}>
      <EndpointObjectPageContent scope={scope} />
    </ManagedAccountsProvider>
  )
}

function EndpointObjectPageContent({ scope }: { scope: Scope & { level: 'endpoint' } }) {
  const i18n = useI18n()
  const adapter = scope.adapter!
  const endpoint = scope.endpoint!
  const [tab, selectTab] = useScopeTab(scope.level)
  const data = useEndpointsAndLogin()
  const managed = useManagedAccounts()
  const row = managed?.state === 'ready' ? managed.rows.find(item => item.endpointId === endpoint) : undefined
  const [restarting, setRestarting] = useState(false)

  // Keep endpoint.list in sync when managed account enabled state changes.
  const rowEnabled = row ? `${row.key}:${row.enabled}` : ''
  const lastRowEnabled = useRef(rowEnabled)
  useEffect(() => {
    if (lastRowEnabled.current === rowEnabled) return
    const first = !lastRowEnabled.current
    lastRowEnabled.current = rowEnabled
    if (!first) data.refresh()
  }, [rowEnabled, data])

  const triggerStart = useCallback(() => {
    if (!row || !row.can.toggle || row.disabled) return
    void row.start().then(data.refresh)
  }, [row, data])

  const triggerStop = useCallback(() => {
    if (!row || !row.can.toggle || row.disabled) return
    setRestarting(false)
    void row.stop().then(data.refresh)
  }, [row, data])

  const triggerRestart = useCallback(() => {
    if (!row || !row.can.toggle || row.disabled) return
    if (!row.enabled) {
      void row.start().then(data.refresh)
      return
    }
    setRestarting(true)
    void row.stop()
  }, [row, data])

  useEffect(() => {
    if (!restarting) return
    if (!row || managed?.blocked) {
      setRestarting(false)
      return
    }
    // The stop is running, or waits for the migration consent.
    if (row.disabled || row.busy.toggle) return
    setRestarting(false)
    // Still enabled: the stop failed or its consent was cancelled.
    if (!row.enabled) void row.start().then(data.refresh)
  }, [restarting, row, managed?.blocked, data])

  // endpoint.list decides whether the Host runs the account at all; endpoint.info adds its details,
  // and is not asked for an account the Host does not run.
  const listed = endpointAccessState(data, adapter, endpoint)
  const endpointInfo = useEndpointInfo(adapter, endpoint, endpointInfoWanted(listed))
  const { info, error, loaded } = endpointInfo
  const waiting = loginTasksFor(data.tasks, adapter, endpoint).length
  const connected = listed.kind === 'listed' ? listed.endpoint.connected : info?.connected
  const status = <>
    {listed.kind === 'unlisted' ? <Badge variant="outline">{i18n.t('未运行')}</Badge>
      : connected !== undefined ? (
        connected
          ? <StatusBadge status="ok">{i18n.t('在线')}</StatusBadge>
          : <Badge variant="warning">{i18n.t('离线')}</Badge>
      )
        : loaded && error ? <Badge variant="outline">{i18n.t('状态未知')}</Badge> : null}
    {waiting || (listed.kind === 'listed' && listed.endpoint.loginStep) ? <WaitingLoginBadge endpoint={listed.kind === 'listed' ? listed.endpoint : undefined} /> : null}
  </>

  const lifecycleBusy = restarting || Boolean(row?.busy.toggle)
  const canToggle = Boolean(row && row.can.toggle)
  const actions = (
    <>
      {canToggle && row ? (
        row.enabled ? (
          <>
            <Button variant="secondary" size="sm" disabled={row.disabled || lifecycleBusy} aria-busy={restarting || undefined} onClick={triggerRestart}>
              <RotateCw className={restarting ? 'animate-spin' : ''} aria-hidden="true" />
              {restarting ? i18n.t('正在重启…') : i18n.t('重启')}
            </Button>
            <Button variant="ghost" size="sm" disabled={row.disabled || lifecycleBusy} aria-busy={row.busy.toggle && !restarting || undefined} onClick={triggerStop}>
              <Square aria-hidden="true" />
              {i18n.t('停止')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" disabled={row.disabled || lifecycleBusy} aria-busy={row.busy.toggle || undefined} onClick={triggerStart}>
            <Play aria-hidden="true" />
            {i18n.t('启动')}
          </Button>
        )
      ) : null}
      <Button asChild variant="ghost" size="sm">
        <Link to={adapterManageHref(adapter, endpoint)}>
          <Pencil aria-hidden="true" />
          {i18n.t('编辑账号')}
        </Link>
      </Button>
    </>
  )
  // Start / stop are offered on every tab: what the account change waits for, or how it ended, shows there too.
  // The standing hints (migration needed, read-only) stay on 概览 and 接入.
  const showStatus = managed?.state === 'ready' && Boolean(managed.migration || managed.notice || managed.blocked
    || ((tab === 'overview' || tab === 'access') && (managed.needsMigration || managed.readOnly)))
  const onRestart = canToggle && row && !row.disabled ? triggerRestart : undefined
  const onStartAccount = canToggle && row && !row.disabled ? (row.enabled ? triggerRestart : triggerStart) : undefined

  return (
    <ObjectPageLayout
      scope={scope}
      title={endpoint}
      icon={Bot}
      platform={i18n.t(platformLabel(adapter))}
      status={status}
      actions={actions}
      notice={showStatus ? <ManagedAccountsStatus accounts={managed!} /> : undefined}
      flushTabs={['chat']}
      badges={{ access: waiting || undefined }}
      panels={{
        overview: <EndpointOverview scope={scope} endpointInfo={endpointInfo} unlisted={listed.kind === 'unlisted'} onOpenTab={selectTab} onRestart={onRestart} restarting={lifecycleBusy} />,
        chat: <AccountChatPanel scope={scope} onStartAccount={onStartAccount} startingAccount={lifecycleBusy} />,
        access: <EndpointAccessPanel scope={scope} data={data} onRestart={onRestart} restarting={lifecycleBusy} />,
        features: <ScopeFeaturesPanel scope={scope} />,
        roles: <ChatRolesPanel scope={scope} />,
        records: <ScopeRecordsPanel scope={scope} />,
      }}
    />
  )
}
