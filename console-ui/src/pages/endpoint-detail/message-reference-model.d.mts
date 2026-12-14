export interface TextReference {
  id: string
  senderName: string
  summary: string
  /** Platform message id, when the row has one. */
  platformId?: string
  /** Taken as a native quote-reply (the conversation kind supported it when quoted). */
  native?: boolean
}
export function nativeQuoteAvailable(kinds: unknown, channelType: unknown): boolean
export type Translate = (message: string, values?: readonly unknown[]) => string
export const TEXT_REFERENCE_SUMMARY_LIMIT: number
export function textReferencePrefix(kind: 'quote' | 'forward', reference: TextReference, t: Translate): string
export function textReferenceSendOptions(
  drafts: { quote: TextReference | null; forward: TextReference | null },
  t: Translate,
): { textPrefix?: string; displayPrefixSegments?: Array<{ type: 'text'; data: { text: string } }> }
export function referenceSendOptions(
  drafts: { quote: TextReference | null; forward: TextReference | null },
  nativeQuote: boolean,
  t: Translate,
): {
  textPrefix?: string
  replyTo?: { messageId: string }
  displayPrefixSegments?: Array<{ type: 'text'; data: { text: string } } | { type: 'reply'; data: { message_id: string; senderName: string; summary: string } }>
}
export type CopySummaryResult = 'copied' | 'failed' | 'unavailable'
export function copyMessageSummary(
  text: string,
  clipboard: Pick<Clipboard, 'writeText'> | undefined,
  document: Document | undefined,
): Promise<CopySummaryResult>
