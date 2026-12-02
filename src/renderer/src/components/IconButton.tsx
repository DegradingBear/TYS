import type { ReactNode } from 'react'

/**
 * A square icon-only button. `label` is its accessible name and tooltip; `shortcut`
 * (e.g. "⌘,") is added to the tooltip.
 */
export function IconButton({
  label,
  onClick,
  disabled,
  small,
  shortcut,
  children
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  small?: boolean
  shortcut?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={small ? 'icon-btn icon-btn--small' : 'icon-btn'}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      {children}
    </button>
  )
}
