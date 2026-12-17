export function usesQqNumbers(adapter: string | null | undefined): boolean
export function usesQqFaces(adapter: string | null | undefined): boolean
export function safeAvatarUrl(value: unknown): string | null
export function userAvatarUrl(adapter: string | null | undefined, userId: string | number | null | undefined, given?: unknown): string | null
export function groupAvatarUrl(adapter: string | null | undefined, groupId: string | number | null | undefined, given?: unknown): string | null
export function conversationAvatarUrl(adapter: string | null | undefined, channelType: string, id: string | number | null | undefined, given?: unknown): string | null
export function memberAvatarOf(member: unknown): string | null
export function knownAvatarIndex(members: readonly unknown[] | null | undefined, messages: readonly unknown[] | null | undefined): Map<string, string>
