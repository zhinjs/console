export interface ResolveExcludedFieldsOptions {
  readonly isAdapter?: boolean
  readonly excludeAdapterEndpoints?: boolean
}

export interface ValidationIssue {
  readonly path: string
  readonly message: string
}

export interface ConfigValidationLike {
  readonly valid: boolean
  readonly schemaAvailable?: boolean
  readonly errors: readonly ValidationIssue[]
  readonly missingEnv: readonly string[]
}

export function resolveExcludedFields(
  excludedFieldNames?: readonly string[],
  excludeFields?: readonly string[],
  options?: ResolveExcludedFieldsOptions,
): string[]

export function preserveExcludedFields<T>(next: T, current: unknown, excludedFields?: readonly string[]): T

export function validationPathRootField(path: unknown): string | null

export function filterExcludedValidation<T extends ConfigValidationLike>(
  validation: T,
  excludedFields?: readonly string[],
): T

export function shouldAutoApplyConfig(saveResult: unknown, supportsApply: boolean): boolean
