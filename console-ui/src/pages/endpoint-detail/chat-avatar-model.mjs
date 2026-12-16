/**
 * Avatar addresses for the chat workspace (QQ-style: every message, member and conversation shows
 * a picture, falling back to initials).
 *
 * The Host does not send sender avatars yet. QQ personal-number adapters (ICQQ, OneBot 11 /
 * NapCat / Lagrange) address users and groups by QQ number, and QQ serves their public avatars at
 * stable qlogo addresses, so those are derived here. Other platforms (and QQ official bots, whose
 * ids are openids) get no derived address: the initials are shown instead.
 */

const QQ_NUMBER = /^[1-9]\d{4,11}$/u

/** Adapter types whose user / group ids are QQ numbers. */
export function usesQqNumbers(adapter) {
  const key = String(adapter ?? '').trim().toLowerCase().replace(/^@zhin\.js\//u, '').replace(/^adapter-/u, '')
  if (!key) return false
  return key === 'icqq' || key.endsWith('/icqq') || key.includes('adapter-icqq')
    || key === 'napcat' || key === 'lagrange'
    || key === 'onebot11' || key === 'onebot-11' || key === 'onebot' || key === 'onebot-v11'
}

/** A safe http(s) avatar address given by the Host, or null. */
export function safeAvatarUrl(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^https?:\/\/[^\s]+$/iu.test(trimmed) ? trimmed : null
}

/** Avatar of a user (message sender, group member, private chat, the bot itself). */
export function userAvatarUrl(adapter, userId, given) {
  const explicit = safeAvatarUrl(given)
  if (explicit) return explicit
  const id = String(userId ?? '').trim()
  if (!usesQqNumbers(adapter) || !QQ_NUMBER.test(id)) return null
  return `https://q1.qlogo.cn/g?b=qq&nk=${id}&s=100`
}

/** Avatar of a group conversation. */
export function groupAvatarUrl(adapter, groupId) {
  const id = String(groupId ?? '').trim()
  if (!usesQqNumbers(adapter) || !QQ_NUMBER.test(id)) return null
  return `https://p.qlogo.cn/gh/${id}/${id}/100`
}

/** Avatar of a conversation row / chat header: private chats show the peer, groups the group. */
export function conversationAvatarUrl(adapter, channelType, id) {
  if (channelType === 'private') return userAvatarUrl(adapter, id)
  if (channelType === 'group') return groupAvatarUrl(adapter, id)
  return null
}
