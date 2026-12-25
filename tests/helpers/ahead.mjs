import { readFileSync } from 'node:fs'
import ts from 'typescript'

const code = ts.transpileModule(readFileSync(new URL('../../console-ui/src/bootstrap/ahead.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

/** The real `bootstrap/ahead.ts` over a stand-in `utils/auth`. */
export function loadAhead(auth = {}) {
  const mod = { exports: {} }
  const deps = { apiFetch: async () => { throw new Error('unused') }, captureApiRequestContext: () => ({ apiBase: 'http://host-a', token: 'a' }), ...auth }
  new Function('require', 'module', 'exports', code)(() => deps, mod, mod.exports)
  return mod.exports
}
