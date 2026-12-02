import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppSettingsContext } from './appSettings'
import { SettingsDialog } from './SettingsDialog'
import { useSettings } from './useSettings'

/** Loads app settings once, shares them with the whole app, and owns the Settings dialog. */
export function AppSettingsProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const { settings, update, error } = useSettings()
  const [open, setOpen] = useState(false)

  // ⌘, / Ctrl+, opens Settings (the usual macOS shortcut).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const value = useMemo(
    () => ({ settings, update, error, openSettings: () => setOpen(true) }),
    [settings, update, error]
  )

  return (
    <AppSettingsContext.Provider value={value}>
      {children}
      {open && settings ? (
        <SettingsDialog
          settings={settings}
          update={update}
          error={error}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </AppSettingsContext.Provider>
  )
}
