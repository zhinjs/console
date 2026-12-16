export interface CopiedMedia {
  type: 'image' | 'video' | 'audio'
  url: string
  name: string
}
export function rememberCopiedMessage(clipboardText: string, plainText: string, media: readonly CopiedMedia[]): void
export function copiedMessageFor(pastedText: string): { plainText: string; media: CopiedMedia[] } | null
export function forgetCopiedMessage(): void
