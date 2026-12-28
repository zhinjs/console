import { translate } from '../i18n/locale.mjs'
import { serverCodeOf } from '../components/status-state-model.mjs'
import { TOKEN_CREATE_SETTLE_MS, tokenCreateUnknown } from '../pages/access/token-create-outcome.mjs'
import { principalName, readIdentityMe, readPrincipals, settlePrincipalLists } from './chat-identity-model.mjs'
import { blockKey, settleBlockLists } from './chat-blocks-model.mjs'

/**
 * Writes on 聊天成员 (rename / split / merge, block / unblock, 设为全局 owner) whose outcome is unknown:
 * the Host may have applied them. A merge or split moves role grants and an owner grant is a
 * permission, so the page locks further writes of that kind and offers only 「核对」 (a read).
 *
 * Each check returns `{ applied, settled, text, incomplete? }` (`incomplete`: only a part was applied). `settled` unlocks; not applied sooner than
 * `CHAT_WRITE_SETTLE_MS` after the failure is not settled (the instance may still be applying it).
 * A reply that cannot decide (no list, or the adapter concerned did not answer) throws.
 */
export const CHAT_WRITE_SETTLE_MS = TOKEN_CREATE_SETTLE_MS

/**
 * Whether a failed write may have been applied anyway: the rules of issuing a token, plus a 500
 * without a code. The Host merges and splits in several steps without a transaction, and answers a
 * failure in the middle that way.
 */
export function chatWriteUnknown(error) {
  return tokenCreateUnknown(error) || (Number(error?.details?.httpStatus) === 500 && !serverCodeOf(error))
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const sameIdentity = (left, right) => left.adapter === right.adapter && left.userId === right.userId
const holds = (person, identity) => person.identities.some(item => sameIdentity(item, identity))
/** The name as the Host stores it (`cleanChatDisplayName`): no control characters, trimmed, 64 characters. */
const storedName = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/gu, '').trim().slice(0, 64)

/** A 200 without the list is no answer: it must not read as 「nobody there」. */
const requireList = (results, field) => results.map(result => result.status === 'fulfilled' && !(isRecord(result.value) && Array.isArray(result.value[field]))
  ? { status: 'rejected', reason: new TypeError(`The reply has no ${field}`) } : result)

/**
 * Whether a reply covers `adapter`: an unscoped list, or that adapter's own. The permissions may have
 * been narrowed since the write, so 「not listed」 only counts where the lists asked for would show it.
 */
const covers = (requests, results, adapter) => requests.some((request, index) => results[index]?.status === 'fulfilled' && (!request.key || request.key === adapter))

const RANK = ['trusted', 'admin', 'owner']
/** Whether `person` holds each of `roles` at its scope, or a higher one (what a move leaves behind). */
const holdsRoles = (person, roles) => roles.every(role => person.roles.some(item => item.level === role.level && item.key === role.key && RANK.indexOf(item.role) >= RANK.indexOf(role.role)))

const applied = text => ({ applied: true, settled: true, text })
const notApplied = text => ({ applied: false, settled: true, text })

/** Not there yet: undecided until the settle time has passed, then `text`. */
function absent(plan, text, locale, now) {
  const wait = Math.ceil(((Number.isFinite(plan.since) ? plan.since : -Infinity) + CHAT_WRITE_SETTLE_MS - now) / 1000)
  if (wait > 0) return { applied: false, settled: false, text: translate(locale, '核对结果：暂时还没有看到这次修改，但 Host 可能仍在处理。请 {0} 秒后再核对。', [wait]) }
  return notApplied(text)
}

/** Like `absent`, for a write that was applied in part and will not finish any more. */
function partly(plan, text, locale, now) {
  const result = absent(plan, text, locale, now)
  return result.settled ? { ...result, incomplete: true } : result
}

/** 「核对」 a rename / split / merge from `Promise.allSettled` over `listPlan.requests` (`principalsListPlan`). */
export function memberWriteCheck(listPlan, results, plan, locale = 'zh-CN', now = Date.now()) {
  const replies = requireList(results, 'principals')
  const settled = settlePrincipalLists(listPlan, replies)
  if ('error' in settled) throw settled.error
  const people = readPrincipals(settled.payload)
  const answered = identities => {
    if (!identities.every(identity => covers(listPlan.requests.map(item => item.request), replies, identity.adapter))) throw new Error('The adapters concerned did not answer')
  }
  const find = id => people.find(person => person.id === id)
  const name = principalName(plan.principal)
  const gone = person => notApplied(translate(locale, '核对结果：「{0}」已不在成员名单里，请先看一下最新名单。', [principalName(person)]))

  if (plan.kind === 'rename') {
    const current = find(plan.principal.id)
    if (!current) { answered(plan.principal.identities); return gone(plan.principal) }
    const next = storedName(plan.name)
    if (storedName(current.displayName) === next.trim()) {
      return applied(next ? translate(locale, '核对结果：名字已是「{0}」，改名已经生效。', [next]) : translate(locale, '核对结果：「{0}」的名字已清除，改名已经生效。', [name]))
    }
    return absent(plan, translate(locale, '核对结果：「{0}」的名字没有变，改名没有生效，可以重新改名。', [name]), locale, now)
  }
  if (plan.kind === 'split') {
    const identity = `${plan.identity.adapter} / ${plan.identity.userId}`
    const holder = people.find(person => holds(person, plan.identity))
    if (!holder) { answered([plan.identity]); return notApplied(translate(locale, '核对结果：成员名单里已没有 {0}，请先看一下最新名单。', [identity])) }
    if (holder.id !== plan.principal.id) {
      // The Host moves the identity first, then the roles of its adapter when nobody else stays there.
      const stays = plan.principal.identities.some(item => item.adapter === plan.identity.adapter && !sameIdentity(item, plan.identity))
      const moving = stays ? [] : plan.principal.roles.filter(role => role.level !== 'global' && role.key.split('/')[0] === plan.identity.adapter)
      if (!holdsRoles(holder, moving)) return partly(plan, translate(locale, '核对结果：{0} 已从「{1}」拆出，但聊天角色没有全部移过去。请核对两个人的角色。', [identity, name]), locale, now)
      return applied(translate(locale, '核对结果：{0} 已不在「{1}」名下，拆分已经生效。', [identity, name]))
    }
    return absent(plan, translate(locale, '核对结果：{0} 仍在「{1}」名下，拆分没有生效，可以重新拆分。', [identity, name]), locale, now)
  }
  const into = find(plan.principal.id)
  if (find(plan.from.id)) {
    if (!into) { answered(plan.principal.identities); return gone(plan.principal) }
    return absent(plan, translate(locale, '核对结果：「{0}」仍是单独的人，归并没有完成，可以重新归并。', [principalName(plan.from)]), locale, now)
  }
  answered(plan.from.identities)
  if (into && plan.from.identities.some(identity => holds(into, identity))) {
    // The Host moves the identities first (a person without any is not listed), then roles and the Console link.
    if (!holdsRoles(into, plan.from.roles) || (plan.from.consoleLink && !into.consoleLink)) {
      return partly(plan, translate(locale, '核对结果：「{0}」的身份已在「{1}」名下，但聊天角色或 Console 链接没有全部移过去。请核对「{1}」的角色。', [principalName(plan.from), name]), locale, now)
    }
    return applied(translate(locale, '核对结果：「{0}」的身份已在「{1}」名下，归并已经生效。', [principalName(plan.from), name]))
  }
  return gone(plan.from)
}

/** 「核对」 a block / unblock from `Promise.allSettled` over `requests` (`blocksListRequests(adapters)`). */
export function blockWriteCheck(requests, results, adapters, plan, locale = 'zh-CN', now = Date.now()) {
  const replies = requireList(results, 'blocks')
  const settled = settleBlockLists(requests, replies, adapters)
  if ('error' in settled) throw settled.error
  // A global block is only in the global list.
  if (!covers(requests, replies, plan.block.key === '' ? '' : plan.block.adapter)) throw new Error('The scope concerned did not answer')
  const listed = settled.blocks.some(block => blockKey(block) === blockKey(plan.block))
  if (plan.kind === 'block') {
    return listed ? applied(translate(locale, '核对结果：{0} 已在黑名单里，拉黑已经生效。', [plan.label]))
      : absent(plan, translate(locale, '核对结果：{0} 不在黑名单里，拉黑没有生效，可以重新拉黑。', [plan.label]), locale, now)
  }
  return listed ? absent(plan, translate(locale, '核对结果：{0} 仍在黑名单里，解除没有生效，可以重新解除。', [plan.label]), locale, now)
    : applied(translate(locale, '核对结果：{0} 已不在黑名单里，解除已经生效。', [plan.label]))
}

/** 「核对」 设为全局 owner from a fresh `chat-identities.me` reply. */
export function ownerWriteCheck(payload, plan, locale = 'zh-CN', now = Date.now()) {
  // `me` always says something about the caller; without a person it is a bare object.
  if (!isRecord(payload)) throw new TypeError('The identity reply is not readable')
  const { principal } = readIdentityMe(payload)
  if (principal?.id !== plan.principalId) return absent(plan, translate(locale, '核对结果：你链接的聊天身份已经变了，无法判断「{0}」是否已是全局 owner。请在聊天角色里查看。', [plan.name]), locale, now)
  if (principal.roles.some(role => role.role === 'owner' && role.level === 'global')) {
    return applied(translate(locale, '核对结果：「{0}」已是全局 owner，设置已经生效。', [principalName(principal)]))
  }
  return absent(plan, translate(locale, '核对结果：「{0}」还不是全局 owner，设置没有生效，可以重新设置。', [plan.name]), locale, now)
}
