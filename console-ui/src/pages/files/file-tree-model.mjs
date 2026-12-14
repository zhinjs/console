// Pure helpers for the project file tree. The Host `files:tree` RPC returns one
// depth-limited snapshot; newer Hosts also list one directory (`path`) and search
// file names across the project (`query`). Older Hosts ignore both and answer the
// snapshot again, which the reply parsers below report as `null`.

/** Normalize a deep-link path the same way Host relative paths are written. */
export function normalizeTreePath(path) {
  return String(path ?? '').replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '').split('/').filter(Boolean).join('/')
}

/**
 * Locate a file path in the loaded tree.
 * - found: the file node exists; `ancestors` are the directories to expand.
 * - directory: the path names a directory, not a file.
 * - beyond-tree: the deepest known ancestor has no listed children, which is also
 *   how the Host marks directories past its depth limit, so existence is unknown.
 * - missing: an ancestor listing is present and does not contain the path.
 * `listed` names directories read on their own (`files:tree { path }`): an empty
 * listing there is a real empty directory, not the depth cut-off.
 */
export function locateTreePath(tree, path, listed) {
  const segments = normalizeTreePath(path).split('/').filter(Boolean)
  const ancestors = []
  let level = Array.isArray(tree) ? tree : []
  let parent = null
  for (let index = 0; index < segments.length; index++) {
    const current = segments.slice(0, index + 1).join('/')
    const node = level.find(item => item.path === current)
    if (!node) {
      const status = parent && !(parent.children?.length) && !listed?.has(parent.path) ? 'beyond-tree' : 'missing'
      return { status, ancestors }
    }
    if (index === segments.length - 1) {
      return node.type === 'directory' ? { status: 'directory', ancestors: [...ancestors, node.path] } : { status: 'found', ancestors }
    }
    if (node.type !== 'directory') return { status: 'missing', ancestors }
    ancestors.push(node.path)
    parent = node
    level = node.children ?? []
  }
  return { status: 'missing', ancestors }
}

/** Case-insensitive file-name search over the loaded snapshot, in tree order. */
export function searchTreeFiles(tree, query, limit = 200) {
  const needle = String(query ?? '').trim().toLocaleLowerCase()
  const matches = []
  let total = 0
  if (!needle) return { matches, total }
  const visit = nodes => {
    for (const node of nodes ?? []) {
      if (node.type === 'directory') visit(node.children)
      else if (node.name.toLocaleLowerCase().includes(needle)) {
        total += 1
        if (matches.length < limit) matches.push(node)
      }
    }
  }
  visit(tree)
  return { matches, total }
}

/** The tree with each directory read on its own (`listings`, by path) put in place of its cut-off children. */
export function applyDirectoryListings(tree, listings) {
  if (!listings || listings.size === 0) return tree
  const apply = nodes => (nodes ?? []).map(node => {
    if (node.type !== 'directory') return node
    const children = listings.has(node.path) ? listings.get(node.path) : node.children
    return { ...node, children: apply(children) }
  })
  return apply(tree)
}

/** The node at `path` in the tree, or null. */
export function findTreeNode(tree, path) {
  const target = normalizeTreePath(path)
  let level = Array.isArray(tree) ? tree : []
  const segments = target.split('/').filter(Boolean)
  for (let index = 0; index < segments.length; index++) {
    const node = level.find(item => item.path === segments.slice(0, index + 1).join('/'))
    if (!node) return null
    if (index === segments.length - 1) return node
    level = node.children ?? []
  }
  return null
}

/**
 * Children from a `files:tree { path }` reply. A Host that lists directories echoes `path`;
 * an older Host answers the whole snapshot without it, reported as `null` (not supported).
 */
export function directoryListingFromReply(reply, path) {
  if (!reply || typeof reply !== 'object' || reply.path !== path || !Array.isArray(reply.tree)) return null
  return reply.tree
}

/**
 * Files from a `files:tree { query }` reply (directories are left out), or `null` when the
 * Host does not search (an older Host answers the snapshot instead of `matches`).
 */
export function searchResultFromReply(reply) {
  if (!reply || typeof reply !== 'object' || !Array.isArray(reply.matches)) return null
  return {
    matches: reply.matches.filter(node => node && node.type === 'file' && typeof node.path === 'string' && typeof node.name === 'string'),
    truncated: reply.truncated === true,
  }
}
