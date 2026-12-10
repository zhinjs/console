import { assistantNavigation } from './bootstrap/assistant-navigation'

export function resetOptionalConsoleRoutes(): void {
  assistantNavigation.reset()
}

export async function registerOptionalConsoleRoutes(): Promise<void> {
  // Legacy /assistant/jobs is now redirected to /schedules in registerBuiltinShell.tsx.
}
