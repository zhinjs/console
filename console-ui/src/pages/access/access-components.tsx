import { useId, useMemo, useState, type ReactNode } from 'react'
import { Plus, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, Checkbox, Disclosure, Input, SelectField } from '@zhin.js/console-ui'
import { StatusState } from '../../components/StatusState'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import { useEndpointList } from '../features/use-feature-data'
import { useConsoleAccess } from '../../hooks/use-console-access'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import {
  addBinding, areaLabel, builtinRoleLabel, grantedPermissionView, groupCheckState, levelLabel, permissionLabel, removeBinding, scopeLabel, scopeProblem,
  togglePermissions, type BindingScope, type IamBinding, type IamRole, type PermissionGroup,
} from './access-model.mjs'
import type { IamErrorKind } from './iam-request.mjs'

/**
 * Load failure of an access page as one `StatusState`: an old Host reads 需要新版 Host, a missing
 * permission 无权限, a busy database 数据库忙 with its Retry-After; anything else 读取失败 + retry.
 */
export function IamLoadError({ error, kind, failure, onRetry, permissions = ['iam.view'] }: {
  error: string
  kind: IamErrorKind | null
  /** The failed request (keeps the Host code and Retry-After); falls back to the message. */
  failure?: unknown
  onRetry: () => void
  permissions?: readonly string[]
}) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  if (kind === 'unsupported') {
    return <StatusState kind="unsupported" description={i18n.t('当前 Host 不支持访问控制，升级 Zhin 后可用。')} />
  }
  if (kind === 'unavailable') {
    return <StatusState kind="error" error={failure ?? error} onRetry={onRetry}
      title={developerMode ? i18n.t('账号数据库未就绪') : i18n.t('账号服务暂不可用')}
      description={developerMode
        ? i18n.t('用户、角色和审计存放在网关账号数据库（.zhin/gateway.db）中，当前数据库不可用或尚未就绪。请检查网关状态，或在服务器上运行 zhin console init --status 查看。')
        : i18n.t('当前无法读取账号与权限信息，请稍后重试或联系管理员检查服务状态。')} />
  }
  return <StatusState error={failure ?? error} permissions={permissions} onRetry={onRetry} />
}

/**
 * 「只能查看」 for an identity that can read access control but not change it. Not shown when the
 * read itself was refused (`errorKind: 'forbidden'`): the 无权限 panel says why, and 「只能查看」 next
 * to it would contradict it.
 */
export function ReadOnlyNotice({ errorKind = null }: { errorKind?: IamErrorKind | null }) {
  const i18n = useI18n()
  const access = useConsoleAccess()
  if (errorKind === 'forbidden' || !hasConsolePermission('iam.view', access)) return null
  return <p className="text-sm text-muted-foreground" role="note">{i18n.t("当前身份只能查看访问控制；修改需要 iam.manage 权限。")}</p>
}

export function FormField({ label, error, hint, children, htmlFor }: { label: string; error?: string | null; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="block text-sm font-medium">{label}</label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
    </div>
  )
}

export function RoleName({ role }: { role: string }) {
  const i18n = useI18n()
  const [developerMode] = useDeveloperMode()
  const label = builtinRoleLabel(role, i18n.t)
  if (!label) return <span>{role}</span>
  return developerMode ? <span>{label} <span className="text-muted-foreground">({role})</span></span> : <span>{label}</span>
}

export function BindingBadges({ bindings }: { bindings: readonly IamBinding[] }) {
  const i18n = useI18n()
  if (!bindings.length) return <span className="text-muted-foreground">{i18n.t("无角色")}</span>
  return (
    <div className="flex flex-wrap gap-1">
      {bindings.map((binding, index) => (
        <Badge key={`${binding.role}-${index}`} variant={binding.role === 'owner' && binding.scope.kind === 'global' ? 'info' : 'secondary'} size="sm">
          {builtinRoleLabel(binding.role, i18n.t) ?? binding.role}
          {binding.scope.kind !== 'global' ? ` · ${scopeLabel(binding.scope, i18n.t)}` : ''}
        </Badge>
      ))}
    </div>
  )
}

/** Role bindings with simple global assignment front-and-center and optional scoped bindings in a disclosure. */
export function BindingsEditor({ bindings, roles, onChange, disabled }: {
  bindings: readonly IamBinding[]
  roles: readonly IamRole[]
  onChange: (bindings: readonly IamBinding[]) => void
  disabled?: boolean
}) {
  const i18n = useI18n()
  const id = useId()
  const [role, setRole] = useState(roles[0]?.name ?? '')
  const [scopedRole, setScopedRole] = useState(roles[0]?.name ?? '')
  const [kind, setKind] = useState<'adapter' | 'endpoint'>('adapter')
  const [key, setKey] = useState('')
  const [touched, setTouched] = useState(false)
  const { endpoints } = useEndpointList()
  const suggestions = useMemo(() => kind === 'adapter'
    ? [...new Set(endpoints.map(item => item.adapter))]
    : endpoints.map(item => `${item.adapter}/${item.name}`), [endpoints, kind])
  const problem = scopeProblem(kind, key, i18n.t)
  const selectedRole = roles.some(item => item.name === role) ? role : roles[0]?.name ?? ''
  const selectedScopedRole = roles.some(item => item.name === scopedRole) ? scopedRole : roles[0]?.name ?? ''
  const hasScopedBinding = bindings.some(binding => binding.scope.kind !== 'global')
  const roleOptions = useMemo(
    () => roles.map(item => ({ value: item.name, label: builtinRoleLabel(item.name, i18n.t) ?? item.name })),
    [roles, i18n],
  )
  const addGlobal = () => {
    if (!selectedRole) return
    onChange(addBinding(bindings, { role: selectedRole, scope: { kind: 'global' } }))
  }
  const addScoped = () => {
    setTouched(true)
    if (problem || !selectedScopedRole) return
    const scope: BindingScope = { kind, key }
    onChange(addBinding(bindings, { role: selectedScopedRole, scope }))
    setKey('')
    setTouched(false)
  }
  return (
    <div className="space-y-3">
      {bindings.length ? (
        <ul className="space-y-2" aria-label={i18n.t("角色绑定")}>
          {bindings.map((binding, index) => (
            <li key={`${binding.role}-${binding.scope.kind}-${'key' in binding.scope ? binding.scope.key : ''}`} className="flex items-center justify-between gap-2 rounded-[var(--console-radius-2)] bg-[hsl(var(--console-sunken))] px-3 py-2 text-sm">
              <span className="min-w-0 truncate">
                <RoleName role={binding.role} />
                {binding.scope.kind !== 'global' ? ` · ${scopeLabel(binding.scope, i18n.t)}` : null}
              </span>
              <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(removeBinding(bindings, index))}
                aria-label={i18n.t("移除绑定 {0}", [`${binding.role} · ${scopeLabel(binding.scope, i18n.t)}`])}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{i18n.t("还没有分配角色，该用户登录后将无法查看任何内容。")}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[11rem] flex-1">
          <SelectField aria-label={i18n.t("角色")} value={selectedRole} onValueChange={setRole} disabled={disabled || !roles.length}
            options={roleOptions} />
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={addGlobal} disabled={disabled || !selectedRole}>
          <Plus />{i18n.t("添加角色")}
        </Button>
      </div>

      <Disclosure
        summary={i18n.t("按范围限制权限（高级）")}
        description={i18n.t("仅对指定适配器或账号生效")}
        defaultOpen={hasScopedBinding}
      >
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <SelectField aria-label={i18n.t("范围角色")} value={selectedScopedRole} onValueChange={setScopedRole} disabled={disabled || !roles.length}
              options={roleOptions} />
            <SelectField aria-label={i18n.t("作用域")} value={kind} onValueChange={value => setKind(value as 'adapter' | 'endpoint')} disabled={disabled}
              options={[
                { value: 'adapter', label: i18n.t("适配器") },
                { value: 'endpoint', label: i18n.t("账号") },
              ]} />
          </div>
          <FormField htmlFor={`${id}-key`} label={kind === 'adapter' ? i18n.t("适配器别名") : i18n.t("账号（别名/账号 ID）")}
            error={touched ? problem : null}
            hint={i18n.t("适配器与账号作用域只收窄账号与功能配置相关的权限，其余权限只在全局绑定时生效。")}>
            <Input id={`${id}-key`} value={key} list={`${id}-suggestions`} disabled={disabled} autoComplete="off" spellCheck={false}
              placeholder={kind === 'adapter' ? 'qq' : 'qq/123456'} onChange={event => setKey(event.target.value)} />
            <datalist id={`${id}-suggestions`}>{suggestions.map(value => <option key={value} value={value} />)}</datalist>
          </FormField>
          <Button type="button" variant="secondary" size="sm" onClick={addScoped} disabled={disabled || !selectedScopedRole}>
            <Plus />{i18n.t("添加范围绑定")}
          </Button>
        </div>
      </Disclosure>
    </div>
  )
}

/** Permission checklist grouped by area, then by plugin for plugin-declared permissions. */
export function PermissionChecklist({ groups, selected, onChange, disabled }: {
  groups: readonly PermissionGroup[]
  selected: readonly string[]
  onChange?: (permissions: string[]) => void
  disabled?: boolean
}) {
  const i18n = useI18n()
  const id = useId()
  const readOnly = disabled || !onChange
  return (
    <div className="space-y-4">
      {groups.map(group => {
        const names = group.permissions.map(item => item.permission)
        const state = groupCheckState(selected, names)
        const title = group.kind === 'area' ? areaLabel(group.id, i18n.t) : i18n.t("插件 {0}", [group.id])
        const groupId = `${id}-${group.kind}-${group.id}`
        return (
          <fieldset key={`${group.kind}:${group.id}`} className="space-y-2">
            <legend className="flex items-center gap-2 text-sm font-medium">
              {/* Only in the editor (it has onChange): in the read-only view a ticked group box reads as one more permission. */}
              {onChange ? <Checkbox id={groupId} checked={state} disabled={readOnly} aria-label={i18n.t("全选 {0}", [title])}
                onCheckedChange={checked => onChange(togglePermissions(selected, names, checked === true))} /> : null}
              {onChange ? <label htmlFor={groupId}>{title}</label> : <span>{title}</span>}
            </legend>
            <ul className="grid gap-1 pl-6 sm:grid-cols-2">
              {group.permissions.map(item => {
                const itemId = `${groupId}-${item.permission}`
                const checked = selected.includes(item.permission)
                return (
                  <li key={item.permission} className="flex items-start gap-2 text-sm">
                    <Checkbox id={itemId} className="mt-1" checked={checked} disabled={readOnly}
                      onCheckedChange={value => onChange?.(togglePermissions(selected, [item.permission], value === true))} />
                    <label htmlFor={itemId} className="min-w-0">
                      <span className="block">{group.kind === 'area' ? permissionLabel(item.permission, i18n.t) : (item.description || item.permission)}</span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {item.permission}{item.level ? ` · ${levelLabel(item.level, i18n.t)}` : ''}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </fieldset>
        )
      })}
    </div>
  )
}

/**
 * A role's permissions for reading (「查看」): only what it holds, by group, counted like the roles list,
 * with a switch to the whole catalog (the read-only checklist) for comparison.
 */
export function RolePermissionView({ groups, selected }: { groups: readonly PermissionGroup[]; selected: readonly string[] }) {
  const i18n = useI18n()
  const [showAll, setShowAll] = useState(false)
  const granted = useMemo(() => grantedPermissionView(groups, selected), [groups, selected])
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {granted.plugin ? i18n.t("已授予 {0} 项权限，其中插件权限 {1} 项", [granted.total, granted.plugin]) : i18n.t("已授予 {0} 项权限", [granted.total])}
        </p>
        <Button type="button" variant="ghost" size="sm" className="max-md:min-h-11" onClick={() => setShowAll(value => !value)}>
          {showAll ? i18n.t("只看已授予") : i18n.t("显示全部 {0} 项权限", [granted.catalogSize])}
        </Button>
      </div>
      {showAll ? <PermissionChecklist groups={groups} selected={selected} disabled /> : granted.total === 0 ? (
        <p className="text-sm text-muted-foreground">{i18n.t("这个角色没有任何权限")}</p>
      ) : (
        <div className="space-y-4">
          {granted.groups.map(group => {
            const title = group.kind === 'area' ? areaLabel(group.id, i18n.t) : i18n.t("插件 {0}", [group.id])
            return (
              <section key={`${group.kind}:${group.id}`} className="space-y-2">
                <h3 className="text-sm font-medium">{title}</h3>
                <ul className="grid gap-1 pl-6 sm:grid-cols-2">
                  {group.permissions.map(item => (
                    <li key={item.permission} className="min-w-0 text-sm">
                      <span className="block">{group.kind === 'area' ? permissionLabel(item.permission, i18n.t) : (item.description || item.permission)}</span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {item.permission}{item.level ? ` · ${levelLabel(item.level, i18n.t)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
      {/* A granted permission no group lists: shown in both modes, so 「显示全部」 never hides one. */}
      {granted.unlisted.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">{i18n.t("其他权限")}</h3>
          <ul className="grid gap-1 pl-6 sm:grid-cols-2">
            {granted.unlisted.map(permission => <li key={permission} className="min-w-0 break-all font-mono text-xs">{permission}</li>)}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
