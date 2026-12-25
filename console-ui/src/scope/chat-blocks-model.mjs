/**
 * 黑名单 on 聊天成员: chat users the bot ignores (`chat-blocks.list|add|remove`, permission
 * `iam.manage`). Older Hosts do not serve these RPC; `isMissingIdentityRpc` tells, and the
 * section and its buttons are hidden.
 */
import { statusFromError } from '../components/status-state-model.mjs'
import { SCOPE_LEVELS, parseScopeKey, scopeKey } from './scope-tree.mjs'

export const CHAT_BLOCKS_RPC = Object.freeze({ LIST: 'chat-blocks.list', ADD: 'chat-blocks.add', REMOVE: 'chat-blocks.remove' })

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value ? value : undefined
const at = (level, key) => ({ level, ...(level === 'global' ? {} : { key }) })

function readBlock(item) {
  if (!isRecord(item) || !SCOPE_LEVELS.includes(item.level) || typeof item.key !== 'string' || !text(item.adapter) || !text(item.userId)) return null
  return Object.freeze({
    level: item.level, key: item.key, adapter: item.adapter, userId: item.userId,
    ...(text(item.displayName) ? { displayName: item.displayName } : {}),
    ...(text(item.blockedBy) ? { blockedBy: item.blockedBy } : {}),
    ...(Number.isFinite(item.blockedAt) && item.blockedAt > 0 ? { blockedAt: item.blockedAt } : {}),
  })
}

export const blockKey = block => `${block.key}\u0000${block.adapter}\u0000${block.userId}`

/** `chat-blocks.list` replies (one per managed adapter) → blocks, newest first, malformed rows dropped. */
export function readBlocks(payloads) {
  const rows = payloads.flatMap(payload => isRecord(payload) && Array.isArray(payload.blocks) ? payload.blocks : [])
  return [...new Map(rows.map(readBlock).filter(Boolean).map(block => [blockKey(block), block])).values()]
    .sort((left, right) => (right.blockedAt ?? 0) - (left.blockedAt ?? 0))
}

/** One request with a global `iam.manage` (no adapters), else one per managed adapter. */
export function blocksListRequests(adapters = []) {
  if (!adapters.length) return [{ type: CHAT_BLOCKS_RPC.LIST, level: 'global' }]
  return adapters.map(adapter => scopeKey({ adapter })).filter(Boolean).map(key => ({ type: CHAT_BLOCKS_RPC.LIST, level: 'adapter', key }))
}

/**
 * The list from `Promise.allSettled` over `blocksListRequests(adapters)`: `{ blocks, failedAdapters }`
 * when at least one reply arrived, `{ error }` when every request failed. An alias that is no scope
 * key was never asked for and counts as failed.
 */
export function settleBlockLists(requests, results, adapters = []) {
  const payloads = results.filter(result => result.status === 'fulfilled').map(result => result.value)
  const failure = results.find(result => result.status === 'rejected')
  if (!payloads.length) return { error: failure ? failure.reason : new Error(adapters.join(', ')) }
  const answered = new Set(requests.filter((_, index) => results[index]?.status === 'fulfilled').map(request => request.key))
  return { blocks: readBlocks(payloads), failedAdapters: adapters.filter(adapter => !answered.has(adapter)) }
}

/** Whether the person is an `owner` wherever the block applies: the Host never ignores them there. */
export function exemptFromBlock(block, person) {
  return (person?.roles ?? []).some(role => role.role === 'owner'
    && (role.level === 'global' || role.key === block.key || block.key.startsWith(`${role.key}/`)))
}

/** Blocks an identity at 全局 or on its own adapter. */
export const blockRequest = (identity, level) =>
  ({ type: CHAT_BLOCKS_RPC.ADD, ...at(level, identity.adapter), adapter: identity.adapter, userId: identity.userId })

export const unblockRequest = block =>
  ({ type: CHAT_BLOCKS_RPC.REMOVE, ...at(block.level, block.key), adapter: block.adapter, userId: block.userId })

/** The blocks that concern an identity of `person`: its own, and a global one on any identity of the same person. */
export function blocksOfIdentity(blocks, identity, person) {
  const same = (block, other) => block.adapter === other.adapter && block.userId === other.userId
  return blocks.filter(block => !exemptFromBlock(block, person)).filter(block => same(block, identity) || (block.level === 'global' && (person?.identities ?? []).some(other => same(block, other))))
}

/** Blocks whose id, name, adapter or scope matches the query (case-insensitive). */
export function filterBlocks(blocks, query) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (!needle) return blocks
  return blocks.filter(block => [block.userId, block.displayName, `${block.adapter}:${block.userId}`, block.key]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(needle)))
}

/** The object page a block's scope belongs to; null when the key is unreadable. */
export const blockScope = block => parseScopeKey(block.key)

const REFUSALS = Object.freeze({
  'target-owner': '对方是机器人主人，不能拉黑。请先撤销其所有者角色。',
  'target-admin': '对方是管理员。拉黑需要其管理员角色所在范围的 iam.manage 权限。',
  'chat-blocks-unpersisted': '没有保存：黑名单需要关系型项目数据库（sqlite / mysql / pg）。',
})

/** Authored text (through i18n) for a refusal the Console knows, else null (show the Host's message). */
export function blockRefusal(error) {
  const code = statusFromError(error).serverCode
  return typeof code === 'string' && Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : null
}
