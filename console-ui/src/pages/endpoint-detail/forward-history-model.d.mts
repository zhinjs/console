import type { MessageContent } from '../../utils/parseComposerContent'

export interface ForwardEntry {
  id: string
  senderName: string
  senderId?: string
  timestamp?: number
  content: MessageContent
}

export interface ForwardMeta {
  title: string
  forwardId?: string
  inlineEntries: ForwardEntry[]
  previewLines: string[]
  count?: number
}

export function normalizeForwardEntry(raw: unknown, index?: number): ForwardEntry | null
export function normalizeForwardResponse(response: unknown): ForwardEntry[]
export function extractForwardMeta(data: unknown): ForwardMeta
