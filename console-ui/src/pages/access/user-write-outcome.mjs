import { translate } from '../../i18n/locale.mjs'
import { bindingKeys, readUsers } from './access-model.mjs'
import { TOKEN_CREATE_SETTLE_MS } from './token-create-outcome.mjs'

/**
 * A Console user write (create / display name / bindings / password reset / delete) whose outcome is
 * unknown: the Host may have applied it. The users page then locks every user write and offers only
 * 「核对」 (a read of the user list), like the roles page (`role-write-outcome.mjs`).
 */

/** After a timeout the Host may still be applying the write: a 「核对」 sooner than this that finds it not applied does not unlock yet. */
export const USER_WRITE_SETTLE_MS = TOKEN_CREATE_SETTLE_MS

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const sameBindings = (user, plan) => JSON.stringify(bindingKeys(user.bindings)) === JSON.stringify(bindingKeys(plan.bindings))

/** Whether the write a plan describes shows on the user as listed now. */
function applied(user, plan) {
  switch (plan.action) {
    case 'profile': return user.displayName === plan.displayName
    case 'bindings': return sameBindings(user, plan)
    // The password is never read back: its change time must have moved.
    case 'password': return (user.passwordChangedAt ?? 0) > (plan.passwordChangedAt ?? 0)
    default: return false
  }
}

/** The two settled answers for a change to an existing user (`t` fills in the name). */
function changeText(action, took, t) {
  if (action === 'profile') return took ? t('核对结果：用户「{0}」已是要保存的显示名，保存已经生效。') : t('核对结果：用户「{0}」的显示名与要保存的不同，保存没有生效，可以重新保存。')
  if (action === 'bindings') return took ? t('核对结果：用户「{0}」已是要保存的角色，保存已经生效。') : t('核对结果：用户「{0}」的角色与要保存的不同，保存没有生效，可以重新保存。')
  if (action === 'password') return took ? t('核对结果：用户「{0}」的密码在提交之后有过修改，重置应已生效。如果新密码无法登录，请再重置一次。') : t('核对结果：用户「{0}」的密码修改时间没有变化，重置没有生效，可以重新重置。')
  return t('核对结果：用户「{0}」仍然存在，删除没有执行，可以重新删除。')
}

/**
 * 「核对」 from a fresh `iam.users.list` reply. `plan` is
 * `{ action, username, id?, displayName?, bindings?, passwordChangedAt?, existed?, since }` (`since`: when the
 * request failed, by the browser's clock, only compared with `now`; `passwordChangedAt`: as listed
 * before the reset; `existed`: that username was listed before the create). Returns `{ applied, settled, gone?, text }` (`gone`: the user being changed no
 * longer exists); the page unlocks once `settled`. Not applied sooner than `USER_WRITE_SETTLE_MS`
 * after the failure is not settled. A reply without a user list decides nothing: it throws.
 */
export function userWriteCheck(payload, plan, locale = 'zh-CN', now = Date.now()) {
  if (!isRecord(payload) || !Array.isArray(payload.users)) throw new TypeError('The user list is not readable')
  const users = readUsers(payload)
  const name = plan.username
  // A known id decides alone: a namesake created since is another user.
  const current = plan.id ? users.find(user => user.id === plan.id) : users.find(user => user.username === name)
  const wait = Math.ceil(((Number.isFinite(plan.since) ? plan.since : -Infinity) + USER_WRITE_SETTLE_MS - now) / 1000)
  const t = (message, values = [name]) => translate(locale, message, values)
  const done = { applied: true, settled: true }
  const pending = { applied: false, settled: false }
  const refused = { applied: false, settled: true }

  if (plan.action === 'create') {
    if (!current) {
      return wait > 0
        ? { ...pending, text: t('核对结果：暂未找到用户「{0}」，但 Host 可能仍在处理。请 {1} 秒后再核对。', [name, wait]) }
        : { ...refused, text: t('核对结果：用户「{0}」不存在，创建没有生效，可以重新创建。') }
    }
    // The Host refuses a taken username: the user found is the earlier one, with its own password.
    if (plan.existed) return { ...refused, text: t('核对结果：用户「{0}」在这次创建之前就已存在，创建没有执行。请换一个用户名。') }
    if (current.displayName === plan.displayName && sameBindings(current, plan)) return { ...done, text: t('核对结果：用户「{0}」已存在，显示名和角色与要创建的一致，创建已经生效。') }
    // The Host adds the bindings after the user itself: a difference right away may still go away.
    if (wait > 0) return { ...pending, text: t('核对结果：用户「{0}」已存在，但显示名或角色与要创建的不同，Host 可能仍在处理。请 {1} 秒后再核对。', [name, wait]) }
    return { ...done, text: t('核对结果：已有名为「{0}」的用户，但显示名或角色与要创建的不同。请在列表里核对后再修改。') }
  }
  if (plan.action === 'delete' && !current) return { ...done, text: t('核对结果：用户「{0}」已不存在，删除已经生效。') }
  if (!current) return { ...refused, gone: true, text: t('核对结果：用户「{0}」已不存在，无法保存修改。') }
  if (applied(current, plan)) return { ...done, text: changeText(plan.action, true, t) }
  if (wait > 0) return { ...pending, text: t('核对结果：用户「{0}」暂时还是原来的样子，但 Host 可能仍在处理。请 {1} 秒后再核对。', [name, wait]) }
  return { ...refused, text: changeText(plan.action, false, t) }
}
