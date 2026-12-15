export interface ResolvedEndpointCapabilities {
  readonly listFriends: boolean
  readonly listGroups: boolean
  readonly listChannels: boolean
  readonly listGroupMembers: boolean
  readonly deleteFriend: boolean
  readonly kickGroupMember: boolean
  readonly muteGroupMember: boolean
  readonly setGroupAdmin: boolean
  readonly fromServer: boolean
}

export declare function isIcqqAdapter(adapter: string): boolean
export declare function isQqAdapter(adapter: string): boolean
export declare function resolveEndpointCapabilities(
  adapter: string,
  managementCapabilities?: readonly string[] | null,
): ResolvedEndpointCapabilities
