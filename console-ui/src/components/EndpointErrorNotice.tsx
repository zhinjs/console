import { Link } from 'react-router-dom'
import { AlertTriangle, RotateCw, Settings2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle, Badge, Button } from '@zhin.js/ui'
import { useI18n } from '../i18n'
import { adapterManageHref } from '../console-routes.mjs'
import { localizeFailureMessage, readEndpointError, type EndpointErrorLike } from './endpoint-error-model.mjs'

export interface EndpointErrorNoticeProps {
  endpoint: (EndpointErrorLike & { readonly adapter?: string; readonly name?: string }) | null | undefined
  onRestart?: () => void
  restarting?: boolean
  configHref?: string
  className?: string
}

/**
 * Surfaces `endpoint.lastError` or `endpoint.startFailure` as an actionable alert banner with
 * category badge, exact error message, and quick links to restart or edit configuration.
 */
export function EndpointErrorNotice({
  endpoint,
  onRestart,
  restarting = false,
  configHref,
  className,
}: EndpointErrorNoticeProps) {
  const i18n = useI18n()
  const error = readEndpointError(endpoint)
  if (!error) return null

  const editHref = configHref ?? (endpoint?.adapter ? adapterManageHref(endpoint.adapter, endpoint.name) : undefined)

  return (
    <Alert variant="destructive" role="alert" className={className}>
      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
      <AlertTitle className="flex flex-wrap items-center gap-2">
        <span>{i18n.t('连接失败')}</span>
        <Badge variant="destructive" size="sm">{i18n.t(error.categoryLabel)}</Badge>
        {error.at ? (
          <span className="text-xs font-normal text-muted-foreground">
            {new Date(error.at).toLocaleString(i18n.locale)}
          </span>
        ) : null}
      </AlertTitle>
      <AlertDescription className="space-y-2.5">
        <p className="break-words text-sm">{localizeFailureMessage(error.message, i18n.t)}</p>
        {(onRestart || editHref) ? (
          <div className="flex flex-wrap items-center gap-2">
            {onRestart ? (
              <Button size="sm" variant="secondary" disabled={restarting} aria-busy={restarting || undefined} onClick={onRestart}>
                <RotateCw className={restarting ? 'animate-spin' : ''} aria-hidden="true" />
                {restarting ? i18n.t('正在重启…') : i18n.t('重新启动')}
              </Button>
            ) : null}
            {editHref ? (
              <Button asChild size="sm" variant="ghost">
                <Link to={editHref}>
                  <Settings2 aria-hidden="true" />
                  {i18n.t('去修改配置')}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}
