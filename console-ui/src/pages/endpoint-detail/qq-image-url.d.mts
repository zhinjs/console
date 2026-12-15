export type { MediaProxyCache, MediaThumbnailUrlMode as QqImageUrlMode } from './media-thumbnail-url.mjs'

export {
  QQ_IMAGE_ORIGINAL_SPEC,
  QQ_IMAGE_THUMB_SPEC,
  createMediaProxyCache,
  getMediaOriginalUrl as getQqImageOriginalUrl,
  getMediaThumbnailUrl as getQqImageThumbnailUrl,
  isMixedContentUrl,
  isQqImageUrl,
  rewriteMediaThumbnailUrl as rewriteQqImageUrl,
} from './media-thumbnail-url.mjs'
