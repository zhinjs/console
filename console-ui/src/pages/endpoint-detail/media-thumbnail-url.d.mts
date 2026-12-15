export declare const MEDIA_THUMB_WIDTH: number
export declare const QQ_IMAGE_THUMB_SPEC: number
export declare const QQ_IMAGE_ORIGINAL_SPEC: number

export type MediaThumbnailUrlMode = 'thumb' | 'original'

export interface MediaUrlRule {
  id: string
  match: (parsed: URL) => boolean
  rewrite: (rawUrl: string, mode: MediaThumbnailUrlMode) => string
}

export declare const MEDIA_URL_RULES: ReadonlyArray<MediaUrlRule>

export declare function isRewritableMediaUrl(raw: string): boolean
export declare function isQqImageUrl(raw: string): boolean
export declare function rewriteMediaThumbnailUrl(raw: string, mode?: MediaThumbnailUrlMode): string
export declare function getMediaThumbnailUrl(raw: string): string
export declare function getMediaOriginalUrl(raw: string): string
export declare function isMixedContentUrl(raw: string, pageProtocol?: string): boolean

export interface MediaProxyCache {
  get(key: string): string | undefined
  set(key: string, value: string): void
  has(key: string): boolean
  delete(key: string): boolean
  clear(): void
  readonly size: number
}

export declare function createMediaProxyCache(maxEntries?: number): MediaProxyCache
