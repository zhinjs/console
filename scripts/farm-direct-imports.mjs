// Farm plugin: imports of a package's index file become imports of the files that define the names.
//
// `import { Button } from '@zhin.js/ui'` makes the importing chunk depend on the package's index, and the
// index on every module any page of the Console uses, so the whole library lands on the first screen. Farm
// drops names nobody imports but does not split an index by chunk. Pointing each import at the defining
// module leaves the first screen with what it renders. Both ways reach the same module files, so an
// `import('@zhin.js/ui')` (the namespace shared with plugin pages) still gets the same instances.
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import ts from 'typescript'

/** Packages whose modules have no side effects of their own, so skipping the index changes nothing. */
export const DIRECT_IMPORT_PACKAGES = ['@zhin.js/ui', '@zhin.js/client', '@zhin.js/console', 'lucide-react', 'radix-ui', 'react-router-dom', 'react-router']

/** `compilation.resolve.conditions` of farm.config.ts. */
const CONDITIONS = new Set(['module', 'import', 'browser', 'default'])
const NAMESPACE = '*'

function pickCondition(target) {
  if (typeof target === 'string') return target
  if (!target || typeof target !== 'object') return null
  for (const [condition, value] of Object.entries(target)) {
    if (!CONDITIONS.has(condition)) continue
    const picked = pickCondition(value)
    if (picked) return picked
  }
  return null
}

/** The real path of the ES module `specifier` names in `importer`; null when it cannot be told. */
export function resolveModule(specifier, importer) {
  if (specifier.startsWith('.')) {
    const path = join(dirname(importer), specifier)
    return existsSync(path) ? realpathSync(path) : null
  }
  const parts = specifier.split('/')
  const name = parts.splice(0, specifier.startsWith('@') ? 2 : 1).join('/')
  for (let dir = dirname(importer); ; dir = dirname(dir)) {
    const root = join(dir, 'node_modules', name)
    if (existsSync(join(root, 'package.json'))) {
      const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
      const subpath = parts.length ? `./${parts.join('/')}` : '.'
      const entry = manifest.exports ? pickCondition(manifest.exports[subpath]) : parts.length ? null : manifest.module
      return entry && existsSync(join(root, entry)) ? realpathSync(join(root, entry)) : null
    }
    if (dirname(dir) === dir) return null
  }
}

const parse = (file, code) => ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : undefined)

/** Export name → where it comes from: `{ from, name }`, or `own` for one the file defines itself. */
function readExports(file) {
  const imports = new Map(), names = new Map(), stars = []
  const statements = parse(file, readFileSync(file, 'utf8')).statements
  for (const node of statements) {
    if (!ts.isImportDeclaration(node) || !node.importClause) continue
    const from = node.moduleSpecifier.text, { name, namedBindings } = node.importClause
    if (name) imports.set(name.text, { from, name: 'default' })
    if (namedBindings && ts.isNamespaceImport(namedBindings)) imports.set(namedBindings.name.text, { from, name: NAMESPACE })
    else for (const item of namedBindings?.elements ?? []) imports.set(item.name.text, { from, name: (item.propertyName ?? item.name).text })
  }
  for (const node of statements) {
    if (ts.isExportDeclaration(node)) {
      const from = node.moduleSpecifier?.text
      if (!node.exportClause) stars.push(from)
      else if (ts.isNamespaceExport(node.exportClause)) names.set(node.exportClause.name.text, { from, name: NAMESPACE })
      else for (const item of node.exportClause.elements) {
        const local = (item.propertyName ?? item.name).text
        names.set(item.name.text, from ? { from, name: local } : imports.get(local) ?? 'own')
      }
    } else if (ts.isExportAssignment(node)) names.set('default', 'own')
    else if (node.modifiers?.some(item => item.kind === ts.SyntaxKind.ExportKeyword)) {
      const declared = ts.isVariableStatement(node) ? node.declarationList.declarations : [node]
      const isDefault = node.modifiers.some(item => item.kind === ts.SyntaxKind.DefaultKeyword)
      for (const item of declared) {
        if (isDefault) names.set('default', 'own')
        else if (item.name && ts.isIdentifier(item.name)) names.set(item.name.text, 'own')
      }
    }
  }
  return { names, stars }
}

const importLine = (keyword, [name, local], file) =>
  `${keyword} ${name === NAMESPACE ? `* as ${local}` : name === local ? `{ ${name} }` : `{ ${name} as ${local} }`} from ${JSON.stringify(file)};`

/**
 * The `Namespace.member` expressions of a namespace import, by member; null when the namespace is also used
 * whole (passed on, or in a type), which needs the package's index.
 */
function memberUses(source, binding) {
  const members = new Map()
  let whole = false
  const visit = node => {
    if (node === binding) return
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === binding.text) {
      members.set(node.name.text, [...members.get(node.name.text) ?? [], node])
      return
    }
    if (ts.isIdentifier(node) && node.text === binding.text) whole = true
    ts.forEachChild(node, visit)
  }
  visit(source)
  return whole ? null : members
}

export function createDirectImports(packages = DIRECT_IMPORT_PACKAGES) {
  const targets = new Set(packages), exportsOf = new Map()
  const read = file => {
    if (!exportsOf.has(file)) exportsOf.set(file, readExports(file))
    return exportsOf.get(file)
  }

  /** The file that defines export `name` of `file`, and its name there; null when `file` has no such export. */
  function locate(file, name, seen = new Set()) {
    if (seen.has(`${file}\0${name}`)) return null
    seen.add(`${file}\0${name}`)
    const { names, stars } = read(file)
    const source = names.get(name)
    if (source === 'own') return { file, name }
    if (source) {
      const next = resolveModule(source.from, file)
      if (!next) return { file, name }
      return source.name === NAMESPACE ? { file: next, name: NAMESPACE } : locate(next, source.name, seen) ?? { file, name }
    }
    if (name === 'default') return null
    for (const from of stars) {
      const next = resolveModule(from, file)
      const found = next && locate(next, name, seen)
      if (found) return found
    }
    return null
  }

  /** `code` with its imports of the packages pointed at the defining files; null when nothing changes. */
  function rewrite(code, file) {
    if (!packages.some(name => code.includes(name))) return null
    const edits = []
    const source = parse(file, code)
    for (const node of source.statements) {
      const isImport = ts.isImportDeclaration(node)
      if (!isImport && !ts.isExportDeclaration(node)) continue
      const specifier = node.moduleSpecifier?.text
      if (!targets.has(specifier)) continue
      const clause = isImport ? node.importClause : node
      const list = isImport ? clause?.namedBindings : clause.exportClause
      if (!list || clause.isTypeOnly || clause.name) continue
      const entry = resolveModule(specifier, file)
      if (!entry) continue
      const start = node.getStart(source)
      // Same number of lines as before, so the lines below keep their place in source maps.
      const replace = lines => edits.push([start, node.end, lines.join(' ') + '\n'.repeat(code.slice(start, node.end).split('\n').length - 1)])
      if (isImport && ts.isNamespaceImport(list)) {
        const members = memberUses(source, list.name)
        const found = members && [...members.keys()].map(name => [name, locate(entry, name)])
        if (!found?.length || !found.every(([, at]) => at && at.file !== entry)) continue
        const alias = name => `${list.name.text}_${name}`
        replace(found.map(([name, at]) => importLine('import', [at.name, alias(name)], at.file)))
        for (const [name, uses] of members) for (const use of uses) edits.push([use.getStart(source), use.end, alias(name)])
        continue
      }
      if (!list.elements) continue
      const kept = [], lines = []
      for (const item of list.elements) {
        const imported = (item.propertyName ?? item.name).text, local = item.name.text
        const found = item.isTypeOnly ? null : locate(entry, imported)
        // A type (not in the JS), or a name the index itself defines: stays an import of the package.
        if (!found || found.file === entry) { kept.push(item.getText(source)); continue }
        lines.push(importLine(isImport ? 'import' : 'export', [found.name, local], found.file))
      }
      if (!lines.length) continue
      if (kept.length) lines.unshift(`${isImport ? 'import' : 'export'} { ${kept.join(', ')} } from ${JSON.stringify(specifier)};`)
      replace(lines)
    }
    if (!edits.length) return null
    let result = code
    for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) result = result.slice(0, start) + text + result.slice(end)
    return result
  }

  return { locate, rewrite }
}

/** @returns {import('@farmfe/core').JsPlugin} */
export default function directImports(packages) {
  const { rewrite } = createDirectImports(packages)
  return {
    name: 'zhin-console-direct-imports',
    // Before the React plugin and Farm's own TypeScript pass, on the imports as written.
    priority: 200,
    transform: {
      filters: { resolvedPaths: ['/console-ui/src/.+\\.(?:tsx?|mjs)$', '/client/.+\\.tsx?$', '/node_modules/@zhin\\.js/(?:ui|client|console)/.+\\.js$'] },
      executor({ resolvedPath, content }) {
        const code = rewrite(content, resolvedPath.split('?')[0].split('/').join(sep))
        return code === null ? null : { content: code }
      },
    },
  }
}
