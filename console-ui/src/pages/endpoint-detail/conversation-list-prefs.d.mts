export interface ConversationPrefs { pinned: string[]; hidden: Record<string, number> }
export function emptyConversationPrefs(): ConversationPrefs
export function parseConversationPrefs(raw: unknown): ConversationPrefs
export function conversationPrefsKey(apiBase: string, adapter: string, endpointId: string): string
export function togglePinned(prefs: ConversationPrefs, key: string): ConversationPrefs
export function hideConversation(prefs: ConversationPrefs, key: string, at: number): ConversationPrefs
export function applyConversationPrefs<T extends { lastMessageAt?: number }>(
  entries: readonly T[],
  prefs: ConversationPrefs,
  options: { keyOf: (entry: T) => string; searching?: boolean; openKey?: string | null },
): Array<T & { pinned?: boolean }>
export function readConversationPrefs(apiBase: string, adapter: string, endpointId: string): ConversationPrefs
export function writeConversationPrefs(apiBase: string, adapter: string, endpointId: string, prefs: ConversationPrefs): void
