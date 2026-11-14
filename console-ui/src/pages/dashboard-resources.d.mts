export type ResourceSource = 'instance' | 'gateway'
export interface ResourceMemory { rss?: number; heapTotal?: number; heapUsed?: number; external?: number }
export interface ResourceGroup {
  readonly source: ResourceSource
  readonly memory: ResourceMemory
  readonly cpu?: { user: number; system: number }
  readonly osMemory?: { freeMem: number; totalMem: number }
  readonly uptime?: number
  readonly platform?: string
  readonly nodeVersion?: string
  readonly pid?: number
  readonly [key: string]: unknown
}
export const RESOURCE_SOURCES: readonly ResourceSource[]
export const RESOURCE_SOURCE_LABELS: Readonly<Record<ResourceSource, string>>
export function readResourceGroups(status: unknown): ResourceGroup[]
export function primaryResourceGroup(groups: readonly ResourceGroup[]): ResourceGroup | null
export function rssBelowHeap(memory: ResourceMemory | null | undefined): boolean
