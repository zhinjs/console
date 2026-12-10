import { InferenceWorkspace } from './inference/Workspace'

/**
 * Compatibility wrapper for `ai-hub.tsx` that delegates model, account, service,
 * and purpose management to the unified `InferenceWorkspace` from `origin/main`.
 */
export function ModelPolicySettings({ connectionScope }: { connectionScope: string }) {
  return <InferenceWorkspace connectionScope={connectionScope} />
}
