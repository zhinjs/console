// 「复制」 a message that carries pictures (or video / voice): the system clipboard only gets its text
// ("[图片]" placeholders), so the Console remembers what it copied. Pasting that same text into the
// composer brings the media back as attachments, the way QQ pastes a copied picture message.

let remembered = null

const normalize = (text) => String(text ?? '').replace(/\r\n?/g, '\n').trim()

/**
 * After a successful copy. `clipboardText` is what went onto the clipboard, `plainText` the same
 * message without its media placeholders, `media` its pictures / videos / voices (`{ type, url, name }`).
 * A copy without media forgets the previous one.
 */
export function rememberCopiedMessage(clipboardText, plainText, media) {
  const usable = Array.isArray(media) ? media.filter(item => item && typeof item.url === 'string' && item.url.trim()) : []
  remembered = usable.length && normalize(clipboardText)
    ? { text: normalize(clipboardText), plainText: normalize(plainText), media: usable.map(item => ({ ...item, url: item.url.trim() })) }
    : null
}

/** What to paste when the pasted text is the remembered copy; `null` for any other text. */
export function copiedMessageFor(pastedText) {
  if (!remembered || normalize(pastedText) !== remembered.text) return null
  return { plainText: remembered.plainText, media: remembered.media.map(item => ({ ...item })) }
}

/** Test seam. */
export function forgetCopiedMessage() {
  remembered = null
}
