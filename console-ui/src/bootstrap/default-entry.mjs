/** Resolve from this Host's registered pages, after its entries have loaded. */
export function resolveConsoleEntry(routes) {
  if (routes.some(route => route.path === '/chat' && !route.meta?.hideInMenu)) return '/chat'
  if (routes.some(route => route.path === '/sandbox')) return '/sandbox'
  return '/dashboard'
}
