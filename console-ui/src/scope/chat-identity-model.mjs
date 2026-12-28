/**
 * Chat members (ADR 0060 §2 / §7): people behind chat identities, their platform identities, roles
 * and the one-to-one link to a Console user. RPC names and wire shapes come from
 * `@zhin.js/console` (`CHAT_PRINCIPALS_RPC`, `ConsoleChatPrincipal`, …). Older Hosts do
 * not serve these RPC; that is detected per call (`isMissingIdentityRpc`) and the entries are hidden.
 */
import { CHAT_PRINCIPALS_RPC, CHAT_PRINCIPALS_RPC_PERMISSIONS, CONSOLE_CHAT_ROLES } from '@zhin.js/console'
import { statusFromError } from '../components/status-state-model.mjs'
import { SCOPE_LEVELS, parseScopeKey, scopeKey } from './scope-tree.mjs'
import { CHAT_ROLES_RPC } from './chat-roles-model.mjs'
import { startVisiblePolling } from '../hooks/visible-polling.mjs'

export { CHAT_PRINCIPALS_RPC }

/** 「我的聊天身份」 (`chat-identities.me` / bind codes) needs `self.chat-identity` (ADR 0060 Q4), per the protocol's table. */
export const CHAT_IDENTITY_SELF_PERMISSION = CHAT_PRINCIPALS_RPC_PERMISSIONS[CHAT_PRINCIPALS_RPC.ME]

const ROLES = CONSOLE_CHAT_ROLES
const LEVELS = SCOPE_LEVELS
const LINK_METHODS = ['implicit', 'code', 'manual', 'import', 'console']
const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value ? value : undefined
const time = value => Number.isFinite(value) && value > 0 ? value : undefined

/**
 * Whether a Host refused because it does not know the RPC (older Host): not listed in its
 * permission map (`unmapped`), `未知请求`, or an explicit unsupported answer.
 */
export function isMissingIdentityRpc(error) {
  const status = statusFromError(error)
  if (status.kind === 'unsupported') return true
  const message = typeof status.message === 'string' ? status.message : ''
  return status.serverCode === 'unmapped' || status.serverCode === 'unknown_rpc' || /未登记权限|未知请求|not registered with a Console permission/u.test(message)
}

function readIdentity(item) {
  if (!isRecord(item) || !text(item.adapter) || !text(item.userId)) return null
  return Object.freeze({
    adapter: item.adapter, userId: item.userId,
    ...(LINK_METHODS.includes(item.linkMethod) ? { linkMethod: item.linkMethod } : {}),
    ...(time(item.linkedAt) ? { linkedAt: item.linkedAt } : {}),
    ...(time(item.lastSeenAt) ? { lastSeenAt: item.lastSeenAt } : {}),
    ...(text(item.lastDisplayName) ? { lastDisplayName: item.lastDisplayName } : {}),
    ...(text(item.principalId) ? { principalId: item.principalId } : {}),
    // zhinjs/zhin#1250 第 87 批 (ADR 0060 §5.4): an id on a simulation adapter nobody speaks as. Optional: older Hosts omit it.
    ...(item.simulatedSender === true ? { simulatedSender: true } : {}),
  })
}

function readRole(item) {
  if (!isRecord(item) || !ROLES.includes(item.role) || !LEVELS.includes(item.level) || typeof item.key !== 'string') return null
  if (item.redacted === true) return Object.freeze({ level: item.level, key: item.key, role: item.role, redacted: true })
  return Object.freeze({ level: item.level, key: item.key, role: item.role,
    ...(text(item.adapter) ? { adapter: item.adapter } : {}), ...(text(item.userId) ? { userId: item.userId } : {}),
    ...(text(item.grantedBy) ? { grantedBy: item.grantedBy } : {}), ...(text(item.grantedByName) ? { grantedByName: item.grantedByName } : {}) })
}

export function readPrincipal(item) {
  if (!isRecord(item) || !text(item.id)) return null
  const identities = Array.isArray(item.identities) ? item.identities.map(readIdentity).filter(Boolean) : []
  const roles = Array.isArray(item.roles) ? item.roles.map(readRole).filter(Boolean) : []
  const link = isRecord(item.consoleLink) && text(item.consoleLink.consoleUserId) ? Object.freeze({
    consoleUserId: item.consoleLink.consoleUserId,
    ...(text(item.consoleLink.consoleDisplayName) ? { consoleDisplayName: item.consoleLink.consoleDisplayName } : {}),
    ...(text(item.consoleLink.linkedVia) ? { linkedVia: item.consoleLink.linkedVia } : {}),
  }) : undefined
  return Object.freeze({
    id: item.id, stored: item.id.startsWith('cp_'),
    ...(text(item.displayName) ? { displayName: item.displayName } : {}),
    identities: Object.freeze(identities), roles: Object.freeze(roles),
    ...(Number.isInteger(item.hiddenIdentities) && item.hiddenIdentities > 0 ? { hiddenIdentities: item.hiddenIdentities } : {}),
    ...(link ? { consoleLink: link } : {}),
    ...(item.unverified === true ? { unverified: true } : {}),
  })
}

/** `chat-principals.list` reply → people (malformed rows dropped), most recently seen first. */
export function readPrincipals(payload) {
  const rows = isRecord(payload) && Array.isArray(payload.principals) ? payload.principals : []
  return rows.map(readPrincipal).filter(Boolean)
    .sort((left, right) => (lastSeen(right) ?? 0) - (lastSeen(left) ?? 0) || principalName(left).localeCompare(principalName(right)))
}

/** `chat-identities.recent` reply → identities. */
export function readRecentIdentities(payload) {
  const rows = isRecord(payload) && Array.isArray(payload.identities) ? payload.identities : []
  return rows.map(readIdentity).filter(Boolean)
}

/**
 * `simulatedSendersOmitted` of a `chat-identities.recent` reply (zhinjs/zhin#1250 第 87 批): aliases
 * of simulation adapters whose typed-in senders are never recorded, so they never appear in the
 * list. Empty for older Hosts.
 */
export function readSimulatedSendersOmitted(payload) {
  const list = isRecord(payload) && Array.isArray(payload.simulatedSendersOmitted) ? payload.simulatedSendersOmitted : []
  return [...new Set(list.filter(alias => typeof alias === 'string' && alias))]
}

/** Whether every identity of the person is a simulated sender (it never speaks, so it has no 「最近发言」). */
export function isSimulatedOnly(principal) {
  return principal.identities.length > 0 && principal.identities.every(identity => identity.simulatedSender === true)
}

/** `chat-identities.me` reply. */
export function readIdentityMe(payload) {
  const record = isRecord(payload) ? payload : {}
  const principal = readPrincipal(record.principal)
  return Object.freeze({
    ...(principal ? { principal } : {}),
    ...(isRecord(record.pendingCode) && time(record.pendingCode.expiresAt) ? { pendingCodeExpiresAt: record.pendingCode.expiresAt } : {}),
    suggestGlobalOwner: record.suggestGlobalOwner === true,
  })
}

/** `chat-identities.bind-code.create` reply. */
export function readBindCode(payload) {
  if (!isRecord(payload) || !text(payload.code) || !time(payload.expiresAt)) {
    // The Host answered success: the code may exist, its text did not arrive.
    throw Object.assign(new Error('Malformed bind code reply'), { details: { transport: 'invalid-response' } })
  }
  return Object.freeze({ code: payload.code, expiresAt: payload.expiresAt })
}

/** What to send in a private chat with the bot. */
export function bindInstruction(code, locale = 'zh-CN') {
  return locale === 'en' ? `bind ${code}` : `绑定 ${code}`
}

/** `m:ss` until `expiresAt`; `0:00` when expired. */
export function bindCountdown(expiresAt, now = Date.now()) {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * While a bind code is open, look again every `intervalMs` so 「已绑定」 shows once the chat side used it.
 * Only a visible tab polls (and a tab that becomes visible again looks at once); `tick(now)` moves the
 * countdown before each look. Once the code has expired it looks one last time and stops for good.
 * Returns the function that stops it. `now` and `env` exist for tests.
 */
export function startBindCodePolling({ expiresAt, tick, refresh, intervalMs = 4000, now = Date.now, env = globalThis }) {
  if (now() >= expiresAt) return () => {}
  let stopped = false
  const stop = () => { if (!stopped) { stopped = true; stopPolling() } }
  const stopPolling = startVisiblePolling(() => {
    if (stopped) return
    const current = now()
    tick(current)
    // The last look after expiry still catches a code used in the final interval.
    if (current >= expiresAt) stop()
    refresh()
  }, intervalMs, env)
  return stop
}

export function principalName(principal) {
  if (principal.displayName) return principal.displayName
  const named = principal.identities.find(identity => identity.lastDisplayName)
  return named?.lastDisplayName ?? principal.identities[0]?.userId ?? principal.id
}

export function lastSeen(principal) {
  const times = principal.identities.map(identity => identity.lastSeenAt).filter(Boolean)
  return times.length ? Math.max(...times) : undefined
}

/** Whether the person holds a global grant (merging / splitting / renaming it needs global iam.manage). */
export function holdsGlobalRole(principal) {
  return principal.roles.some(role => role.level === 'global')
}

/**
 * Actions the Console offers on a person. The Host checks again; this only hides what would be
 * refused: everything needs `iam.manage`, a person with a global grant a global binding.
 */
export function principalActions(principal, { manage, globalManage }) {
  const allowed = manage && (!holdsGlobalRole(principal) || globalManage) && principal.stored
  return Object.freeze({
    rename: allowed,
    merge: allowed,
    split: allowed && principal.identities.length > 1,
    needsGlobal: holdsGlobalRole(principal) && !globalManage,
  })
}

/** People whose name, id, identity id / display name or Console link match the query (case-insensitive). */
export function filterPrincipals(principals, query) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (!needle) return principals
  return principals.filter(principal => [principal.id, principal.displayName, principal.consoleLink?.consoleDisplayName, principal.consoleLink?.consoleUserId,
    ...principal.identities.flatMap(identity => [identity.userId, identity.lastDisplayName, `${identity.adapter}:${identity.userId}`])]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(needle)))
}

/** `grantedByName` when the grantor is a linked Console user (ADR 0060 Q12), else the raw `grantedBy`. */
export function grantorLabel(entry) {
  return entry?.grantedByName ?? entry?.grantedBy
}

/**
 * Grant picker candidates for a scope: recent speakers first, then known people's identities —
 * only identities on `alias` below 全局 (a grant there only counts on its own adapter). One row
 * per identity; `query` filters by id, display name or person name.
 */
export function grantCandidates({ recent = [], principals = [], alias = null, query = '' }) {
  const rows = new Map()
  const add = (identity, source, person) => {
    if (alias && identity.adapter !== alias) return
    const key = `${identity.adapter}\u0000${identity.userId}`
    if (rows.has(key)) return
    rows.set(key, Object.freeze({ key, adapter: identity.adapter, userId: identity.userId, source,
      label: identity.lastDisplayName ?? (person ? principalName(person) : identity.userId),
      ...(person ? { personName: principalName(person), principalId: person.id } : identity.principalId ? { principalId: identity.principalId } : {}),
      ...(identity.lastSeenAt ? { lastSeenAt: identity.lastSeenAt } : {}),
      ...(identity.simulatedSender ? { simulatedSender: true } : {}) }))
  }
  for (const identity of recent) add(identity, 'recent')
  for (const person of principals) for (const identity of person.identities) add(identity, 'person', person)
  const needle = String(query ?? '').trim().toLowerCase()
  const list = [...rows.values()]
  return needle ? list.filter(row => [row.userId, row.label, row.personName, row.adapter].some(value => typeof value === 'string' && value.toLowerCase().includes(needle))) : list
}

/** `chat-principals.list` / `chat-identities.recent` body for a Console scope (`{}` = global). */
export function principalsListRequest(scope = {}) {
  const key = scopeKey(scope)
  const level = key === null || key === '' ? 'global' : parseScopeKey(key).level
  return { type: CHAT_PRINCIPALS_RPC.LIST, ...(level === 'global' ? {} : { level, key }) }
}

/**
 * The `chat-principals.list` requests of the 聊天成员 page: `{ requests: [{ adapter?, request }], skipped }`.
 * The Host answers an unscoped list only for global `iam.manage`; a manager scoped to some adapters
 * asks once per adapter (`level: 'adapter'`, which the Host checks against that adapter). An alias
 * that is not a valid scope key is skipped (`skipped`), never widened to an unscoped request. With
 * no adapters at all the unscoped request is sent, and the Host's refusal names the permission.
 */
export function principalsListPlan(adapters = []) {
  const list = [...new Set(adapters.filter(alias => typeof alias === 'string' && alias))]
  if (!list.length) return { requests: [{ request: principalsListRequest() }], skipped: [] }
  const requests = [], skipped = []
  for (const adapter of list) {
    const key = scopeKey({ adapter })
    if (key) requests.push({ adapter, request: { type: CHAT_PRINCIPALS_RPC.LIST, level: 'adapter', key } })
    else skipped.push(adapter)
  }
  return { requests, skipped }
}

/**
 * The page's list from `Promise.allSettled` over `plan.requests`: `{ payload, failedAdapters }` when
 * at least one reply arrived (adapters that failed or were skipped are named, the rest is shown),
 * `{ error }` when every request failed.
 */
export function settlePrincipalLists(plan, results) {
  const payloads = [], failed = [...plan.skipped], errors = []
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') payloads.push(result.value)
    else { errors.push(result.reason); if (plan.requests[index]?.adapter) failed.push(plan.requests[index].adapter) }
  })
  if (!payloads.length && errors.length) return { error: errors[0] }
  return { payload: payloads.length === 1 ? payloads[0] : mergePrincipalPayloads(payloads), failedAdapters: failed }
}

/**
 * One list from per-adapter `chat-principals.list` replies: a person on several of these adapters
 * appears in each reply with only that adapter's identities, so the identities are united and the
 * hidden count is what is left of the person's total.
 */
export function mergePrincipalPayloads(payloads) {
  const people = new Map()
  for (const payload of payloads) {
    const rows = isRecord(payload) && Array.isArray(payload.principals) ? payload.principals : []
    for (const row of rows) {
      if (!isRecord(row) || !text(row.id)) continue
      const identities = Array.isArray(row.identities) ? row.identities.filter(isRecord) : []
      const total = identities.length + (Number.isInteger(row.hiddenIdentities) && row.hiddenIdentities > 0 ? row.hiddenIdentities : 0)
      const previous = people.get(row.id)
      if (!previous) {
        people.set(row.id, { row, identities: [...identities], total, unverified: row.unverified === true })
        continue
      }
      const seen = new Set(previous.identities.map(item => `${item.adapter}\u0000${item.userId}`))
      for (const identity of identities) if (!seen.has(`${identity.adapter}\u0000${identity.userId}`)) previous.identities.push(identity)
      previous.total = Math.max(previous.total, total)
      previous.unverified ||= row.unverified === true
    }
  }
  return {
    principals: [...people.values()].map(({ row, identities, total, unverified }) => {
      const { hiddenIdentities: _hidden, unverified: _unverified, ...rest } = row
      const hidden = Math.max(0, total - identities.length)
      return { ...rest, identities, ...(hidden ? { hiddenIdentities: hidden } : {}), ...(unverified ? { unverified: true } : {}) }
    }),
  }
}

export function recentIdentitiesRequest(scope = {}, limit = 50) {
  const key = scopeKey(scope)
  const level = key === null || key === '' ? 'global' : parseScopeKey(key).level
  return { type: CHAT_PRINCIPALS_RPC.IDENTITIES_RECENT, level, ...(level === 'global' ? {} : { key }), limit }
}

export const mergeRequest = (intoId, fromId) => ({ type: CHAT_PRINCIPALS_RPC.MERGE, into: { principalId: intoId }, from: { principalId: fromId } })
export const splitRequest = identity => ({ type: CHAT_PRINCIPALS_RPC.SPLIT, adapter: identity.adapter, userId: identity.userId })
export const renameRequest = (principalId, displayName) => ({ type: CHAT_PRINCIPALS_RPC.RENAME, principalId, displayName: String(displayName ?? '').trim() })

/**
 * ADR 0060 §3.1 「设为全局 owner」: a global `chat-roles.grant` of `owner` for one identity of the
 * caller's own person (the grant belongs to the person, so it counts for every identity). The
 * Host requires a global iam.manage and audits it as `chat-roles.grant`.
 */
export function promoteGlobalOwnerRequest(principal) {
  // A simulated sender never speaks: the Host refuses a grant to it (400 `simulated-identity`).
  const identity = principal?.identities?.find(item => !item.simulatedSender)
  if (!identity) throw new Error('The person has no identity that speaks')
  return { type: CHAT_ROLES_RPC.GRANT, level: 'global', adapter: identity.adapter, userId: identity.userId, role: 'owner' }
}

/** Distinct adapter instance aliases of `endpoint.list` rows (the grant dialog's adapter choices). */
export function adapterAliases(rows) {
  return [...new Set((Array.isArray(rows) ? rows : []).map(row => row?.adapter).filter(value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/u.test(value)))].sort()
}

/** Authored labels (through i18n). */
export const LINK_METHOD_LABELS = Object.freeze({ implicit: '自动', code: '绑定码', manual: '运营者归并', import: '配置导入', console: 'Console 本人' })

/**
 * One step of 「已绑定」 detection while a bind code is open. `previous` is what the last successful read
 * of `chat-identities.me` showed: the linked person's id and its identities (`adapter\u0000userId`).
 * Only a `ready` read moves it (and not while the Host still holds the open code), so a refresh that
 * failed in between (no `me`, so no person) does not make the same person look newly linked on the
 * next good read. The code was used when the Host no longer holds it and the person is new or gained
 * an identity: a Console user who is already linked keeps the same person id when the code binds
 * another platform's identity to it.
 * Returns whether the code was just used (`linked`) and the snapshot to remember (`previous`).
 */
export function bindLinkStep({ previous, status, linkedId, identityKeys = [], codeOpen, pendingCodeExpiresAt }) {
  if (status !== 'ready') return { linked: false, previous }
  // The Host reads the pending code before the identities, so a read that still shows the code may
  // already carry the new identity: keep the snapshot from before until the code is gone.
  if (codeOpen && pendingCodeExpiresAt) return { linked: false, previous }
  const next = linkedId ? { id: linkedId, identityKeys: [...identityKeys] } : null
  const before = previous?.id === linkedId ? new Set(previous.identityKeys) : null
  const changed = !!linkedId && (!before || identityKeys.some(key => !before.has(key)))
  return { linked: !!(codeOpen && changed && !pendingCodeExpiresAt), previous: next }
}

/** `adapter\u0000userId` of each identity of the person (what bindLinkStep compares). */
export function identityKeysOf(principal) {
  return (principal?.identities ?? []).map(identity => `${identity.adapter}\u0000${identity.userId}`)
}
