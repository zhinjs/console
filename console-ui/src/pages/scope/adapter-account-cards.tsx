import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { History, KeyRound, MessageSquare, Pencil, Plus, Settings2, SlidersHorizontal, Trash2, Users } from 'lucide-react'
import { Badge, Button, Card, Skeleton, useConfirm } from '@zhin.js/ui'
import { useI18n } from '../../i18n'
import { BotAccountCard, type BotAccountCardMenuItem } from '../../components/BotAccountCard'
import { StatusState } from '../../components/StatusState'
import { adapterManageHref, endpointHref } from '../../console-routes.mjs'
import { getAdapterWorkbenchRevision, hasCustomAdapterWorkbench, subscribeAdapterWorkbenches } from '../../plugin-pages.mjs'
import { app } from '../../utils/console-client'
import { useFeatureMatrix } from '../features/use-feature-data'
import { ObjectSection } from '../../scope/ObjectPageLayout'
import type { Scope } from '../../scope/scope-tree.mjs'
import { adapterOverview, filterAccounts, loginTasksFor } from './scope-overview-model.mjs'
import type { EndpointsAndLogin, ScopeEndpoint } from './login-tasks'
import { ConfigDriftProvider, ConfigDriftSection, ConfiguredAccountActions } from './configured-account-actions'
import { ManagedAccountsStatus, useManagedAccounts, type HeadlessAccountRow } from './adapter-accounts'
import { adapterAccountsView } from './adapter-accounts-model.mjs'

/**
 * A start / stop / remove changes what the Host runs: re-read the account list when the desired
 * states change, whichever tab made the change (the cards on 概览 or the connection management on 设置).
 */
export function RefreshOnAccountChange({ refresh }: { refresh: () => void }) {
  const managed = useManagedAccounts()
  const hosted = adapterAccountsView(managed).hostAccounts ? managed : undefined
  const desired = (hosted?.rows ?? []).map(row => `${row.key}:${row.enabled}`).join('|')
  const lastDesired = useRef(desired)
  useEffect(() => {
    if (lastDesired.current === desired) return
    const first = !lastDesired.current
    lastDesired.current = desired
    if (!first) refresh()
  }, [desired])
  return null
}

/**
 * The 「更多」 menu of one account card: everything about the account that is not chatting —
 * connection and login, its features and chat roles, records, editing and removing.
 */
function useAccountMenu(adapter: string, customWorkbench: boolean) {
  const i18n = useI18n()
  const { confirm, ConfirmDialog } = useConfirm()
  const remove = async (row: HeadlessAccountRow) => {
    const ok = await confirm({
      title: i18n.t('删除账号'),
      description: i18n.t('删除账号「{0}」？账号将关闭，历史保留。', [row.endpointId]),
      confirmLabel: i18n.t('删除'),
      variant: 'destructive',
    })
    if (ok) await row.remove()
  }
  // A custom workbench reads no `?edit`: its 编辑账号 opens the workbench itself.
  const editHref = (endpoint: string, row: HeadlessAccountRow | undefined) => adapterManageHref(adapter, !customWorkbench && row?.can.edit ? endpoint : undefined)
  const menu = (endpoint: string, row: HeadlessAccountRow | undefined, running: boolean): BotAccountCardMenuItem[] => [
    ...(running ? [{ key: 'chat', label: i18n.t('进入聊天'), icon: MessageSquare, href: endpointHref(adapter, endpoint, 'chat') }] : []),
    { key: 'access', label: i18n.t('接入与登录'), icon: KeyRound, href: endpointHref(adapter, endpoint, 'access') },
    { key: 'features', label: i18n.t('功能'), icon: SlidersHorizontal, href: endpointHref(adapter, endpoint, 'features') },
    { key: 'roles', label: i18n.t('聊天角色'), icon: Users, href: endpointHref(adapter, endpoint, 'roles') },
    { key: 'records', label: i18n.t('记录'), icon: History, href: endpointHref(adapter, endpoint, 'records') },
    { key: 'edit', label: i18n.t('编辑账号'), icon: Pencil, separated: true, href: editHref(endpoint, row), disabled: row ? row.disabled : false },
    ...(row?.can.remove ? [{ key: 'remove', label: i18n.t('删除账号'), icon: Trash2, danger: true, separated: true, disabled: row.disabled || row.busy.remove, onSelect: () => { void remove(row) } }] : []),
  ]
  return { menu, editHref, ConfirmDialog }
}

/**
 * 概览 of an adapter: only its accounts, as chat cards (QQ-style account list). A card opens the
 * account's chat; its 「更多」 holds the account's settings. The adapter's connection management
 * (its own workbench or the SDK page) and defaults are on the 设置 tab.
 */
export function AdapterAccountCards({ scope, data }: { scope: Scope; data: EndpointsAndLogin }) {
  const i18n = useI18n()
  const adapter = scope.adapter!
  const matrix = useFeatureMatrix()
  const routes = useSyncExternalStore(app.subscribe, () => app.getRoutes(), () => app.getRoutes())
  useSyncExternalStore(subscribeAdapterWorkbenches, getAdapterWorkbenchRevision, getAdapterWorkbenchRevision)
  const customWorkbench = hasCustomAdapterWorkbench(routes, adapter)
  const accounts = filterAccounts(data.endpoints.filter(endpoint => endpoint.adapter === adapter), { tasks: data.tasks })
  const item = adapterOverview(accounts, { tasks: loginTasksFor(data.tasks, adapter), known: matrix.source === 'rpc' ? { [adapter]: matrix.endpoints[adapter] ?? [] } : {} })[0]
  const managed = useManagedAccounts()
  const view = adapterAccountsView(managed)
  const hosted = view.hostAccounts ? managed : undefined
  const managedRows = hosted?.rows ?? []
  const rowOf = new Map(managedRows.map(row => [row.endpointId, row]))
  const running = new Set(accounts.map(endpoint => endpoint.name))
  // Managed accounts the Host is not running (stopped, closing) are cards too, switched off.
  const stopped = managedRows.filter(row => !running.has(row.endpointId))
  const configuredOnly = (item?.configuredOnly ?? []).filter(id => !rowOf.has(id))
  const { menu, editHref, ConfirmDialog } = useAccountMenu(adapter, customWorkbench)

  const toggleOf = (row: HeadlessAccountRow | undefined) => row?.can.toggle ? {
    checked: row.enabled,
    disabled: row.disabled,
    busy: row.busy.toggle,
    label: i18n.t('{0}：{1}', [row.endpointId, row.enabledLabel]),
    onChange: (enabled: boolean) => { void row.setEnabled(enabled) },
  } : undefined
  // Logins of an adapter with its own workbench are completed there (now on 设置).
  const verifyHref = (endpoint: string) => customWorkbench ? adapterManageHref(adapter) : endpointHref(adapter, endpoint, 'access')
  const addAccount = (
    <Button asChild size="sm" variant="secondary"><Link to={adapterManageHref(adapter)}><Plus />{i18n.t('添加账号')}</Link></Button>
  )
  const empty = !accounts.length && !stopped.length && !configuredOnly.length

  return (
    <ObjectSection title={i18n.t('聊天账号')} description={i18n.t('点卡片进入聊天；账号的接入、功能、角色、记录和编辑都在卡片的「更多」里。')} actions={addAccount}>
      <ConfigDriftProvider adapter={adapter} onChanged={() => { data.refresh(); void managed?.refresh() }}>
        {hosted ? <ManagedAccountsStatus accounts={hosted} /> : null}
        {data.error && !data.loaded ? <StatusState error={data.error} onRetry={data.refresh} />
          : !data.loaded ? <StatusState kind="loading" placeholder={<div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>} />
          : empty ? (
            <Card className="overflow-hidden p-0">
              <StatusState kind="empty" compact className="m-3" title={i18n.t('这个适配器还没有账号')} description={i18n.t('在「设置」里的连接管理添加第一个账号。')}
                actions={<Button asChild size="sm"><Link to={adapterManageHref(adapter)}><Settings2 />{i18n.t('去添加账号')}</Link></Button>} />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {accounts.map((endpoint: ScopeEndpoint) => {
                const row = rowOf.get(endpoint.name)
                return (
                  <BotAccountCard
                    key={`running\u0000${endpoint.name}`}
                    variant="workbench"
                    endpoint={endpoint}
                    detailHref={endpointHref(adapter, endpoint.name, 'chat')}
                    hasPendingLoginTask={data.tasks.some(task => task.adapter === adapter && task.endpointKey === endpoint.name)}
                    verifyHref={verifyHref(endpoint.name)}
                    editHref={editHref(endpoint.name, row)}
                    toggle={toggleOf(row)}
                    menu={menu(endpoint.name, row, true)}
                  />
                )
              })}
              {stopped.map(row => (
                <BotAccountCard
                  key={`stopped\u0000${row.key}`}
                  variant="workbench"
                  endpoint={{ name: row.endpointId, adapter, connected: false, status: 'offline', transportState: row.enabled ? 'unknown' : 'stopped', ...(row.connection?.nickname ? { nickname: row.connection.nickname } : {}) }}
                  statusLabelOverride={row.state.label}
                  detailHref={endpointHref(adapter, row.endpointId)}
                  verifyHref={verifyHref(row.endpointId)}
                  editHref={editHref(row.endpointId, row)}
                  toggle={toggleOf(row)}
                  menu={menu(row.endpointId, row, false)}
                />
              ))}
            </div>
          )}
        {configuredOnly.length ? (
          <Card className="mt-4 p-3">
            <p className="mb-2 text-sm font-medium">{i18n.t('仅在配置中的账号')}</p>
            <ul className="space-y-2">
              {configuredOnly.map(id => (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <Link to={endpointHref(adapter, id)} className="truncate font-medium hover:underline">{id}</Link>
                    <Badge variant="outline" size="sm">{i18n.t('当前未运行')}</Badge>
                  </span>
                  <span className="inline-flex flex-wrap justify-end gap-2"><ConfiguredAccountActions adapter={adapter} endpoint={id} /></span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        <ConfigDriftSection />
      </ConfigDriftProvider>
      {ConfirmDialog}
    </ObjectSection>
  )
}
