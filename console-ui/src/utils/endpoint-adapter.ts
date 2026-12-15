import { translate } from '../i18n/locale.mjs'
import {
  isIcqqAdapter,
  isQqAdapter,
  resolveEndpointCapabilities,
  type ResolvedEndpointCapabilities,
} from './endpoint-capabilities.mjs'

/** 适配器能力判断（与 Host Endpoint management port 行为对齐） */
export { isIcqqAdapter, isQqAdapter, resolveEndpointCapabilities }
export type { ResolvedEndpointCapabilities }

export function adapterSupportsPrivateGroups(
  adapter: string,
  managementCapabilities?: readonly string[] | null,
): boolean {
  const caps = resolveEndpointCapabilities(adapter, managementCapabilities)
  return caps.listFriends || caps.listGroups
}

/** 适配器频道目录能力（优先按 Host `managementCapabilities.listChannels` 判断）。 */
export function adapterSupportsChannels(
  adapter: string,
  managementCapabilities?: readonly string[] | null,
): boolean {
  return resolveEndpointCapabilities(adapter, managementCapabilities).listChannels
}

export function sectionEmptyHint(
  adapter: string,
  section: 'private' | 'group' | 'channel',
  locale: 'zh-CN' | 'en' = 'zh-CN',
  managementCapabilities?: readonly string[] | null,
): string {
  const caps = resolveEndpointCapabilities(adapter, managementCapabilities)
  if (section === 'private') {
    if (caps.listFriends) return translate(locale, "暂无好友会话")
    return translate(locale, "此适配器无私聊列表")
  }
  if (section === 'group') {
    if (caps.listGroups) return translate(locale, "暂无群聊")
    return translate(locale, "此适配器无群聊列表")
  }
  if (isIcqqAdapter(adapter)) return translate(locale, "暂无 QQ 频道子频道")
  if (isQqAdapter(adapter)) return translate(locale, "暂无频道")
  return translate(locale, "暂无频道会话")
}
