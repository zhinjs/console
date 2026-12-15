export declare const QQ_IMAGE_THUMB_SPEC: number
export declare const QQ_IMAGE_ORIGINAL_SPEC: number

export type QqImageUrlMode = 'thumb' | 'original'

export declare function isQqImageUrl(raw: string): boolean
export declare function rewriteQqImageUrl(raw: string, mode?: QqImageUrlMode): string
export declare function getQqImageThumbnailUrl(raw: string): string
export declare function getQqImageOriginalUrl(raw: string): string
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
