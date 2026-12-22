import { lazy, Suspense, type ComponentType } from 'react'
import { StatusState } from './components/StatusState'

type PageModule<P extends object> = { default: ComponentType<P> }

/** A `lazyPage` component, whose code can be downloaded before it renders. */
export type LazyPageComponent<P extends object = Record<string, never>> = ComponentType<P> & {
  /** Starts the download (once); never rejects: a failed one is tried again when the page renders. */
  preload(): Promise<void>
}

/**
 * A route page loaded when it is first opened (#64 `route-code-splitting`, `route-code-splitting-rest`):
 * its code — and heavy dependencies such as xterm or highlight.js — stays out of the first screen. The
 * returned component renders like the page itself (props are passed on), so routes keep
 * `element: <XxxPage />`; while the chunk downloads the shared loading state shows, and a chunk that
 * fails to load reaches the page error boundary.
 */
export function lazyPage<P extends object = Record<string, never>>(load: () => Promise<PageModule<P>>): LazyPageComponent<P> {
  let loading: Promise<PageModule<P>> | null = null
  let loaded: PageModule<P> | null = null
  const start = () => loading ??= load().then(
    (page) => loaded = page,
    (error: unknown) => { loading = null; throw error },
  )
  // React.lazy suspends on any promise, even a settled one, and React keeps a loading state it has shown
  // for up to 300 ms. A module that is here already is handed over within the call, so nothing suspends.
  const settled = (page: PageModule<P>) =>
    ({ then: (resolve: (value: PageModule<P>) => void) => resolve(page) }) as unknown as Promise<PageModule<P>>
  // React.lazy keeps a failed load (a network blip, or chunks replaced by a deploy while the tab was
  // open): a fresh lazy component then lets 「重试当前页面」 load the page again instead of failing again.
  const create = () => lazy(() => loaded ? settled(loaded)
    : start().catch((error: unknown) => { Page = create(); throw error }))
  let Page = create()
  function LazyPage(props: P) {
    return <Suspense fallback={<StatusState kind="loading" />}><Page {...props} /></Suspense>
  }
  return Object.assign(LazyPage, { preload: () => start().then(() => undefined, () => undefined) })
}
