import { resetConsoleClient } from './console-client'
import { resetLoadedConsoleEntries } from '../bootstrap/entries-reset'

/** 登出 / 401 / 换 Host 时统一清理传输层与插件加载缓存 */
export function resetConsoleRuntime(): void {
  resetConsoleClient()
  resetLoadedConsoleEntries()
}
