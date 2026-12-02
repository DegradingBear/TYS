import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  onSelect: () => void
  /** Destructive action: shown in red. */
  danger?: boolean
  disabled?: boolean
  /** Draw a divider above this item, to start a new group. */
  separated?: boolean
}

/**
 * A "⋯" (or custom) trigger that opens a list of actions. Keyboard: Enter/Space/↓ open and
 * focus the first item, ↑/↓/Home/End move, Escape closes and returns focus, Tab closes.
 * Clicking outside closes it. Clicks don't bubble past the menu, so it can sit inside a
 * clickable card.
 */
export function Menu({
  label,
  items,
  children = '⋯',
  className,
  align = 'right'
}: {
  /** Accessible name of the trigger, e.g. 'Actions for "Group theory"'. */
  label: string
  items: MenuItem[]
  /** Trigger content. */
  children?: ReactNode
  className?: string
  align?: 'left' | 'right'
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const menuId = useId()

  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0)
  const focusItem = (i: number | undefined): void => {
    if (i !== undefined) itemRefs.current[i]?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // Focus the first enabled item when the menu opens.
  useEffect(() => {
    if (open) focusItem(enabled[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }

  const onMenuKey = (e: KeyboardEvent): void => {
    const current = itemRefs.current.findIndex((el) => el === document.activeElement)
    const pos = enabled.indexOf(current)
    const go = (p: number): void => {
      e.preventDefault()
      focusItem(enabled[(p + enabled.length) % enabled.length])
    }
    if (e.key === 'ArrowDown') go(pos + 1)
    else if (e.key === 'ArrowUp') go(pos - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(enabled.length - 1)
    else if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
    } else if (e.key === 'Tab') close(false)
  }

  return (
    <div
      ref={root}
      className={className ? `menu ${className}` : 'menu'}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={trigger}
        type="button"
        className="menu__trigger"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        {children}
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={`menu__list menu__list--${align}`}
          onKeyDown={onMenuKey}
        >
          {items.map((it, i) => (
            <button
              key={it.label}
              ref={(el) => {
                itemRefs.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={it.disabled}
              className={`menu__item${it.danger ? ' menu__item--danger' : ''}${it.separated ? ' menu__item--separated' : ''}`}
              onClick={() => {
                close(false)
                it.onSelect()
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
