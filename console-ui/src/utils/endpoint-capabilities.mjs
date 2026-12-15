/**
 * Capability-driven adapter helpers aligned with `@zhin.js/console-protocol`
 * `ENDPOINT_MANAGEMENT_CAPABILITIES`.
 *
 * When `managementCapabilities` is advertised by the Host (`endpoint.list` / `endpoint.info`),
 * that list is the source of truth for all adapters (Slack, Discord, Lark, OneBot11, Telegram, etc.).
 * Only when `managementCapabilities` is absent (older Hosts) do we fall back to legacy adapter-name checks.
 */

export function isIcqqAdapter(adapter) {
  return adapter === 'icqq' || adapter.endsWith('/icqq') || adapter.includes('adapter-icqq')
}

export function isQqAdapter(adapter) {
  return adapter === 'qq' || adapter.endsWith('/qq') || adapter.includes('adapter-qq')
}

export function resolveEndpointCapabilities(adapter, managementCapabilities) {
  if (Array.isArray(managementCapabilities)) {
    const set = new Set(managementCapabilities)
    return {
      listFriends: set.has('listFriends'),
      listGroups: set.has('listGroups'),
      listChannels: set.has('listChannels'),
      listGroupMembers: set.has('listGroupMembers'),
      deleteFriend: set.has('deleteFriend'),
      kickGroupMember: set.has('kickGroupMember'),
      muteGroupMember: set.has('muteGroupMember'),
      setGroupAdmin: set.has('setGroupAdmin'),
      fromServer: true,
    }
  }

  const legacyIcqq = isIcqqAdapter(adapter)
  const legacyPrivateGroups = legacyIcqq || adapter === 'napcat'
  return {
    listFriends: legacyPrivateGroups,
    listGroups: legacyPrivateGroups,
    listChannels: true,
    listGroupMembers: legacyIcqq,
    deleteFriend: legacyPrivateGroups,
    kickGroupMember: legacyIcqq,
    muteGroupMember: legacyIcqq,
    setGroupAdmin: legacyIcqq,
    fromServer: false,
  }
}
