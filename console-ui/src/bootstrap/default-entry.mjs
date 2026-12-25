/** Resolve from this Host's registered pages, after its entries have loaded. */
export function resolveConsoleEntry(routes) {
  if (routes.some(route => route.path === '/chat' && !route.meta?.hideInMenu)) return '/chat'
  if (routes.some(route => route.path === '/sandbox')) return '/sandbox'
  return '/dashboard'
}

/**
 * The entry as far as the `/entries` answer alone tells: '/dashboard' when no plugin adds a chat page, so
 * 首页 need not wait for the plugins' code. Null when a plugin decides it, or an entry does not say which
 * page it adds.
 */
export function consoleEntryFromAnswer(routes, answer) {
  // A Host may answer with a bare empty list.
  const entries = Array.isArray(answer?.entries) ? answer.entries : []
  const pages = entries.map(entry => ({ path: /** @type {{ route?: unknown }} */ (entry)?.route }))
  if (pages.some(page => typeof page.path !== 'string')) return null
  return resolveConsoleEntry([...routes, ...pages]) === '/dashboard' ? '/dashboard' : null
}
