import type { FileTreeNode } from '@zhin.js/client'

export type TreePathStatus = 'found' | 'directory' | 'beyond-tree' | 'missing'
export interface TreePathLocation { status: TreePathStatus; ancestors: string[] }
export function normalizeTreePath(path: string): string
export function locateTreePath(tree: readonly FileTreeNode[], path: string, listed?: ReadonlySet<string>): TreePathLocation
export function searchTreeFiles(tree: readonly FileTreeNode[], query: string, limit?: number): { matches: FileTreeNode[]; total: number }
export function applyDirectoryListings(tree: FileTreeNode[], listings: ReadonlyMap<string, FileTreeNode[]>): FileTreeNode[]
export function findTreeNode(tree: readonly FileTreeNode[], path: string): FileTreeNode | null
export function directoryListingFromReply(reply: unknown, path: string): FileTreeNode[] | null
export function searchResultFromReply(reply: unknown): { matches: FileTreeNode[]; truncated: boolean } | null
