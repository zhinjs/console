export function usesQqNumbers(adapter: string | null | undefined): boolean
export function safeAvatarUrl(value: unknown): string | null
export function userAvatarUrl(adapter: string | null | undefined, userId: string | number | null | undefined, given?: unknown): string | null
export function groupAvatarUrl(adapter: string | null | undefined, groupId: string | number | null | undefined): string | null
export function conversationAvatarUrl(adapter: string | null | undefined, channelType: string, id: string | number | null | undefined): string | null
