import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Copy, Eye, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Badge, Button, Card, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, PageHeader, PageShell, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '@zhin.js/ui'
import { StatusState } from '../../components/StatusState'
import { useSaveOutcome } from '../../components/ApplyFeedback'
import { outcomeFromAccessWrite, recordReadBack } from '../../components/apply-outcome-model.mjs'
import {
  IAM_RPC, builtinRoleLabel, copyRoleName, rolePermissionCount, permissionGroups, readPluginPermissionCatalog, readRoles, roleNameProblem, roleReadBackView,
  type IamRole, type PluginPermission,
} from './access-model.mjs'
import { FormField, IamLoadError, PermissionChecklist, ReadOnlyNotice, RolePermissionView } from './access-components'
import { iamRead, iamRequest, useCanManageIam, useIamRead } from './use-iam'
import { useHeldWrite } from './use-held-write'
import { roleWriteCheck, roleWriteUnknown, type RoleWritePlan } from './role-write-outcome.mjs'
import { useToast } from '../../components/toast'
import '../admin-pages.css'

interface RolesData { roles: IamRole[]; plugins: PluginPermission[] }
const EMPTY: RolesData = { roles: [], plugins: [] }
const readRolesData = (payload: unknown): RolesData => ({ roles: readRoles(payload), plugins: readPluginPermissionCatalog(payload) })

type Pending =
  | { kind: 'view'; role: IamRole }
  | { kind: 'edit'; role: IamRole | null; draft: { name: string; description: string; permissions: string[] } }
  | { kind: 'delete'; role: IamRole }

/** A role write with an unknown outcome, not yet 核对-ed: every role write stays locked until then. */
interface RoleHold extends RoleWritePlan { readonly error: unknown; readonly text?: string }

export default function AccessRolesPage() {
  const i18n = useI18n()
  // A role change applies to the next request (the gateway reads roles every time); a fresh list confirms it.
  const saved = useSaveOutcome()
  const readRole = async (name: string) => readRoles(await iamRead(IAM_RPC.ROLES_LIST, {}, i18n.t)).find(role => role.name === name)
  const done = (subject: string, name: string, expected: { description: string; permissions: string[] } | null) => {
    void saved.report(subject, outcomeFromAccessWrite(), async () => {
      const view = roleReadBackView(await readRole(name))
      return recordReadBack(view, expected ? { description: expected.description, permissions: [...expected.permissions].sort() } : null)
    })
    state.refresh()
  }
  const canManage = useCanManageIam()
  const state = useIamRead(IAM_RPC.ROLES_LIST, readRolesData, EMPTY)
  const { roles, plugins } = state.data
  const [pending, setPending] = useState<Pending | null>(null)
  // A delete being sent keeps its confirmation open: closing it would unlock the page before the outcome is known.
  const deleting = useRef(false)
  const close = () => { if (!deleting.current) setPending(null) }
  const toast = useToast()
  const [hold, setHold] = useHeldWrite<RoleHold>('roles')
  const [checking, setChecking] = useState(false)
  const locked = hold !== null
  // Read-only: lists the roles; never sends the write again. Applies only to the hold it started from.
  const check = async () => {
    const current = hold
    if (!current || checking) return
    setChecking(true)
    try {
      const reply = await iamRead(IAM_RPC.ROLES_LIST, {}, i18n.t)
      const result = roleWriteCheck(reply, current, i18n.locale)
      if (!result.settled) setHold(value => value === current ? { ...current, text: result.text } : value)
      else {
        setHold(value => value === current ? null : value)
        // Applied: the editor has nothing left to send. Not applied: it keeps the draft for another try.
        // A role that is gone cannot be saved either.
        if (result.applied || result.gone) setPending(value => value?.kind === 'edit' ? null : value)
        else if (current.action !== 'delete') {
          // Not applied: an open editor keeps its draft; a closed one reopens with the draft that was sent.
          const draft = { name: current.name, description: current.description ?? '', permissions: [...(current.permissions ?? [])] }
          const role = current.action === 'update' ? readRoles(reply).find(item => item.id === current.id) ?? null : null
          if (current.action === 'create' || role) setPending(value => value ?? { kind: 'edit', role, draft })
        }
        toast.info(result.text)
        state.refresh()
      }
    } catch {
      setHold(value => value === current ? { ...current, text: i18n.t('核对失败：没有读到角色列表，请稍后再核对。') } : value)
    } finally {
      setChecking(false)
    }
  }
  const holdState = hold ? (
    <StatusState compact kind="unknown" error={hold.error} onVerify={() => void check()}
      description={hold.text ?? (hold.action === 'delete'
        ? i18n.t('删除请求已发出，但没有收到可信的答复，角色可能已经删除。请先核对，不要直接重新删除。')
        : hold.action === 'create'
          ? i18n.t('创建请求已发出，但没有收到可信的答复，角色可能已经创建。请先核对，不要直接重新创建。')
          : i18n.t('保存请求已发出，但没有收到可信的答复，修改可能已经生效。请先核对，不要直接重新保存。'))} />
  ) : null
  const groups = useMemo(() => permissionGroups(plugins, roles.flatMap(role => role.permissions)), [plugins, roles])

  const startCopy = (role: IamRole) => setPending({
    kind: 'edit', role: null,
    draft: { name: copyRoleName(role.name, roles), description: role.description, permissions: [...role.permissions] },
  })

  return (
    <PageShell>
      <PageHeader
        title={i18n.t("Console 角色")}
        description={i18n.t("管理 Console 权限角色，内置角色只读；聊天权限请在「账号与会话」设置。")}
        actions={<>
          <Button variant="secondary" size="sm" onClick={state.refresh} disabled={state.loading}><RefreshCw className={state.loading ? 'animate-spin' : ''} />{i18n.t("刷新")}</Button>
          {canManage ? <Button variant="primary" size="sm" disabled={locked || !state.loaded} onClick={() => setPending({ kind: 'edit', role: null, draft: { name: '', description: '', permissions: [] } })}><Plus />{i18n.t("新建角色")}</Button> : null}
        </>}
      />
      {!canManage ? <ReadOnlyNotice errorKind={state.errorKind} /> : null}
      {saved.element}
      {pending?.kind === 'edit' ? null : holdState}
      {state.error ? <IamLoadError error={state.error} kind={state.errorKind} failure={state.failure} onRetry={state.refresh} /> : null}
      {/* Nothing was ever read: the error above is the whole answer, 「还没有角色」 would be a guess. */}
      {state.error && !state.loaded ? null : <Card className="overflow-hidden p-0">
        {state.loading && !state.loaded ? (
          <StatusState kind="loading" className="m-4" onRetry={state.refresh} placeholder={<div className="space-y-2 p-4">{[0, 1, 2].map(index => <Skeleton key={index} className="h-9" />)}</div>} />
        ) : !roles.length ? (
          <StatusState kind="empty" title={i18n.t("还没有角色")} description={i18n.t("内置角色由 Host 创建。如果这里是空的，请刷新或检查 Host 版本。")}
            actions={<>
              <Button size="sm" variant="secondary" onClick={() => state.refresh()}><RefreshCw />{i18n.t("刷新")}</Button>
              {canManage ? <Button variant="secondary" size="sm" disabled={locked} onClick={() => setPending({ kind: 'edit', role: null, draft: { name: '', description: '', permissions: [] } })}><Plus />{i18n.t("新建角色")}</Button> : null}
            </>} />
        ) : (
          <Table aria-label={i18n.t("角色")}>
            <TableHeader>
              <TableRow>
                <TableHead>{i18n.t("角色")}</TableHead>
                <TableHead className="hidden md:table-cell">{i18n.t("说明")}</TableHead>
                <TableHead numeric>{i18n.t("权限数")}</TableHead>
                <TableHead><span className="sr-only">{i18n.t("操作")}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.map(role => (
                <TableRow key={role.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap font-medium">{builtinRoleLabel(role.name, i18n.t) ?? role.name}</span>
                      {role.builtin ? <Badge variant="outline" size="sm">{i18n.t("内置")}</Badge> : null}
                    </div>
                    <code className="console-access-id" title={role.name}>{role.name}</code>
                  </TableCell>
                  <TableCell className="hidden max-w-md text-muted-foreground md:table-cell">{role.description || '—'}</TableCell>
                  <TableCell numeric>{rolePermissionCount(role.permissions)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      {role.builtin || !canManage
                        ? <Button variant="ghost" size="sm" onClick={() => setPending({ kind: 'view', role })}><Eye />{i18n.t("查看")}</Button>
                        : <Button variant="ghost" size="sm" disabled={locked} onClick={() => setPending({ kind: 'edit', role, draft: { name: role.name, description: role.description, permissions: [...role.permissions] } })}><Pencil />{i18n.t("编辑")}</Button>}
                      {canManage ? <Button variant="ghost" size="sm" disabled={locked} onClick={() => startCopy(role)} aria-label={i18n.t("复制 {0}", [role.name])}><Copy />{i18n.t("复制")}</Button> : null}
                      {canManage && !role.builtin
                        ? <Button variant="destructive" size="sm" disabled={locked} onClick={() => setPending({ kind: 'delete', role })} aria-label={i18n.t("删除 {0}", [role.name])}><Trash2 />{i18n.t("删除")}</Button>
                        : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>}

      {pending?.kind === 'view' ? (
        <Dialog open onOpenChange={open => { if (!open) close() }}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{builtinRoleLabel(pending.role.name, i18n.t) ?? pending.role.name}</DialogTitle>
              <DialogDescription>{pending.role.builtin ? i18n.t("内置角色不可修改，可以复制后再改。") : pending.role.description}</DialogDescription>
            </DialogHeader>
            <RolePermissionView groups={groups} selected={pending.role.permissions} />
          </DialogContent>
        </Dialog>
      ) : null}
      {pending?.kind === 'edit' ? (
        <RoleEditorDialog role={pending.role} initial={pending.draft} roles={roles} groups={groups} onClose={close}
          held={holdState} onUnknown={(plan, error) => setHold({ ...plan, error })}
          onSaved={(name, expected) => { close(); done(pending.role ? i18n.t("已保存角色 {0}", [name]) : i18n.t("已创建角色 {0}", [name]), name, expected) }} />
      ) : null}
      {pending?.kind === 'delete' ? (
        <ConfirmDialog open onOpenChange={open => { if (!open) close() }} variant="destructive"
          title={i18n.t("删除角色 {0}？", [pending.role.name])}
          description={i18n.t("绑定到这个角色的用户会失去它的全部权限，此操作不可恢复。")}
          confirmLabel={i18n.t("删除")}
          confirmText={pending.role.name}
          onConfirm={async () => {
            deleting.current = true
            try {
              await iamRequest(IAM_RPC.ROLES_DELETE, { id: pending.role.id }, i18n.t)
            } catch (caught) {
              // It may have been deleted: close the confirmation and lock role writes until 「核对」.
              if (roleWriteUnknown(caught)) { setHold({ action: 'delete', id: pending.role.id, name: pending.role.name, since: Date.now(), error: caught }); return }
              throw caught
            } finally {
              deleting.current = false
            }
            done(i18n.t("已删除角色 {0}", [pending.role.name]), pending.role.name, null)
          }} />
      ) : null}
    </PageShell>
  )
}

function RoleEditorDialog({ role, initial, roles, groups, held, onUnknown, onClose, onSaved }: {
  role: IamRole | null
  initial: { name: string; description: string; permissions: string[] }
  roles: readonly IamRole[]
  groups: ReturnType<typeof permissionGroups>
  /** The unknown-outcome notice with 「核对」, while a role write is held; 「保存」/「创建」 stay locked. */
  held: ReactNode
  onUnknown: (plan: RoleWritePlan, error: unknown) => void
  onClose: () => void
  onSaved: (name: string, expected: { description: string; permissions: string[] }) => void
}) {
  const i18n = useI18n()
  const id = useId()
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description)
  const [permissions, setPermissions] = useState<string[]>(initial.permissions)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const nameError = role ? null : roleNameProblem(name, roles, i18n.t)
  const submit = async () => {
    setTouched(true)
    if (nameError || held) return
    setSaving(true)
    setError(null)
    try {
      if (role) await iamRequest(IAM_RPC.ROLES_UPDATE, { id: role.id, description: description.trim(), permissions }, i18n.t)
      else await iamRequest(IAM_RPC.ROLES_CREATE, { name: name.trim(), description: description.trim(), permissions }, i18n.t)
      onSaved(role ? role.name : name.trim(), { description: description.trim(), permissions })
    } catch (caught) {
      if (roleWriteUnknown(caught)) {
        // The settle wait counts from the failure (the request itself may have taken long).
        const since = Date.now()
        onUnknown(role
          ? { action: 'update', id: role.id, name: role.name, description: description.trim(), permissions, since }
          : { action: 'create', name: name.trim(), description: description.trim(), permissions, since }, caught)
      } else setError(caught)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{role ? i18n.t("编辑角色 {0}", [role.name]) : i18n.t("新建角色")}</DialogTitle>
          <DialogDescription>{i18n.t("修改立即对绑定了该角色的用户生效。")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
          <FormField htmlFor={`${id}-name`} label={i18n.t("角色名")} error={touched ? nameError : null}
            hint={role ? i18n.t("角色名创建后不可修改") : i18n.t("小写字母开头，可含数字、_ 与 -")}>
            <Input id={`${id}-name`} value={name} disabled={Boolean(role) || saving || Boolean(held)} autoComplete="off" spellCheck={false} onChange={event => setName(event.target.value)} />
          </FormField>
          <FormField htmlFor={`${id}-description`} label={i18n.t("说明（可选）")}>
            <Textarea id={`${id}-description`} value={description} rows={2} maxLength={512} disabled={saving || Boolean(held)} onChange={event => setDescription(event.target.value)} />
          </FormField>
          <section className="space-y-2">
            <h3 className="text-sm font-medium">{i18n.t("权限（已选 {0}）", [permissions.length])}</h3>
            <PermissionChecklist groups={groups} selected={permissions} onChange={setPermissions} disabled={saving || Boolean(held)} />
          </section>
          {held ?? (error ? <StatusState compact error={error} /> : null)}
          <DialogFooter>
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>{held ? i18n.t("关闭") : i18n.t("取消")}</Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving || Boolean(held)}>{saving ? i18n.t("处理中...") : role ? i18n.t("保存") : i18n.t("创建")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
