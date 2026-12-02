import type { ReactNode } from 'react'
import { useNav, type Route } from '../nav'
import { useAppSettings } from '../settings/appSettings'
import { GearIcon } from '../chat/icons'

export interface Crumb {
  label: string
  to?: Route
}

/** App header: breadcrumbs on the left, page actions and Settings on the right. */
export function TopBar({
  crumbs,
  children
}: {
  crumbs: Crumb[]
  children?: ReactNode
}): React.JSX.Element {
  const { navigate } = useNav()
  const { openSettings } = useAppSettings()
  return (
    <header className="topbar">
      <nav className="topbar__crumbs" aria-label="Breadcrumb">
        {crumbs.map((c, i) => (
          <span key={i} className="topbar__crumb">
            {i > 0 ? <span className="topbar__sep">›</span> : null}
            {c.to ? (
              <button type="button" onClick={() => navigate(c.to!)}>
                {c.label}
              </button>
            ) : (
              <span aria-current="page">{c.label}</span>
            )}
          </span>
        ))}
      </nav>
      <div className="topbar__actions">
        {children}
        <button
          type="button"
          className="icon-btn"
          onClick={openSettings}
          aria-label="Settings"
          title="Settings (⌘,)"
        >
          <GearIcon />
        </button>
      </div>
    </header>
  )
}
