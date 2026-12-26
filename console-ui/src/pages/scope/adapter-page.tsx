import * as React from 'react'
import { Suspense, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, Cable, Plus, RefreshCw, Settings2, X } from 'lucide-react'
import { AdapterConsolePage, type AdapterConsoleToolbarControls } from '@zhin.js/client'
import { useI18n } from '../../i18n'
import { Badge, Button, PageChromeActions, PageChromeProvider, Skeleton, createPageChromeStore, usePageChromeState } from '@zhin.js/ui'
import { PluginSettingsSection } from '../../components/PluginSettingsSection'
import { StatusState } from '../../components/StatusState'
import { CONSOLE_PATHS } from '../../console-routes.mjs'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { canSeeRoute } from '../../navigation-sections.mjs'
import { findAdapterWorkbench, getAdapterWorkbenchRevision, subscribeAdapterWorkbenches, type AdapterWorkbenchDescriptor } from '../../plugin-pages.mjs'
import { app } from '../../utils/console-client'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { useUnsavedChangesGuard } from '../../utils/useUnsavedChangesGuard'
import { ObjectPageLayout } from '../../scope/ObjectPageLayout'
import { ChatRolesPanel } from '../../scope/ChatRolesPanel'
import { SCOPE_TAB_PARAM, type Scope } from '../../scope/scope-tree.mjs'
import { AdapterAccountCards, RefreshOnAccountChange } from './adapter-account-cards'
import { useEndpointsAndLogin } from './login-tasks'
import { accountStateSignature, platformLabel } from './scope-overview-model.mjs'
import { ScopeFeaturesPanel, ScopeRecordsPanel } from './scope-panels'
import { ManagedAccountEditor, ManagedAccountsProvider, ManagedAccountsStatus, useManagedAccounts } from './adapter-accounts'
import { adapterAccountsView } from './adapter-accounts-model.mjs'

/**
 * `/scope/:adapter` — 适配器: account chat cards (概览), overrides (功能), roles, the adapter's own TSX workbench
 * or the generic connection management plus its defaults (设置), records.
 */
export function AdapterObjectPage({ scope }: { scope: Scope & { level: 'adapter' } }) {
  const i18n = useI18n()
  const data = useEndpointsAndLogin()
  const access = useConsoleAccess()
  const routes = useSyncExternalStore(app.subscribe, () => app.getRoutes(), () => app.getRoutes())
  const workbenchRevision = useSyncExternalStore(subscribeAdapterWorkbenches, getAdapterWorkbenchRevision, getAdapterWorkbenchRevision)
  const workbench = useMemo(() => findAdapterWorkbench(routes, scope.adapter), [routes, scope.adapter, workbenchRevision])
  const canManage = hasConsolePermission('endpoint.manage', access)
  const accounts = data.endpoints.filter(endpoint => endpoint.adapter === scope.adapter)
  const online = accounts.filter(account => account.connected).length
  const platform = platformLabel(scope.adapter!)
  // One 刷新 for the whole page: the header re-reads accounts and the embedded connection management too.
  const [managementRefresh, setManagementRefresh] = useState(0)
  const [settingsDirty, setSettingsDirty] = useState(false)
  const leaveConfirmation = useUnsavedChangesGuard(settingsDirty)
  const refresh = () => { data.refresh(); setManagementRefresh(value => value + 1) }
  // An account that connected, dropped or failed since the last poll: the workbench re-reads its own cards.
  const accountStates = accountStateSignature(accounts)
  // Kept apart from 刷新: re-reading the connection management could disturb an open account editor.
  const [stateRefresh, setStateRefresh] = useState(0)
  const seenAccountStates = useRef<string | null>(null)
  useEffect(() => {
    if (!data.loaded || seenAccountStates.current === accountStates) return
    const first = seenAccountStates.current === null
    seenAccountStates.current = accountStates
    if (!first) setStateRefresh(value => value + 1)
  }, [data.loaded, accountStates])
  const canReadSettings = hasConsolePermission('ops.config.read', access)
  // Links from before the move (`/scope/<adapter>?edit=<id>`) open the account editor on 设置.
  // Only once, on arrival: a later 概览 click (which keeps other parameters) must not bounce back.
  const [searchParams, setSearchParams] = useSearchParams()
  const editRedirected = useRef(false)
  useEffect(() => {
    if (editRedirected.current) return
    editRedirected.current = true
    if (!searchParams.get('edit') || searchParams.get(SCOPE_TAB_PARAM)) return
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      next.set(SCOPE_TAB_PARAM, 'settings')
      return next
    }, { replace: true })
  }, [searchParams, setSearchParams])
  // 设置: the adapter's own workbench (or the generic connection management), then its defaults.
  const settings = (
    <div className="space-y-6">
      {workbench
        ? <CustomAdapterWorkbenchPanel workbench={workbench} refreshKey={managementRefresh + stateRefresh} />
        : <ConnectionManagement adapter={scope.adapter!} refreshKey={managementRefresh} />}
      {canReadSettings ? (
        <PluginSettingsSection
          pluginName={scope.adapter!}
          displayTitle={i18n.t('{0} 全局默认设置', [scope.adapter!])}
          excludeFields={['endpoints']}
          adapterContext="scope-tab"
          autoApply
          onDirtyChange={setSettingsDirty}
        />
      ) : null}
    </div>
  )
  return (
    // One account state for the cards (status, switch, 「更多」) and the connection management on 设置.
    <ManagedAccountsProvider adapter={scope.adapter!} refreshKey={managementRefresh} enabled={canManage}>
      <RefreshOnAccountChange refresh={data.refresh} />
      <ObjectPageLayout
        scope={scope}
        title={i18n.t(platform)}
        description={workbench?.description}
        icon={Cable}
        status={data.loaded ? <Badge variant={online < accounts.length ? 'warning' : 'outline'}>{i18n.t('{0} / {1} 在线', [online, accounts.length])}</Badge> : null}
        actions={
          <Button variant="secondary" size="sm" onClick={refresh} disabled={data.loading}><RefreshCw className={data.loading ? 'animate-spin' : ''} />{i18n.t('刷新')}</Button>
        }
        panels={{
          // 概览 is the account list only (QQ-style chat cards); everything about one account is in its card's 「更多」.
          overview: <AdapterAccountCards scope={scope} data={data} />,
          features: <ScopeFeaturesPanel scope={scope} />,
          roles: <ChatRolesPanel scope={scope} />,
          settings,
          records: <ScopeRecordsPanel scope={scope} />,
        }}
      />
      {leaveConfirmation}
    </ManagedAccountsProvider>
  )
}

function CustomAdapterWorkbenchPanel({ workbench, refreshKey }: { workbench: AdapterWorkbenchDescriptor; refreshKey: number }) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const [chromeStore] = useState(() => createPageChromeStore())
  const chrome = usePageChromeState(chromeStore)
  const required = workbench.route?.requiredPermissions
  if (Array.isArray(required) && required.length > 0 && !canSeeRoute({ ...workbench.route, path: CONSOLE_PATHS.scopeAdapter }, access)) {
    return (
      <StatusState
        kind="forbidden"
        compact
        permissions={required}
        description={i18n.t('当前身份没有访问该工作台的权限。')}
      />
    )
  }
  const localizedTitle = workbench.titleI18n?.[i18n.locale] ?? workbench.title ?? workbench.adapterKey
  // The workbench re-reads its accounts when `refreshKey` changes; a plain DOM element has no such prop.
  const content = React.isValidElement<{ refreshKey?: number }>(workbench.element)
    ? typeof workbench.element.type === 'string' ? workbench.element : React.cloneElement(workbench.element, { refreshKey })
    : typeof workbench.PageComponent === 'function' || (workbench.PageComponent && typeof workbench.PageComponent === 'object')
      ? React.createElement(workbench.PageComponent as React.ComponentType<Record<string, unknown>>, {
          adapterKey: workbench.adapterKey,
          refreshKey,
        })
      : null
  const hasChromeActions = Boolean(chrome?.actions || chrome?.refresh || chrome?.menuActions?.length || chrome?.moreActions?.length)
  return (
    <PageChromeProvider store={chromeStore}>
      <section className="console-adapter-workbench" aria-label={localizedTitle}>
        {hasChromeActions ? <PageChromeActions store={chromeStore} className="justify-end" /> : null}
        <Suspense fallback={<Skeleton className="h-40" aria-label={i18n.t('正在加载工作台…')} />}>
          {content}
        </Suspense>
      </section>
    </PageChromeProvider>
  )
}

/**
 * Fallback connection management for adapters without a custom TSX workbench: renders directly
 * expanded under 「连接与平台管理」 so users never have to hunt inside a collapsed disclosure.
 */
function ConnectionManagement({ adapter, refreshKey }: { adapter: string; refreshKey: number }) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  const managed = useManagedAccounts()
  const [searchParams, setSearchParams] = useSearchParams()
  const headingId = useId()
  // The rows carry the controls only once the account controller is ready; until then (loading,
  // error, a Host without an account directory) the SDK page keeps its own cards and editor.
  const view = adapterAccountsView(managed)
  // Deep-link `?edit=<endpoint>` (e.g. from the account page's 「编辑账号」 button) opens that account's editor directly.
  const editParam = searchParams.get('edit')
  // Once per link: `edit()` re-renders with a new `managed` before the router (a transition) drops the
  // parameter, so without this the effect opens the editor again and again until React gives up (#185).
  const openedEdit = useRef<string | null>(null)
  useEffect(() => {
    if (!editParam) { openedEdit.current = null; return }
    if (openedEdit.current === editParam || managed?.state !== 'ready') return
    const target = managed.rows.find(row => row.endpointId === editParam)
    if (!target || !target.can.edit || target.disabled) return
    openedEdit.current = editParam
    target.edit()
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      next.delete('edit')
      return next
    }, { replace: true })
  }, [editParam, managed, setSearchParams])
  // 编辑 in a table row moves focus directly to the expanded account editor below.
  const editing = managed?.editing?.instanceId
  useEffect(() => {
    if (!editing) return
    const panel = document.querySelector<HTMLElement>('.console-connection-manager')
    // The SDK marks its account editor with `data-adapter-account-editor` (@zhin.js/client ≥ 1.3).
    const editor = panel?.querySelector<HTMLElement>('[data-adapter-account-editor]')
    editor?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    editor?.querySelector<HTMLElement>('input:not([disabled])')?.focus({ preventScroll: true })
  }, [editing])
  const toolbar = ({ docsUrl, add }: AdapterConsoleToolbarControls) => (docsUrl || add) ? (
    <div className="console-adapter-console-toolbar">
      {docsUrl ? <Button asChild variant="secondary" size="sm"><a href={docsUrl} target="_blank" rel="noreferrer"><BookOpen />{i18n.t('文档')}</a></Button> : null}
      {add ? (
        <Button size="sm" variant={add.open ? 'outline' : 'soft'} disabled={add.disabled} aria-expanded={add.open} aria-controls={add.controls} onClick={add.toggle}>
          {add.open ? <X /> : <Plus />}{add.open ? i18n.t('取消') : i18n.t('添加账号')}
        </Button>
      ) : null}
    </div>
  ) : null
  return (
    <section className="console-connection-manager" aria-labelledby={headingId}>
      <header className="console-connection-manager-header">
        <Settings2 aria-hidden="true" />
        <h3 id={headingId} className="console-connection-manager-title">{i18n.t('连接与平台管理')}</h3>
        <span className="console-connection-manager-hint">{i18n.t(view.managerHint)}</span>
      </header>
      {hasConsolePermission('endpoint.manage', access) ? (
        <div className="console-adapter-console">
          {view.hostAccounts && managed ? <ManagedAccountsStatus accounts={managed} /> : null}
          {view.hostAccounts ? <ManagedAccountEditor /> : null}
          <AdapterConsolePage adapterKey={adapter} embedded refreshKey={refreshKey} toolbar={toolbar} hostAccounts={view.hostAccounts} />
        </div>
      ) : <StatusState kind="forbidden" compact className="m-3" permissions={['endpoint.manage']} description={i18n.t('当前身份不能管理账号连接。')} />}
    </section>
  )
}
