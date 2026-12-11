import { translate } from '../../i18n/locale.mjs'
import { readRoles } from './access-model.mjs'
import { TOKEN_CREATE_SETTLE_MS, tokenCreateUnknown } from './token-create-outcome.mjs'

/**
 * A Console role write (create / update / delete) whose outcome is unknown (#64
 * `role-write-unknown-outcome`): the Host may have applied it. Replaying a create may then be refused
 * as 「角色名已存在」 with no sign the first one worked; so the page locks every role write and offers
 * only 「核对」 (a read of the role list).
 */

/** After a timeout the instance may still be applying the write: a 「核对」 sooner than this that finds it not applied does not unlock yet. */
export const ROLE_WRITE_SETTLE_MS = TOKEN_CREATE_SETTLE_MS

/**
 * Whether a failed role write may have been applied anyway: timeout / `requestOutcome: unknown`, a
 * lost connection, a bare 502 / 504 from a proxy (same rules as issuing a token).
 */
export function roleWriteUnknown(error) {
  return tokenCreateUnknown(error)
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const samePermissions = (left, right) => {
  const a = [...new Set(left ?? [])].sort()
  const b = [...new Set(right ?? [])].sort()
  return a.length === b.length && a.every((item, index) => item === b[index])
}
const sameContent = (role, plan) => (role.description ?? '') === (plan.description ?? '') && samePermissions(role.permissions, plan.permissions)

/**
 * 「核对」 from a fresh `iam.roles.list` reply. `plan` is
 * `{ action: 'create' | 'update' | 'delete', name, id?, description?, permissions?, since }`
 * (`since`: when the request failed, by the browser's clock; it is only compared with `now`).
 * Returns `{ applied, settled, gone?, text }` (`gone`: the role being edited no longer exists); the page unlocks once `settled`. `applied` with `settled`
 * means the write took effect; `!applied` with `settled` means it did not and may be sent again.
 * Not applied sooner than `ROLE_WRITE_SETTLE_MS` after the attempt is not settled (the instance may
 * still be applying it). A reply without a role list decides nothing: it throws.
 */
export function roleWriteCheck(payload, plan, locale = 'zh-CN', now = Date.now()) {
  if (!isRecord(payload) || !Array.isArray(payload.roles)) throw new TypeError('The role list is not readable')
  const roles = readRoles(payload)
  const name = plan.name
  // A known id decides alone: a namesake created since is another role (deleting it would be wrong).
  const current = plan.id ? roles.find(role => role.id === plan.id) : roles.find(role => role.name === name)
  const wait = Math.ceil(((Number.isFinite(plan.since) ? plan.since : -Infinity) + ROLE_WRITE_SETTLE_MS - now) / 1000)
  const notYet = () => ({ applied: false, settled: false, text: translate(locale, '核对结果：角色「{0}」暂时还是原来的样子，但实例可能仍在处理。请 {1} 秒后再核对。', [name, wait]) })

  if (plan.action === 'delete') {
    if (!current) return { applied: true, settled: true, text: translate(locale, '核对结果：角色「{0}」已不存在，删除已经生效。', [name]) }
    if (wait > 0) return notYet()
    return { applied: false, settled: true, text: translate(locale, '核对结果：角色「{0}」仍然存在，删除没有执行，可以重新删除。', [name]) }
  }
  if (plan.action === 'create') {
    if (current && sameContent(current, plan)) return { applied: true, settled: true, text: translate(locale, '核对结果：角色「{0}」已存在，说明和权限与要创建的一致，创建已经生效。', [name]) }
    // Someone else's role of that name: creating again would be refused anyway; nothing to replay.
    if (current) return { applied: true, settled: true, text: translate(locale, '核对结果：已有名为「{0}」的角色，但说明或权限与要创建的不同。请打开它核对后再修改。', [name]) }
    if (wait > 0) return { applied: false, settled: false, text: translate(locale, '核对结果：暂未找到角色「{0}」，但实例可能仍在处理。请 {1} 秒后再核对。', [name, wait]) }
    return { applied: false, settled: true, text: translate(locale, '核对结果：角色「{0}」不存在，创建没有生效，可以重新创建。', [name]) }
  }
  if (!current) return { applied: false, settled: true, gone: true, text: translate(locale, '核对结果：角色「{0}」已不存在，无法保存修改。', [name]) }
  if (sameContent(current, plan)) return { applied: true, settled: true, text: translate(locale, '核对结果：角色「{0}」已是要保存的说明和权限，保存已经生效。', [name]) }
  if (wait > 0) return notYet()
  return { applied: false, settled: true, text: translate(locale, '核对结果：角色「{0}」的说明或权限与要保存的不同，保存没有生效，可以重新保存。', [name]) }
}
