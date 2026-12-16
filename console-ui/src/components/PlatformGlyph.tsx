import type * as React from 'react'
import { Bot } from 'lucide-react'
import type { BotPlatformIconId } from './bot-account-card-model.mjs'

export interface PlatformGlyphProps {
  icon: BotPlatformIconId
  className?: string
}

/**
 * Crisp monochrome vector platform logos shared by `<BotAccountCard>` and the sidebar channel menu.
 * Uses `currentColor` so it adapts cleanly to soft-card category tints and light/dark themes.
 */
export function PlatformGlyph({ icon, className }: PlatformGlyphProps): React.ReactElement {
  switch (icon) {
    case 'qq':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M12 2.2c-3.85 0-6.25 2.75-6.4 6.85 0 .45.03.9.1 1.35-1.35 1.15-2.2 2.95-2.2 4.6 0 1.05.45 1.55 1.05 1.35.6-.2 1.05-.9 1.5-1.8.3 1.2 1.05 2.25 1.95 2.95-.75.35-1.5.9-1.5 1.55 0 .75 1.2 1.15 3.15 1.15 1.05 0 1.85-.15 2.35-.45.5.3 1.3.45 2.35.45 1.95 0 3.15-.4 3.15-1.15 0-.65-.75-1.2-1.5-1.55.9-.7 1.65-1.75 1.95-2.95.45.9.9 1.6 1.5 1.8.6.2 1.05-.3 1.05-1.35 0-1.65-.85-3.45-2.2-4.6.07-.45.1-.9.1-1.35C18.25 4.95 15.85 2.2 12 2.2z" />
        </svg>
      )
    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M21.4 3.7L2.6 11c-1.3.5-1.3 1.3-.2 1.6l4.8 1.5 1.8 5.5c.2.6.5.8 1.1.8.5 0 .8-.3 1.1-.6l2.4-2.3 4.8 3.5c.9.5 1.5.2 1.8-.9l3.1-14.8c.3-1.3-.5-1.9-1.9-1.6zm-3.5 3.8l-8.1 7.3-.3 3.3-1.2-3.7 9.6-6.9z" />
        </svg>
      )
    case 'discord':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M19.8 5.1A17.8 17.8 0 0 0 15.4 3.7l-.5 1a16 16 0 0 0-5.8 0l-.5-1a17.8 17.8 0 0 0-4.4 1.4C1.5 9.1.7 13.1 1.1 17a18 18 0 0 0 5.4 2.7l1.2-1.9a11.6 11.6 0 0 1-1.8-.9l.4-.3a12.8 12.8 0 0 0 11.4 0l.4.3c-.6.3-1.2.6-1.8.9l1.2 1.9a18 18 0 0 0 5.4-2.7c.5-4.5-.8-8.5-3.1-11.9zM8.4 14.6c-1.1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1zm7.2 0c-1.1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z" />
        </svg>
      )
    case 'slack':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M8.2 3a2 2 0 1 0 0 4h2V5a2 2 0 0 0-2-2zm0 5.2H3.5a2 2 0 1 0 0 4h4.7a2 2 0 1 0 0-4zm12.3 0h-2v2a2 2 0 1 0 2-2zm-4.7-5.2a2 2 0 0 0-2 2v4.7a2 2 0 1 0 4 0V5a2 2 0 0 0-2-2zm0 12.8h4.7a2 2 0 1 0 0-4h-4.7a2 2 0 1 0 0 4zm0 1.4a2 2 0 0 0-2 2v1.8a2 2 0 1 0 4 0v-1.8a2 2 0 0 0-2-2zm-7.6-1.4a2 2 0 0 0 2-2v-1.5a2 2 0 1 0-4 0v1.5a2 2 0 0 0 2 2zm-4.7-1.4a2 2 0 1 0 2 2v-2H3.5z" />
        </svg>
      )
    case 'github':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.15-1.11-1.46-1.11-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02a9.56 9.56 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z" />
        </svg>
      )
    case 'feishu':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M3.2 4.8l8.9 3.6 8.7-4.2-5.8 13.4-6.8-2.7-5 4.4 3.3-8.1-3.3-6.4z" />
        </svg>
      )
    case 'dingtalk':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M4.5 3.9c3.9 1.3 9.9 3.1 14.3 5.4 1 .5 1.2 1.8.4 2.8l-3 3.6 2.1.6-6 5.1 1.2-4.2-3.2-.9c-2.7-.8-4.5-3-5.1-5.8L4.5 3.9z" />
        </svg>
      )
    case 'wechat':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M9.6 3.7C5.2 3.7 1.9 6.6 1.9 10.2c0 2 1.1 3.8 2.7 5l-.7 2.4 2.6-1.3c1 .3 2 .4 3.1.4h.6a6 6 0 0 1-.3-1.8c0-3.2 3-5.7 6.6-5.7h.8C16.5 6 13.3 3.7 9.6 3.7zm6.9 6.9c-3 0-5.4 2-5.4 4.5s2.4 4.5 5.4 4.5c.8 0 1.5-.2 2.1-.4l2 1-.5-1.8c1.2-.9 2-2.1 2-3.3 0-2.5-2.5-4.5-5.6-4.5z" />
        </svg>
      )
    case 'kook':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
          <path d="M4.5 3.8h3.9v6.5l6.5-6.5h4.6l-6.9 7.3 7.3 9.1h-4.6l-5.4-6.7-1.5 1.5v5.2H4.5V3.8z" />
        </svg>
      )
    case 'email':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <path d="M3.8 6.5L12 12.8l8.2-6.3" />
        </svg>
      )
    case 'sandbox':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
          <path d="M12 3l8.2 4.6v8.8L12 21l-8.2-4.6V7.6L12 3z" />
          <path d="M12 12v9M12 12l8.2-4.4M12 12L3.8 7.6" />
        </svg>
      )
    default:
      return <Bot className={className} aria-hidden="true" />
  }
}
