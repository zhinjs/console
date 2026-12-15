export function pickMessageMediaRaw(data: Record<string, unknown> | undefined, pickLegacy: (data: Record<string, unknown> | undefined) => string | undefined): string | undefined
export type HistoryMediaKind = 'image' | 'video' | 'audio' | 'file'
export function historyMediaKind(type: string): HistoryMediaKind | null
export function isUnsavedHistoryMedia(type: string, data: Record<string, unknown> | undefined): boolean
export function unsavedHistoryMediaLabel(kind: HistoryMediaKind, t: (message: string) => string): string
export function normalizeMediaUrlInput(raw: string, kind?: 'image' | 'video' | 'audio'): string | null
