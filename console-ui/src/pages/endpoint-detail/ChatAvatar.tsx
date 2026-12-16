import { useState, type CSSProperties } from 'react'
import { cn } from '@zhin.js/console-ui'
import { conversationInitials } from './conversation-avatar'

/**
 * A round (QQ-style) picture with an initials fallback. The image is decorative: the name next to
 * it carries the identity, so the avatar stays out of the accessibility tree.
 */
export function ChatAvatar({ name, src, className, style }: { name: string; src?: string | null; className?: string; style?: CSSProperties }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const showImg = Boolean(src) && failedSrc !== src
  return (
    <span className={cn('im-avatar', className)} style={showImg ? undefined : style} title={name} aria-hidden>
      {showImg ? (
        <img
          src={src!}
          alt=""
          className="im-avatar-img"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailedSrc(src!)}
        />
      ) : (
        <span className="im-avatar-initials">{conversationInitials(name)}</span>
      )}
    </span>
  )
}
