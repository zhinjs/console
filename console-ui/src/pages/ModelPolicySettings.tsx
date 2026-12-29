import type { Owner } from './inference/model.mjs'
import { InferenceWorkspace } from './inference/Workspace'

/**
 * Compatibility wrapper for `ai-hub.tsx` that delegates model, account, service,
 * and purpose management to the unified `InferenceWorkspace` from `origin/main`.
 */
export function ModelPolicySettings({ connectionScope, takeOwners }: { connectionScope: string; takeOwners?: () => Owner[] | undefined }) {
  return <InferenceWorkspace connectionScope={connectionScope} takeOwners={takeOwners} />
}
