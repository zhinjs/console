/**
 * Avatar addresses for the chat workspace (QQ-style: every message, member and conversation shows
 * a picture, falling back to initials).
 *
 * An address the Host sends always wins: message senders (`sender.avatar`, live and in history),
 * member rows (`avatar`), friends / groups / channels (`avatar`). Without one, QQ personal-number
 * adapters (ICQQ, Milky, OneBot 11 / NapCat / Lagrange) address users and groups by QQ number, and
 * QQ serves their public avatars at stable qlogo addresses, so those are derived here. Otherwise
 * the initials are shown.
 */

const QQ_NUMBER = /^[1-9]\d{4,11}$/u

/** Adapter types whose user / group ids are QQ numbers. */
export function usesQqNumbers(adapter) {
  const key = String(adapter ?? '').trim().toLowerCase().replace(/^@zhin\.js\//u, '').replace(/^adapter-/u, '')
  if (!key) return false
  return key === 'icqq' || key.endsWith('/icqq')
    || key === 'milky' || key === 'napcat' || key === 'lagrange'
    || key === 'onebot11' || key === 'onebot-11' || key === 'onebot' || key === 'onebot-v11'
}

/**
 * Adapter types whose numeric reaction values are QQ face ids: every QQ-number adapter,
 * plus official QQ bots (guild channel reactions use the same face ids, though users are openids).
 */
export function usesQqFaces(adapter) {
  if (usesQqNumbers(adapter)) return true
  const key = String(adapter ?? '').trim().toLowerCase().replace(/^@zhin\.js\//u, '').replace(/^adapter-/u, '')
  return key === 'qq'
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
export function groupAvatarUrl(adapter, groupId, given) {
  const explicit = safeAvatarUrl(given)
  if (explicit) return explicit
  const id = String(groupId ?? '').trim()
  if (!usesQqNumbers(adapter) || !QQ_NUMBER.test(id)) return null
  return `https://p.qlogo.cn/gh/${id}/${id}/100`
}

/** Avatar of a conversation row / chat header: private chats show the peer, groups the group. */
export function conversationAvatarUrl(adapter, channelType, id, given) {
  if (channelType === 'private') return userAvatarUrl(adapter, id, given)
  if (channelType === 'group') return groupAvatarUrl(adapter, id, given)
  return safeAvatarUrl(given)
}

/** The Host-given picture of a member row (`avatar`, or Satori-shaped `user.avatar`). */
export function memberAvatarOf(member) {
  if (!member || typeof member !== 'object') return null
  return safeAvatarUrl(member.avatar) ?? safeAvatarUrl(member.user?.avatar)
}

/**
 * `userId -> picture` from what the Host sent: member rows first, then message senders (latest
 * wins). A sender's messages from before their avatar was known (a profile looked up after their
 * first message) then show it too.
 */
export function knownAvatarIndex(members, messages) {
  const index = new Map()
  for (const member of Array.isArray(members) ? members : []) {
    const id = String(member?.user_id ?? member?.id ?? member?.user?.id ?? '').trim()
    const avatar = memberAvatarOf(member)
    if (id && avatar) index.set(id, avatar)
  }
  for (const message of Array.isArray(messages) ? messages : []) {
    const id = String(message?.sender?.id ?? '').trim()
    const avatar = safeAvatarUrl(message?.sender?.avatar)
    if (id && avatar) index.set(id, avatar)
  }
  return index
}
