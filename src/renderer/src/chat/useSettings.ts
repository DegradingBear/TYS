import { useCallback, useEffect, useState } from 'react'
import type { SettingsUpdate, SettingsView } from '../../../shared/chat'

export function useSettings(): {
  settings: SettingsView | null
  update: (u: SettingsUpdate) => Promise<void>
  error: string | null
} {
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.api.settings.get().then(setSettings, (e: unknown) => setError(String(e)))
  }, [])

  const update = useCallback(async (u: SettingsUpdate) => {
    try {
      setSettings(await window.api.settings.update(u))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  return { settings, update, error }
}
