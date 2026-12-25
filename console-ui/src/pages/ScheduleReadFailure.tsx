import { StatusState } from '../components/StatusState'
import { statusFromError } from '../components/status-state-model.mjs'
import { useI18n } from '../i18n'

/**
 * The schedule list could not be read (`schedule:list`). Reading again changes nothing on the Host, so a
 * read without a usable answer is 读取失败 with 重试; the standard 结果未知 copy (「不要直接重试」) is for
 * writes, and the standard 断连 copy promises an automatic re-read this list does not do.
 */
export function ScheduleReadFailure({ error, onRetry }: {
  /** The failure as thrown, so its code and Host reply can be classified. */
  error: unknown
  onRetry: () => void
}) {
  const i18n = useI18n()
  const { kind } = statusFromError(error)
  const noAnswer = kind === 'unknown' || kind === 'disconnected'
  return (
    <StatusState
      kind={kind === 'unknown' ? 'error' : kind}
      error={error}
      description={noAnswer ? i18n.t('没有收到 Host 的有效答复。请确认网络正常、Host 正在运行，然后重试。') : undefined}
      permissions={['ops.schedule.read']}
      onRetry={onRetry}
    />
  )
}
