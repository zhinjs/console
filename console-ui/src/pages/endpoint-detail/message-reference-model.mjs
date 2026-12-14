import { copyText } from '../clipboard-copy.mjs'

/**
 * "Quote" is a native quote-reply where the Host says the conversation kind has one
 * (`ConsoleEndpointSummary.kinds[kind].quote`, from the adapter's `messaging.quote`) and the message
 * has a platform message id: the Host then sends a canonical `reply` segment through the outbound
 * chain (`endpoint.send_message` with `replyTo`). Everywhere else (an older Host without `kinds`,
 * a platform without quote-replies, a row without a platform id) the reference stays a plain-text
 * prefix, and the controls are named after what they really do. "Forward" is always text.
 */

/** True when the Host says this conversation kind sends native quote-replies. */
export function nativeQuoteAvailable(kinds, channelType) {
  if (!kinds || typeof kinds !== 'object' || Array.isArray(kinds)) return false
  if (channelType !== 'private' && channelType !== 'group' && channelType !== 'channel') return false
  const facts = kinds[channelType]
  return !!facts && typeof facts === 'object' && facts.quote === true
}

/** Longest summary taken from the referenced message (the original id is never sent). */
export const TEXT_REFERENCE_SUMMARY_LIMIT = 96

/** The text line put in front of the outgoing message for a quote or forward draft. */
export function textReferencePrefix(kind, reference, t) {
  return kind === 'quote'
    ? t("引用 {0}: {1}", [reference.senderName, reference.summary])
    : t("转发 {0}: {1}", [reference.senderName, reference.summary])
}

/**
 * Send options for the current drafts: a native quote-reply (`replyTo`, echoed locally as a quote
 * card) when the quote draft was taken as one and still can be, otherwise the text prefix.
 */
export function referenceSendOptions(drafts, nativeQuote, t) {
  const quote = drafts.quote
  if (quote && quote.native === true && nativeQuote && typeof quote.platformId === 'string' && quote.platformId.trim()) {
    const messageId = quote.platformId.trim()
    return {
      replyTo: { messageId },
      displayPrefixSegments: [{ type: 'reply', data: { message_id: messageId, senderName: quote.senderName, summary: quote.summary } }],
    }
  }
  return textReferenceSendOptions(drafts, t)
}

/**
 * Text-quote send options for the current drafts. The local echo shows exactly the text that was sent, so a
 * text quote never looks like a platform quote card in the Console.
 */
export function textReferenceSendOptions(drafts, t) {
  const kind = drafts.quote != null ? 'quote' : drafts.forward != null ? 'forward' : null
  if (!kind) return {}
  const textPrefix = textReferencePrefix(kind, kind === 'quote' ? drafts.quote : drafts.forward, t)
  return { textPrefix, displayPrefixSegments: [{ type: 'text', data: { text: `${textPrefix}\n` } }] }
}

/**
 * Copies a message summary: `copied`, `failed` (the browser refused both the Clipboard API and the
 * compatibility path) or `unavailable` (no clipboard and no document to fall back on).
 */
export async function copyMessageSummary(text, clipboard, document) {
  if (!clipboard?.writeText && !document?.body) return 'unavailable'
  if (!document?.body) {
    try { await clipboard.writeText(text); return 'copied' } catch { return 'failed' }
  }
  return await copyText(text, clipboard, document) ? 'copied' : 'failed'
}
