import type { JsPlugin } from '@farmfe/core'

export const DIRECT_IMPORT_PACKAGES: readonly string[]
export function resolveModule(specifier: string, importer: string): string | null
export function createDirectImports(packages?: readonly string[]): {
  locate(file: string, name: string): { file: string; name: string } | null
  rewrite(code: string, file: string): string | null
}
export default function directImports(packages?: readonly string[]): JsPlugin
