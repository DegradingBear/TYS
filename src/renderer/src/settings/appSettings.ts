import { createContext, useContext } from 'react'
import type { SettingsUpdate, SettingsView } from '../../../shared/chat'

export interface AppSettings {
  /** null until loaded from the main process. */
  settings: SettingsView | null
  update: (u: SettingsUpdate) => Promise<void>
  error: string | null
  openSettings: () => void
}

export const AppSettingsContext = createContext<AppSettings | null>(null)

/** App-wide settings (AI provider, API key). Provided by <AppSettingsProvider>. */
export function useAppSettings(): AppSettings {
  const ctx = useContext(AppSettingsContext)
  if (!ctx) throw new Error('useAppSettings must be used inside <AppSettingsProvider>')
  return ctx
}
