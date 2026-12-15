import { useI18n } from '../i18n'
import { PageHeader, PageShell } from '@zhin.js/console-ui'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { InferenceWorkspace } from './inference/Workspace'

export default function PersonalModelsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  const workspace = <InferenceWorkspace key={scope ?? 'disconnected'} connectionScope={scope} />
  if (embedded) return <div className="min-w-0 w-full space-y-5">{workspace}</div>
  return (
    <PageShell>
      <PageHeader title={i18n.t("AI 与模型")} description={i18n.t("模型账号、服务与用途；每个模型下写明哪些用途在用它。")} />
      {workspace}
    </PageShell>
  )
}
