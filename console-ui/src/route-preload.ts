import { isValidElement } from 'react'
import { matchRoutes } from 'react-router-dom'
import type { LazyPageComponent } from './lazy-page'

interface PreloadableRoute { path: string; element?: unknown }

/** The code of the page `pathname` opens; null when no route matches or its code is loaded already. */
function pageLoader(routes: readonly PreloadableRoute[], pathname: string): (() => Promise<void>) | null {
  const element = matchRoutes(routes.map(({ path, element }) => ({ path, handle: element })), pathname)?.at(-1)?.route.handle
  if (!isValidElement(element)) return null
  const { preload } = element.type as Partial<LazyPageComponent>
  return typeof preload === 'function' ? preload : null
}

/** Starts downloading the code of the page at `pathname` (without the router basename); settles when it is here. */
export async function preloadRoute(routes: readonly PreloadableRoute[], pathname: string): Promise<void> {
  await pageLoader(routes, pathname)?.()
}

/** `pathname` without the router basename; null when it lies outside of it. */
export function stripBasename(pathname: string, basename = ''): string | null {
  const base = basename.replace(/\/$/, '')
  if (!base) return pathname
  if (pathname === base) return '/'
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : null
}

/**
 * Downloads a page's code when the pointer or the keyboard focus reaches a link to it, so most of the
 * download is over by the time the link is pressed. Loads code only: no page data is requested.
 */
export function startLinkPreload(readRoutes: () => readonly PreloadableRoute[], basename?: string): () => void {
  let last: Element | null = null
  const onIntent = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (link === last) return
    last = link
    if (!(link instanceof HTMLAnchorElement) || link.origin !== window.location.origin) return
    const pathname = stripBasename(link.pathname, basename)
    if (pathname !== null) void preloadRoute(readRoutes(), pathname)
  }
  document.addEventListener('pointerover', onIntent, { passive: true })
  document.addEventListener('focusin', onIntent)
  return () => {
    document.removeEventListener('pointerover', onIntent)
    document.removeEventListener('focusin', onIntent)
  }
}
