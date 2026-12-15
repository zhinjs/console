import { cn } from '@zhin.js/console-ui'
import { PluginConfigForm, type EditableConfigProps } from './PluginConfigForm'

export interface PluginSettingsSectionProps extends EditableConfigProps {
  /** Optional wrapper class name for layout spacing inside tabbed views. */
  className?: string
  /** Set true only if an adapter explicitly wants its raw `endpoints` schema field rendered. */
  includeAdapterEndpoints?: boolean
}

/**
 * Universal tabbed/inline plugin settings section backed by `PluginConfigForm`.
 *
 * Defaults to 1-step `autoApply` (「保存并生效」) and hides adapter `endpoints`
 * while preserving any existing YAML `endpoints` untouched on save.
 */
export function PluginSettingsSection({
  className,
  includeAdapterEndpoints = false,
  autoApply = true,
  adapterContext = 'config-page',
  excludeFields,
  ...rest
}: PluginSettingsSectionProps) {
  const form = (
    <PluginConfigForm
      {...rest}
      excludeFields={excludeFields}
      excludeAdapterEndpoints={!includeAdapterEndpoints}
      autoApply={autoApply}
      adapterContext={adapterContext}
    />
  )
  if (!className) return form
  return <div className={cn('min-w-0', className)}>{form}</div>
}
